/**
 * Dapty's answers. Every figure comes from the ranked statistics, the player's own collection or their own games;
 * nothing is made up, and a question outside of that is answered with "I do not know".
 */
import { freeBrawlers, getAbilities, hasBuffies } from '../engine/facts.ts';
import { lend } from '../engine/inventory.ts';
import { gearName } from '../engine/loadout.ts';
import type { MetaModel } from '../engine/model.ts';
import { matchup } from '../engine/scoring.ts';
import { tierList } from '../engine/service.ts';
import { upgradeAdvice } from '../engine/upgrade.ts';
import { brawlerName, gameName, getLang, original, t } from '../i18n.ts';
import { MODES } from '../meta/seed.ts';
import type { Brawler, Role } from '../types.ts';
import { BUFFIE_PULL, levelCost, MAX_POWER, money, PRESTIGE, PRICE, RANKED, UNLOCK } from './costs.ts';
import { lackBuffies, maxedOf, plan, type Rating, ratings, type Step, stepsFor, total, wanted } from './growth.ts';
import { isRanked, settled, tally, tallyBy } from './record.ts';
import type { Block, BrawlerRow, DaptyAsk, DaptyReply, Intent, Part, Topic, Understood } from './types.ts';
import { understand } from './understand.ts';

export interface DaptyWorld {
  model: MetaModel;
  /** Masters-and-up games only, when those totals exist. */
  top: MetaModel | null;
  roster: Brawler[];
  /** Current ranked maps. */
  maps: string[];
  windowDays: number;
}

const ROLE_NAME: Record<Role, () => string> = {
  tank: () => t('탱커', 'tanks'),
  assassin: () => t('암살자', 'assassins'),
  damage: () => t('딜러', 'damage dealers'),
  marksman: () => t('저격수', 'marksmen'),
  thrower: () => t('투척', 'throwers'),
  support: () => t('서포터', 'supports'),
  controller: () => t('컨트롤러', 'controllers'),
  unknown: () => t('미분류', 'unsorted'),
};
const PART_NAME: Record<Part, () => string> = {
  hyper: () => t('하이퍼차지', 'hypercharge'),
  buffie: () => t('버피', 'buffie'),
  gear: () => t('기어', 'gear'),
  gadget: () => t('가젯', 'gadget'),
  sp: () => t('스타파워', 'star power'),
};

const num = (x: number) => x.toLocaleString('en-US');
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
/** A mode's name in the player's language. */
export const modeOf = (m: string) => (MODES[m] ? t(MODES[m].ko, MODES[m].en) : m);
/** Modes outside of ranked, about which there are no statistics. */
const NOT_RANKED = /쇼다운|showdown|듀얼|\bduels?\b/i;
const EVERYWHERE = { map: null, mode: null };
/** Games behind a win rate before it is shown as one. */
const ENOUGH = 30;
/** The player's own games with something before it says anything about them. */
const ENOUGH_MINE = 5;

/** The Korean particle that fits the word before it: 콜트를, 불을. English names stay bare. */
function with_(word: string, closed: string, open: string): string {
  if (getLang() !== 'ko') return word;
  const last = word.at(-1) ?? '';
  const c = last.charCodeAt(0) - 0xac00;
  const isClosed = c >= 0 && c < 11172 ? c % 28 !== 0 : /[lmn013678]/i.test(last);
  return word + (isClosed ? closed : open);
}
const subj = (w: string) => with_(w, '이', '가');
const topicOf = (w: string) => with_(w, '은', '는');
const obj = (w: string) => with_(w, '을', '를');
const is = (w: string) => with_(w, '이에요', '예요');

/** Dapty's first words; the only ones with the player's name in them. */
export const greeting = (who?: string) => (who ? t(`${who} 님, 안녕하세요. 댑티예요.`, `Hi ${who}, I am Dapty.`) : t('안녕하세요, 댑티예요.', 'Hi, I am Dapty.'));

/** What can be asked about one brawler. */
export const questionsAbout = (n: string) => ({
  who: t(`${n} 키울 만해?`, `Is ${n} worth it?`),
  counter: t(`${n} 카운터는?`, `Who counters ${n}?`),
  build: t(`${n} 세팅 알려줘`, `${n} build`),
  maps: t(`${n} 어느 맵이 좋아?`, `Best maps for ${n}`),
  team: t(`${n} 누구랑 같이 써?`, `Who pairs with ${n}?`),
  cost: t(`${n} 완성까지 얼마?`, `Cost to finish ${n}`),
});

/** Matches behind the statistics before advice on who is strong stands on its own. */
const THIN = 5000;
const STEADY: Intent[] = ['hello', 'help', 'thanks', 'costs', 'cost', 'ranked', 'trophies', 'earn', 'record', 'loadout', 'unknown'];

export function answer(world: DaptyWorld, ask: DaptyAsk): DaptyReply {
  const [r, intent] = respond(world, ask);
  const n = world.model.stats.matches;
  if (n >= THIN || STEADY.includes(intent) || r.blocks.some((b) => b.kind === 'link')) return r;
  const text = t(`지금은 모인 경기가 ${num(n)}판뿐이라 순서가 바뀔 수 있어요.`, `Only ${num(n)} matches are in so far, so the order can still change.`);
  return { ...r, blocks: [...r.blocks, { kind: 'text', text }] };
}

/** The same answers for a question that has already been read, as the tools of the AI talk ask them. */
export const answerTo = (world: DaptyWorld, ask: Omit<DaptyAsk, 'q' | 'topic'>, read: Partial<Understood> & { intent: Intent }): DaptyReply =>
  respond(world, { ...ask, q: '' }, { brawlers: [], map: null, mode: null, role: null, part: null, coins: null, pp: null, ...read })[0];

function respond(world: DaptyWorld, ask: DaptyAsk, read?: Understood): [DaptyReply, Intent] {
  const { model, roster } = world;
  const inv = ask.inventory && Object.keys(ask.inventory.brawlers).length ? ask.inventory : null;
  const u = read ?? (ask.q.trim() ? understand(original(ask.q), roster, world.maps, ask.topic) : ({ intent: 'hello', brawlers: [], map: null, mode: null, role: null, part: null, coins: null, pp: null } satisfies Understood));
  const byKey = new Map(roster.map((b) => [b.key, b]));
  const name = (k: string) => brawlerName(byKey.get(k), k);
  let rated: Map<string, Rating> | null = null;
  const rate = () => (rated ??= ratings(model, roster, world.maps));
  const rank = (k: string) => rate().get(k)?.pct ?? 0;
  /** "상위 8%" */
  const topShare = (k: string) => t(`상위 ${Math.max(1, Math.round((1 - rank(k)) * 100))}%`, `Top ${Math.max(1, Math.round((1 - rank(k)) * 100))}%`);
  const games = (k: string) => model.sample(k, EVERYWHERE);
  const figures = (k: string) => t(`통산 ${num(games(k))}판 · 승률 ${pct(model.wrGlobal(k))}`, `${num(games(k))} games · ${pct(model.wrGlobal(k))} won`);
  const mapsLine = (k: string) => {
    const maps = rate().get(k)?.maps ?? [];
    if (!maps.length) return null;
    const more = maps.length - 3;
    const three = maps.slice(0, 3).map(gameName).join(', ');
    return more > 0 ? t(`강한 맵 ${three} 외 ${more}개`, `Strong on ${three} and ${more} more`) : t(`강한 맵 ${three}`, `Strong on ${three}`);
  };
  const lines = (...xs: (string | null | false | undefined)[]) => xs.filter((x): x is string => !!x);
  /** Where this brawler stands in the player's collection. */
  const state = (k: string) => {
    const o = inv?.brawlers[k];
    return !inv ? '' : !o ? t('미보유', 'not owned') : o.power >= MAX_POWER ? t('만렙', 'power 11') : t(`파워 ${o.power}`, `power ${o.power}`);
  };
  /** For a match this season's lent brawlers count as the player's own. */
  const usable = inv && lend(inv);
  const stepRow = (s: Step): BrawlerRow => ({ brawler: s.brawler, title: s.label, lines: lines(money(s), figures(s.brawler)), value: topShare(s.brawler) });
  const topic: Topic = { brawler: u.brawlers[0], map: u.map ?? undefined, mode: u.mode ?? undefined };
  const reply = (blocks: (Block | null | false)[], next: string[], keep: Topic | null = topic.brawler || topic.map || topic.mode ? topic : null): DaptyReply => ({ blocks: blocks.filter((b): b is Block => !!b), next: next.slice(0, 4), topic: keep });
  const lead = (text: string): Block => ({ kind: 'lead', text });
  const text = (s: string): Block => ({ kind: 'text', text: s });
  /** What the "상위 8%" beside a brawler means. */
  const shareNote = () => text(t('오른쪽 “상위 %”는 지금 경쟁전에서 전체 브롤러 중 어디쯤인지예요. 메타, 맵, 승률을 합쳐서 매겨요.', '“Top %” is where a brawler stands among all of them in ranked now, by meta, maps and win rate.'));

  const Q = {
    account: t('내 계정 분석해줘', 'Review my account'),
    next: t('다음 만렙 누구부터?', 'Who should I max next?'),
    hyper: t('하이퍼차지 누구부터 사?', 'Which hypercharge first?'),
    coins: t('코인 5000으로 뭐 할까?', 'What should I do with 5000 coins?'),
    record: t('내 최근 전적 어때?', 'How are my recent games?'),
    ranked: t('경쟁전 조건 채웠어?', 'Do I meet the ranked requirements?'),
    trophies: t('트로피 올리기 좋은 브롤러는?', 'Who is good for gaining trophies?'),
    meta: t('요즘 누가 강해?', 'Who is strong now?'),
    costs: t('만렙까지 얼마 들어?', 'How much does power 11 cost?'),
    unlock: t('없는 브롤러 중 누가 좋아?', 'Which new brawler is best?'),
  };
  const about = (k: string) => questionsAbout(name(k));

  const needAccount = (what: string): DaptyReply =>
    reply(
      [
        lead(t(`${what} 내 브롤러를 알아야 답할 수 있어요.`, `${what} I need to know your brawlers for that.`)),
        text(t('내 프로필에서 플레이어 태그로 계정을 불러오면 바로 분석해 드릴게요. 불러온 정보는 이 기기에만 저장돼요.', 'Load your account with your player tag in My profile and I can look right away. What is loaded stays on this device.')),
        { kind: 'link', label: t('계정 불러오기', 'Load my account'), href: '#profile' },
      ],
      [Q.meta, Q.costs, t('콜트 어때?', 'How is Colt?')],
    );

  // ---------- small talk ----------
  const hello = (): DaptyReply => {
    const hi = greeting(inv?.name);
    if (!inv)
      return reply(
        [
          lead(hi),
          text(t('브롤러를 누구부터 키울지, 코인을 어디에 쓸지 같이 정해 드려요. 계정을 불러오면 내 브롤러에 맞춰 답해요.', 'I help you decide who to raise and where your coins go. Load your account and I answer for your own brawlers.')),
          { kind: 'link', label: t('계정 불러오기', 'Load my account'), href: '#profile' },
        ],
        [Q.meta, Q.costs, t('콜트 어때?', 'How is Colt?')],
      );
    const maxed = maxedOf(inv).length;
    const first = upgradeAdvice(model, roster, inv, world.maps, ask.mains, 1)[0];
    return reply(
      [
        lead(hi),
        text(
          first
            ? t(`브롤러 ${Object.keys(inv.brawlers).length}명 중 만렙이 ${maxed}명이에요. 다음 만렙은 ${subj(name(first.brawler))} 가장 좋아 보여요.`, `${maxed} of your ${Object.keys(inv.brawlers).length} brawlers are at power 11. ${name(first.brawler)} looks best to max next.`)
            : t(`브롤러 ${Object.keys(inv.brawlers).length}명이 모두 만렙이에요. 이제 하이퍼차지와 버피를 볼 차례예요.`, `All ${Object.keys(inv.brawlers).length} of your brawlers are at power 11. Hypercharges and buffies come next.`),
        ),
      ],
      [Q.account, first ? Q.next : Q.hyper, Q.coins, Q.record],
    );
  };
  const help = () =>
    reply(
      [
        lead(t('계정을 키우는 일이라면 이런 걸 물어보세요.', 'Ask me about growing your account.')),
        text(
          t(
            '• 내 계정에서 부족한 점\n• 다음에 만렙 찍을 브롤러\n• 코인과 파워 포인트 쓸 곳 (예: 코인 5000 파포 2000)\n• 브롤러 한 명의 가치, 비용, 세팅, 카운터\n• 맵이나 모드마다 쓸 내 브롤러\n• 내 최근 전적',
            '• What my account lacks\n• Who to max next\n• Where to spend coins and power points (such as 5000 coins 2000 pp)\n• One brawler: worth, cost, build, counters\n• Which of my brawlers fit a map or mode\n• My recent games',
          ),
        ),
      ],
      [Q.account, Q.next, Q.coins, Q.record],
      ask.topic ?? null,
    );

  // ---------- the whole account ----------
  const account = (): DaptyReply => {
    if (!inv) return needAccount(t('계정 분석은', 'To review an account,'));
    const maxed = maxedOf(inv);
    const owned = Object.keys(inv.brawlers).length;
    const hyperable = maxed.filter((k) => getAbilities(k).hyper.length);
    const hypers = hyperable.filter((k) => inv.brawlers[k].hyper).length;
    const done = maxed.filter((k) => !stepsFor(inv, roster, k).length).length;
    const found: string[] = [];
    if (maxed.length < RANKED.brawlers)
      found.push(t(`경쟁전 다이아와 신화는 만렙 ${RANKED.brawlers}명이 필요해요. ${RANKED.brawlers - maxed.length}명을 더 키우는 게 먼저예요.`, `Diamond and Mythic ask for ${RANKED.brawlers} brawlers at power 11: raise ${RANKED.brawlers - maxed.length} more first.`));
    const roles = (['tank', 'assassin', 'damage', 'marksman', 'thrower', 'support', 'controller'] as Role[]).map((r) => [r, maxed.filter((k) => byKey.get(k)?.role === r).length] as const);
    const none = roles.filter(([, n]) => n === 0).map(([r]) => ROLE_NAME[r]());
    if (none.length && maxed.length >= 5) found.push(t(`${none.join(', ')} 만렙이 없어요. 상대가 맞춰 오면 고를 카드가 부족해요.`, `You have no ${none.join(', ')} at power 11, which leaves gaps in a draft.`));
    // In which mode do the player's maxed brawlers cover the least of the 20 strongest?
    const cover = Object.keys(MODES)
      .filter((m) => (model.stats.modeMatches.get(m) ?? 0) >= 300)
      .map((m) => [m, tierList(model, roster, { mode: m, map: null }).slice(0, 20).filter((r) => (inv.brawlers[r.brawler]?.power ?? 0) >= MAX_POWER).length] as const)
      .sort((a, b) => a[1] - b[1]);
    if (cover.length > 1 && cover[0][1] < 10 && cover[0][1] < cover.at(-1)![1])
      found.push(
        t(
          `모드 중에서는 ${subj(MODES[cover[0][0]].ko)} 가장 얇아요. 승률 상위 20명 중 만렙이 ${cover[0][1]}명이에요. (${topicOf(MODES[cover.at(-1)![0]].ko)} ${cover.at(-1)![1]}명)`,
          `${MODES[cover[0][0]].en} is your thinnest mode: ${cover[0][1]} of its 20 strongest brawlers are maxed (${MODES[cover.at(-1)![0]].en}: ${cover.at(-1)![1]}).`,
        ),
      );
    if (!found.length) found.push(t('역할과 모드가 고르게 갖춰져 있어요. 이제 만렙 브롤러의 빈 세팅을 채우면 돼요.', 'Your roles and modes are well covered. Filling in the missing parts comes next.'));
    const next = upgradeAdvice(model, roster, inv, world.maps, ask.mains, 1)[0];
    const parts = plan(inv, roster, rate(), ask.mains, { coins: null, pp: null }, { limit: next ? 2 : 3, onePerBrawler: true, parts: true }).buys;
    const level = next && stepsFor(inv, roster, next.brawler)[0];
    const todo = [...(level ? [level] : []), ...parts];
    return reply(
      [
        lead(level ? t(`${obj(name(level.brawler))} 만렙까지 올리는 게 먼저예요.`, `Raising ${name(level.brawler)} to power 11 comes first.`) : todo.length ? t(`${name(todo[0].brawler)} ${todo[0].label}부터 채우세요.`, `Start with ${name(todo[0].brawler)}: ${todo[0].label}.`) : t('고칠 곳이 거의 없는 계정이에요.', 'There is almost nothing left to fix here.')),
        {
          kind: 'stats',
          items: [
            { label: t('만렙', 'Power 11'), value: num(maxed.length), note: t(`보유 ${owned}명 중`, `of ${owned} owned`), focus: true },
            { label: t('세팅까지 완성', 'Finished'), value: num(done), note: t(`만렙 ${maxed.length}명 중`, `of ${maxed.length} maxed`) },
            { label: t('하이퍼차지', 'Hypercharges'), value: num(hypers), note: t(`만렙 ${hyperable.length}명 중`, `of ${hyperable.length} maxed`) },
          ],
        },
        ...found.map(text),
        todo.length > 0 && { kind: 'brawlers', head: t('이 순서로 해 보세요', 'Do these in order'), rows: todo.map(stepRow) },
        todo.length > 0 && shareNote(),
      ],
      [Q.coins, Q.next, Q.hyper, Q.record],
      null,
    );
  };

  const next = (): DaptyReply => {
    if (!inv) return needAccount(t('다음 만렙은', 'To pick who to max next,'));
    const picks = upgradeAdvice(model, roster, inv, world.maps, ask.mains, roster.length).filter((p) => !u.role || byKey.get(p.brawler)?.role === u.role).slice(0, 5);
    if (!picks.length && u.role) return reply([lead(t(`키울 ${subj(ROLE_NAME[u.role]())} 남아 있지 않아요. 가진 브롤러는 모두 만렙이에요.`, `All the ${ROLE_NAME[u.role]()} you own are at power 11.`))], [Q.next, Q.hyper, Q.unlock]);
    if (!picks.length) return reply([lead(t('가진 브롤러가 모두 만렙이에요.', 'All your brawlers are at power 11.')), text(t('이제 하이퍼차지와 버피가 다음 목표예요.', 'Hypercharges and buffies come next.'))], [Q.hyper, t('버피 누구부터 해?', 'Which buffie first?'), Q.unlock]);
    const best = picks[0];
    const c = levelCost(best.power);
    return reply(
      [
        lead(t(`${name(best.brawler)}부터예요. 만렙까지 ${subj(money(c))} 들어요.`, `Start with ${name(best.brawler)}: ${money(c)} to power 11.`)),
        {
          kind: 'brawlers',
          rows: picks.map((p) => ({
            brawler: p.brawler,
            title: t(`파워 ${p.power} → 11${p.liked ? ' ★' : ''}`, `Power ${p.power} → 11${p.liked ? ' ★' : ''}`),
            lines: lines(money(levelCost(p.power)), figures(p.brawler), mapsLine(p.brawler)),
            value: topShare(p.brawler),
          })),
        },
        text(t('요즘 메타, 지금 경쟁전 맵에서 강한 정도, 승률을 합친 순서예요. “상위 %”는 전체 브롤러 중 위치고, 만렙까지 많이 남았으면 순서가 조금 뒤로 가요.', 'Ordered by the current meta, strength on the current ranked maps and win rate. “Top %” is the place among all brawlers; one far from power 11 moves back a little.')),
      ],
      [about(best.brawler).cost, about(best.brawler).build, Q.coins, Q.hyper],
      { brawler: best.brawler },
    );
  };

  const budget = (): DaptyReply => {
    if (!inv) return needAccount(t('코인을 어디에 쓸지는', 'To say where your coins go,'));
    if (u.coins === null && u.pp === null)
      return reply([lead(t('코인이 얼마나 있어요?', 'How many coins do you have?')), text(t('“코인 5000 파포 2000”처럼 적어 주세요. 게임 서버가 재화는 알려 주지 않아서 직접 알려 주셔야 해요.', 'Write it like “5000 coins 2000 pp”. The game does not share your currencies, so you have to tell me.'))], [Q.coins, t('코인 20000 파포 5000', '20000 coins 5000 pp'), Q.next]);
    const p = plan(inv, roster, rate(), ask.mains, { coins: u.coins, pp: u.pp });
    const spent = total(p.buys);
    const goal = p.goal;
    const shortText = goal && money(goal.short);
    return reply(
      [
        lead(
          p.buys.length
            ? t(`${name(p.buys[0].brawler)} ${p.buys[0].label}부터 하세요.`, `Start with ${name(p.buys[0].brawler)}: ${p.buys[0].label}.`)
            : t('지금은 모으는 편이 좋아요.', 'Saving is better right now.'),
        ),
        p.buys.length > 0 && { kind: 'brawlers', head: t('이렇게 쓰면 가장 알차요', 'The most for your money'), rows: p.buys.map(stepRow) },
        p.buys.length > 0 &&
          text(
            t(`모두 ${money(spent)}.`, `${money(spent)} in all.`) +
              (u.coins !== null ? t(` ${num(p.left.coins ?? 0)}코인이 남아요.`, ` ${num(p.left.coins ?? 0)} coins left.`) : '') +
              (u.pp === null && spent.pp > 0 ? t(' 파워 포인트는 충분하다고 보고 골랐어요.', ' I assumed you have enough power points.') : '') +
              (u.coins === null && spent.coins > 0 ? t(' 코인은 충분하다고 보고 골랐어요.', ' I assumed you have enough coins.') : ''),
          ),
        !!goal && text(t(`다음 목표는 ${name(goal.step.brawler)} ${goal.step.label}. ${subj(shortText!)} 더 필요해요.`, `Next goal: ${name(goal.step.brawler)}, ${goal.step.label}. You are ${shortText} short.`)),
        p.buys.length > 0 && shareNote(),
        !p.buys.length && !goal && text(t('가진 브롤러의 세팅이 모두 끝나 있어요.', 'Everything you own is finished.')),
      ],
      [p.buys[0] ? about(p.buys[0].brawler).build : Q.next, Q.next, Q.account],
      p.buys[0] ? { brawler: p.buys[0].brawler } : null,
    );
  };

  /** Which brawler gets the next hypercharge, buffie, gear, gadget or star power. */
  const parts = (): DaptyReply => {
    const part = u.part!;
    if (!inv) return needAccount(t(`${PART_NAME[part]()} 순서는`, `To order your ${PART_NAME[part]()}s,`));
    if (part === 'buffie') {
      const lack = maxedOf(inv)
        .map((k) => ({ k, miss: lackBuffies(inv, k) }))
        .filter((x) => x.miss.length)
        .sort((a, b) => rank(b.k) - rank(a.k));
      const word = { gadget: PART_NAME.gadget, sp: PART_NAME.sp, hyper: PART_NAME.hyper };
      if (!lack.length) return reply([lead(t('만렙 브롤러 중 버피가 빠진 브롤러가 없어요.', 'None of your maxed brawlers lacks a buffie.'))], [Q.hyper, Q.next, Q.account]);
      return reply(
        [
          lead(t(`버피는 ${name(lack[0].k)}부터예요.`, `Start with buffies for ${name(lack[0].k)}.`)),
          { kind: 'brawlers', rows: lack.slice(0, 5).map(({ k, miss }) => ({ brawler: k, title: t(`버피 ${3 - miss.length}/3`, `Buffies ${3 - miss.length}/3`), lines: lines(t(`없는 버피: ${miss.map((m) => word[m]()).join(', ')}`, `Missing: ${miss.map((m) => word[m]()).join(', ')}`), figures(k)), value: topShare(k) })) },
          text(t(`버피 뽑기는 한 번에 ${money(BUFFIE_PULL)}예요. 무엇이 나올지는 운이라, 뽑기 전에 스타파워와 가젯부터 갖춰 두세요.`, `One pull at the buffie machine is ${money(BUFFIE_PULL)}. What comes out is luck, so own the star power and gadget first.`)),
        ],
        [about(lack[0].k).who, Q.hyper, Q.coins],
        { brawler: lack[0].k },
      );
    }
    const at = UNLOCK[part];
    const rows = Object.entries(inv.brawlers)
      .filter(([k, o]) => byKey.has(k) && o.power >= Math.max(at, 9))
      .flatMap(([k]) => stepsFor(inv, roster, k).filter((s) => s.kind === part).slice(0, 1))
      .sort((a, b) => Number(inv.brawlers[b.brawler].power >= MAX_POWER) - Number(inv.brawlers[a.brawler].power >= MAX_POWER) || rank(b.brawler) - rank(a.brawler));
    if (!rows.length) return reply([lead(t(`${subj(PART_NAME[part]())} 빠진 브롤러가 없어요.`, `No brawler of yours lacks a ${PART_NAME[part]()}.`))], [Q.next, Q.account, t('버피 누구부터 해?', 'Which buffie first?')]);
    const best = rows[0];
    return reply(
      [
        lead(part === 'hyper' ? t(`하이퍼차지는 ${name(best.brawler)}부터예요.`, `${name(best.brawler)} first.`) : t(`${name(best.brawler)}의 ${best.label}부터예요.`, `Start with ${name(best.brawler)}: ${best.label}.`)),
        { kind: 'brawlers', rows: rows.slice(0, 5).map((s) => ({ ...stepRow(s), title: part === 'hyper' ? state(s.brawler) : s.label })) },
        rows.length > 5 && text(t(`모두 ${rows.length}명이 빠져 있고, 다 사면 ${is(money(total(rows)))}. 위에서부터 천천히 채우면 돼요.`, `${rows.length} brawlers lack one; all of them cost ${money(total(rows))}. Work down from the top.`)),
        shareNote(),
      ],
      [about(best.brawler).who, Q.coins, Q.next],
      { brawler: best.brawler },
    );
  };

  const costs = (): DaptyReply => {
    const rows = [
      { label: t('파워 1 → 9', 'Power 1 → 9'), ...levelCost(1, 9) },
      { label: t('파워 9 → 11', 'Power 9 → 11'), ...levelCost(9) },
      { label: t('가젯 1개', 'One gadget'), coins: PRICE.gadget, pp: 0 },
      { label: t('스타파워 1개', 'One star power'), coins: PRICE.sp, pp: 0 },
      { label: t('기어 2개', 'Two gears'), coins: PRICE.gear * 2, pp: 0 },
      { label: t('하이퍼차지', 'Hypercharge'), coins: PRICE.hyper, pp: 0 },
    ];
    return reply(
      [
        lead(t(`파워 1에서 만렙까지 ${subj(money(levelCost(1)))} 들어요.`, `Power 1 to 11 costs ${money(levelCost(1))}.`)),
        { kind: 'costs', rows, total: { label: t('경쟁전 세팅까지 완성', 'Finished for ranked'), ...total(rows) }, note: t('2026년 12월 기준이에요. 업데이트로 바뀔 수 있어요.', 'As of December 2026; updates can change this.') },
        text(t('마지막 두 단계에 비용의 절반이 넘게 들어요. 여러 명을 조금씩 올리기보다 한 명씩 만렙까지 끝내는 편이 경쟁전에 유리해요.', 'More than half of it goes into the last two levels, so finishing one brawler at a time serves ranked better than raising many a little.')),
      ],
      [Q.next, Q.coins, Q.hyper],
      null,
    );
  };

  const ranked = (): DaptyReply => {
    const facts = text(
      t(
        `2026년 11월 업데이트부터 모든 랭크에서 만렙 브롤러만 쓸 수 있어요. 다이아와 신화는 ${RANKED.brawlers}명이 필요하고, 시즌마다 만렙 브롤러 ${RANKED.free}명을 무료로 빌려줘요. 경쟁전은 트로피 ${num(RANKED.trophies)}개에 열려요.`,
        `Since the November 2026 update every rank takes power 11 brawlers only. Diamond and Mythic ask for ${RANKED.brawlers}, and ${RANKED.free} maxed brawlers are lent to you each season. Ranked opens at ${num(RANKED.trophies)} trophies.`,
      ),
    );
    const lent = freeBrawlers();
    const free = lent.length > 0 && text(t(`이번 시즌 무료 만렙: ${lent.map(name).join(', ')}`, `Free at power 11 this season: ${lent.map(name).join(', ')}`));
    if (!inv) return reply([lead(t('경쟁전은 이제 만렙 브롤러가 기준이에요.', 'Ranked is all about power 11 brawlers now.')), facts, free], [Q.costs, Q.meta], null);
    const maxed = maxedOf(inv).length;
    const short = Math.max(0, RANKED.brawlers - maxed);
    const picks = short ? upgradeAdvice(model, roster, inv, world.maps, ask.mains, Math.min(short, 5)) : [];
    return reply(
      [
        lead(short ? t(`만렙 ${maxed}명이라 다이아 조건까지 ${short}명 남았어요.`, `You have ${maxed} at power 11: ${short} more for Diamond.`) : t(`만렙 ${maxed}명으로 다이아와 신화 조건을 이미 채웠어요.`, `With ${maxed} at power 11 you already meet Diamond and Mythic.`)),
        facts,
        free,
        picks.length > 0 && { kind: 'brawlers', head: t('먼저 채우면 좋은 브롤러', 'Raise these first'), rows: picks.map((p) => ({ brawler: p.brawler, title: t(`파워 ${p.power} → 11`, `Power ${p.power} → 11`), lines: lines(money(levelCost(p.power)), figures(p.brawler)), value: topShare(p.brawler) })) },
      ],
      short ? [Q.next, Q.coins, Q.costs] : [Q.account, Q.hyper, Q.record],
      null,
    );
  };

  const trophies = (): DaptyReply => {
    if (!inv) return needAccount(t('트로피는', 'For trophies,'));
    const all = Object.entries(inv.brawlers).filter(([k]) => byKey.has(k));
    if (!all.some(([, o]) => o.trophies > 0)) return reply([lead(t('직접 표시한 브롤러에는 트로피 정보가 없어요.', 'Brawlers marked by hand have no trophies.')), text(t('태그로 계정을 불러오면 볼 수 있어요.', 'Load the account by its tag to see them.')), { kind: 'link', label: t('계정 불러오기', 'Load my account'), href: '#profile' }], [Q.next, Q.meta]);
    const row = ([k, o]: (typeof all)[number], title: string): BrawlerRow => ({ brawler: k, title, lines: lines(t(`파워 ${o.power}`, `Power ${o.power}`), figures(k)), value: num(o.trophies) });
    const close = all.filter(([, o]) => o.trophies >= PRESTIGE * 0.8 && o.trophies < PRESTIGE).sort((a, b) => b[1].trophies - a[1].trophies).slice(0, 3);
    const easy = all.filter(([k, o]) => o.power >= 9 && o.trophies < PRESTIGE * 0.8 && rank(k) >= 0.5).sort((a, b) => rank(b[0]) - rank(a[0]) || a[1].trophies - b[1].trophies).slice(0, 4);
    const first = close[0] ?? easy[0];
    return reply(
      [
        lead(first ? t(`${name(first[0])}부터 올려 보세요.`, `Start with ${name(first[0])}.`) : t('트로피가 낮으면서 강한 브롤러가 남아 있지 않아요.', 'No strong brawler of yours is still low on trophies.')),
        close.length > 0 && { kind: 'brawlers', head: t(`${num(PRESTIGE)}개까지 얼마 안 남았어요`, `Close to ${num(PRESTIGE)}`), rows: close.map((x) => row(x, t(`${PRESTIGE - x[1].trophies}개 남음`, `${PRESTIGE - x[1].trophies} to go`))) },
        easy.length > 0 && { kind: 'brawlers', head: t('강한데 트로피가 낮아요', 'Strong but low on trophies'), rows: easy.map((x) => row(x, '')) },
        !!first && text(t('승률은 경쟁전 기록이라 트로피전과는 조금 다를 수 있어요.', 'Win rates are from ranked games; trophy games can differ a little.')),
      ],
      [first ? about(first[0]).maps : Q.next, Q.next, Q.record],
      first ? { brawler: first[0] } : null,
    );
  };

  const unlock = (): DaptyReply => {
    if (!inv) return needAccount(t('새 브롤러는', 'For a new brawler,'));
    const none = roster.map((b) => b.key).filter((k) => !inv.brawlers[k]).sort((a, b) => rank(b) - rank(a));
    if (!none.length) return reply([lead(t('브롤러를 모두 가지고 있어요.', 'You own every brawler.'))], [Q.next, Q.hyper, Q.account]);
    return reply(
      [
        lead(t(`없는 ${none.length}명 중에서는 ${subj(name(none[0]))} 가장 좋아요.`, `Of the ${none.length} you lack, ${name(none[0])} is best.`)),
        { kind: 'brawlers', rows: none.slice(0, 5).map((k) => ({ brawler: k, lines: lines(figures(k), mapsLine(k)), value: topShare(k) })) },
        text(t('새로 얻은 브롤러는 만렙까지 비용이 처음부터 들어요. 경쟁전이 급하면 가진 브롤러를 먼저 끝내는 편이 빨라요.', 'A new brawler starts from power 1. If ranked is the goal, finishing one you own is quicker.')),
      ],
      [about(none[0]).who, Q.next, Q.costs],
      { brawler: none[0] },
    );
  };

  const earn = () =>
    reply(
      [
        lead(t('어디서 얼마를 주는지는 제가 정확히 몰라요.', 'I do not know exactly what each source pays.')),
        text(t('업데이트마다 바뀌어서 확실하지 않은 숫자는 말하지 않을게요. 대신 가진 코인을 덜 아깝게 쓰는 건 도울 수 있어요. 얼마 있는지 알려 주세요.', 'It changes with every update, so I would rather not guess. I can help you waste less of what you have: tell me how much that is.')),
      ],
      [Q.coins, t('코인 20000 파포 5000', '20000 coins 5000 pp'), Q.costs],
    );

  // ---------- the player's own games ----------
  const record = (): DaptyReply => {
    const only = u.brawlers[0];
    const mine = ask.record.filter((g) => (!only || g.brawler === only) && (!u.mode || g.mode === u.mode) && (!u.map || g.map === u.map));
    if (mine.length < ENOUGH_MINE)
      return reply(
        [
          lead(only || u.mode || u.map ? t(`그 기록은 아직 ${mine.length}판뿐이에요.`, `I have only ${mine.length} games of that so far.`) : t(`모인 전적이 아직 ${mine.length}판이에요.`, `I have ${mine.length} of your games so far.`)),
          text(t('게임 서버는 최근 25판만 보여 줘요. 폰 앱에서 계정을 불러온 뒤 가끔 열어 두면 댑티가 이 기기에 계속 쌓아 둘게요.', 'The game shows only the last 25 games. Load your account in the phone app and open it now and then: I keep adding them on this device.')),
        ],
        only ? [about(only).who, about(only).maps, Q.next] : [Q.account, Q.next, Q.meta],
      );
    const all = tally(mine);
    const rk = tally(mine.filter(isRanked));
    const days = Math.max(1, Math.round((Date.now() - mine.at(-1)!.t) / 86400_000));
    const stats: Block = {
      kind: 'stats',
      items: [
        { label: t('모은 전적', 'Games kept'), value: num(all.games), note: t(`최근 ${days}일`, `last ${days} days`) },
        { label: t('승률', 'Win rate'), value: pct(all.rate), note: t(`${all.wins}승`, `${all.wins} wins`), focus: true },
        ...(rk.games >= ENOUGH_MINE && rk.games < all.games ? [{ label: t('경쟁전', 'Ranked'), value: pct(rk.rate), note: t(`${rk.games}판`, `${rk.games} games`) }] : []),
      ],
    };
    if (only) {
      const all_ = model.wrGlobal(only);
      const diff = all.rate - all_;
      const few = all.games < 15;
      return reply(
        [
          lead(
            Math.abs(diff) < 0.04 || few
              ? t(`내 ${topicOf(name(only))} ${all.games}판에 ${all.wins}승이에요.`, `Your ${name(only)}: ${all.wins} wins in ${all.games} games.`)
              : diff > 0
                ? t(`${topicOf(name(only))} 나와 잘 맞아요. 평균보다 더 이기고 있어요.`, `${name(only)} suits you: you win more than average.`)
                : t(`${topicOf(name(only))} 평균보다 덜 이기고 있어요.`, `You win less than average with ${name(only)}.`),
          ),
          stats,
          text(t(`전체 평균 승률은 ${pct(all_)}예요.`, `The average is ${pct(all_)}.`) + (few ? ` ${t('아직 판수가 적어서 참고만 하세요.', 'Few games yet, so take it lightly.')}` : '')),
        ],
        [about(only).maps, about(only).counter, about(only).build],
      );
    }
    const by = [...tallyBy(mine, (g) => g.brawler)].filter(([, x]) => x.games >= 3).sort((a, b) => settled(b[1]) - settled(a[1]));
    const row = ([k, x]: (typeof by)[number]): BrawlerRow => ({ brawler: k, title: t(`${x.games}판 ${x.wins}승`, `${x.wins} of ${x.games} won`), lines: lines(t(`전체 평균 ${pct(model.wrGlobal(k))}`, `Average ${pct(model.wrGlobal(k))}`)), value: pct(x.rate) });
    const good = by.filter(([, x]) => settled(x) > 0.5).slice(0, 3);
    const bad = by.filter(([, x]) => settled(x) < 0.5 && x.games >= ENOUGH_MINE).slice(-2).reverse();
    const modes = [...tallyBy(mine.filter((g) => MODES[g.mode]), (g) => g.mode)].filter(([, x]) => x.games >= ENOUGH_MINE).sort((a, b) => settled(b[1]) - settled(a[1]));
    const modeName = (m: string) => modeOf(m);
    // "왜 자꾸 지지?" asks for what goes wrong, not for what goes well.
    const losing = /왜|자꾸|지는|져|졌|못|\b(why|los(e|ing))\b/i.test(ask.q);
    return reply(
      [
        lead(
          losing && bad[0]
            ? t(`${name(bad[0][0])} 판에서 많이 지고 있어요. ${bad[0][1].games}판에 ${bad[0][1].wins}승이에요.`, `Most losses are with ${name(bad[0][0])}: ${bad[0][1].wins} wins in ${bad[0][1].games} games.`)
            : good[0]
            ? t(`요즘 ${subj(name(good[0][0]))} 가장 잘 풀려요.`, `${name(good[0][0])} is going best for you.`)
            : t(`${all.games}판에 ${all.wins}승이에요.`, `${all.wins} wins in ${all.games} games.`),
        ),
        stats,
        good.length > 0 && { kind: 'brawlers', head: t('잘 되는 브롤러', 'Going well'), rows: good.map(row) },
        bad.length > 0 && { kind: 'brawlers', head: t('잠깐 쉬어도 좋은 브롤러', 'Could use a rest'), rows: bad.map(row) },
        modes.length >= 2 &&
          text(
            t(
              `모드는 ${modeName(modes[0][0])} 승률이 ${pct(modes[0][1].rate)}로 가장 높고, ${modeName(modes.at(-1)![0])} 승률이 ${pct(modes.at(-1)![1].rate)}로 가장 낮아요.`,
              `Your best mode is ${modeName(modes[0][0])} (${pct(modes[0][1].rate)}), your weakest ${modeName(modes.at(-1)![0])} (${pct(modes.at(-1)![1].rate)}).`,
            ),
          ),
        all.games < 40 && text(t('아직 판수가 적어서 운이 많이 섞여 있어요. 쌓일수록 정확해져요.', 'Few games yet, so luck plays a part. It gets better as they add up.')),
      ],
      [good[0] ? about(good[0][0]).who : Q.next, modes.length ? t(`${modeName(modes.at(-1)![0])} 뭐 쓰면 좋아?`, `Who is good in ${modeName(modes.at(-1)![0])}?`) : Q.meta, Q.account],
      good[0] ? { brawler: good[0][0] } : null,
    );
  };

  // ---------- who to play ----------
  const pick = (): DaptyReply => {
    const ctx = { map: u.map, mode: u.mode ?? (u.map ? (model.stats.mapMode.get(u.map) ?? null) : null) };
    const here = u.map ? gameName(u.map) : u.mode ? modeOf(u.mode) : t('지금 경쟁전', 'ranked now');
    const role = u.role ? ROLE_NAME[u.role]() : '';
    const wide = !u.map && !u.mode;
    // The order of the meta tab and the first screen: whoever is first there is first here.
    const rows = tierList(model, roster, ctx).filter((r) => r.sample >= ENOUGH && (!u.role || byKey.get(r.brawler)?.role === u.role));
    if (!rows.length) return reply([lead(t('거기에 맞는 기록이 아직 부족해요.', 'There are not enough games for that yet.'))], [Q.meta, Q.next]);
    const line = (r: (typeof rows)[number], title: string): BrawlerRow =>
      wide
        ? { brawler: r.brawler, title, lines: lines(figures(r.brawler), mapsLine(r.brawler)), value: t(`${r.tier}티어`, `Tier ${r.tier}`) }
        : { brawler: r.brawler, title, lines: [t(`${num(r.sample)}판 · 픽률 ${pct(r.pickRate)}`, `${num(r.sample)} games · picked ${pct(r.pickRate)}`)], value: pct(r.winRate) };
    // The player's best four, without the ones that do badly here.
    const ready = inv ? rows.filter((r) => (usable!.brawlers[r.brawler]?.power ?? 0) >= MAX_POWER).filter((r, i) => i === 0 || (wide ? r.tier < 'C' || r.tier === 'S' : r.winRate >= 0.48)) : [];
    const others = inv ? rows.slice(0, 12).filter((r) => (usable!.brawlers[r.brawler]?.power ?? 0) < MAX_POWER).slice(0, 3) : [];
    const first = ready[0] ?? rows[0];
    const ko = `${here}${u.map || u.mode ? '에서는' : '에서'}`;
    return reply(
      [
        lead(
          inv && ready.length
            ? role
              ? t(`${ko} 내 ${role} 만렙 중 ${subj(name(first.brawler))} 가장 좋아요.`, `For ${here}, ${name(first.brawler)} is the best of your maxed ${role}.`)
              : t(`${ko} 내 만렙 중 ${subj(name(first.brawler))} 가장 좋아요.`, `For ${here}, ${name(first.brawler)} is the best of your maxed brawlers.`)
            : role
              ? t(`${ko} ${role} ${subj(name(first.brawler))} 가장 좋아요.`, `For ${here}, ${name(first.brawler)} is the best of the ${role}.`)
              : t(`${ko} ${subj(name(first.brawler))} 가장 좋아요.`, `For ${here}, ${name(first.brawler)} is the best.`),
        ),
        ready.length > 0 ? { kind: 'brawlers', head: t('내 만렙 중에서', 'From your power 11s'), rows: ready.slice(0, 4).map((r) => line(r, usable!.brawlers[r.brawler].lent ? t('이번 시즌 무료 만렙', 'Free at power 11 this season') : '')) } : { kind: 'brawlers', rows: rows.slice(0, 5).map((r) => line(r, state(r.brawler))) },
        ready.length > 0 && others.length > 0 && { kind: 'brawlers', head: t('키워 두면 좋은 브롤러', 'Worth raising for this'), rows: others.map((r) => line(r, state(r.brawler))) },
        text(
          wide
            ? t(`최근 ${world.windowDays}일 경쟁전 ${num(model.stats.matches)}판의 승률 순이에요. 많이 뽑힐수록 조금 앞서요.`, `By win rate over ${num(model.stats.matches)} ranked matches of the last ${world.windowDays} days, with a small bonus for often being picked.`)
            : t(`최근 ${world.windowDays}일 이곳의 경쟁전 ${num((u.map ? model.stats.mapMatches.get(u.map) : model.stats.modeMatches.get(u.mode!)) ?? 0)}판의 승률 순이에요.`, `By win rate over ${num((u.map ? model.stats.mapMatches.get(u.map) : model.stats.modeMatches.get(u.mode!)) ?? 0)} ranked matches here in the last ${world.windowDays} days.`),
        ),
      ],
      [about(first.brawler).build, about(first.brawler).counter, others[0] ? about(others[0].brawler).who : Q.next, Q.next],
      { brawler: first.brawler, map: u.map ?? undefined, mode: u.mode ?? undefined },
    );
  };

  // ---------- one brawler ----------
  const costBlock = (k: string, steps: Step[]): Block => ({
    kind: 'costs',
    rows: steps.map((s) => ({ label: s.label, coins: s.coins, pp: s.pp })),
    total: { label: t(`${name(k)} 완성까지`, `To finish ${name(k)}`), ...total(steps) },
  });
  const statBlock = (k: string): Block => {
    const top = world.top && world.top.sample(k, EVERYWHERE) >= 100 ? world.top : null;
    const mine = tally(ask.record.filter((g) => g.brawler === k));
    return {
      kind: 'stats',
      items: [
        { label: t('승률', 'Win rate'), value: pct(model.wrGlobal(k)), note: t(`통산 ${num(games(k))}판`, `${num(games(k))} games`), focus: true },
        { label: t('픽률', 'Pick rate'), value: pct(model.pickRate(k, EVERYWHERE)) },
        ...(top ? [{ label: t('마스터 이상', 'Masters and up'), value: pct(top.wrGlobal(k)), note: t(`${num(top.sample(k, EVERYWHERE))}판`, `${num(top.sample(k, EVERYWHERE))} games`) }] : []),
        ...(mine.games >= ENOUGH_MINE ? [{ label: t('내 승률', 'My win rate'), value: pct(mine.rate), note: t(`${mine.games}판`, `${mine.games} games`) }] : []),
      ],
    };
  };
  const brawler = (k: string): DaptyReply => {
    const o = inv?.brawlers[k];
    const steps = inv ? stepsFor(inv, roster, k) : [];
    const r = rank(k);
    const n = name(k);
    const worth =
      r >= 0.75
        ? t('지금 투자할 만한 브롤러예요.', 'worth the investment now.')
        : r >= 0.45
          ? t('좋아하면 키워도 괜찮지만 1순위는 아니에요.', 'fine to raise if you like playing it, but not a first choice.')
          : t('지금은 급하지 않아요. 재료는 다른 브롤러에게 쓰는 편이 나아요.', 'not urgent now; your resources do more elsewhere.');
    const verdict = !inv
      ? t(`${topicOf(n)} ${worth}`, `${n} is ${worth}`)
      : !o
        ? `${t(`${topicOf(n)} 아직 없는 브롤러예요.`, `You do not own ${n} yet.`)} ${r >= 0.75 ? t('얻으면 바로 키울 만해요.', 'Worth raising as soon as you do.') : r >= 0.45 ? t('있으면 좋지만 급하지는 않아요.', 'Nice to have, not urgent.') : t('지금은 급하지 않아요.', 'Not urgent now.')}`
        : o.power < MAX_POWER
          ? t(`${topicOf(n)} ${worth}`, `${n} is ${worth}`)
          : steps.length
            ? t(`${topicOf(n)} 만렙이에요. ${steps.map((s) => s.label).join(', ')}만 더 갖추면 완성이에요.`, `${n} is at power 11; ${steps.map((s) => s.label).join(', ')} would finish it.`)
            : t(`${topicOf(n)} 경쟁전 준비가 끝난 브롤러예요.`, `${n} is ready for ranked.`);
    const strong = mapsLine(k);
    // Asked about it on a map or in a mode: how it does there.
    const place = u.map ? gameName(u.map) : u.mode ? modeOf(u.mode) : null;
    const ctx = { map: u.map, mode: u.mode ?? (u.map ? (model.stats.mapMode.get(u.map) ?? null) : null) };
    const there = place ? model.sample(k, ctx) : 0;
    const winThere = u.map ? model.wrMap(k, ctx) : u.mode ? model.wrMode(k, u.mode) : 0;
    const buffies = o && o.power >= MAX_POWER ? lackBuffies(inv!, k) : [];
    return reply(
      [
        lead(verdict),
        !!usable?.brawlers[k]?.lent && text(t('이번 시즌에는 경쟁전에서 무료 만렙으로 쓸 수 있어요. 시즌이 바뀌면 빠져요.', 'This season ranked lends it to you at power 11. That ends with the season.')),
        !!place && text(there >= ENOUGH ? t(`${place}에서는 ${num(there)}판에 승률 ${pct(winThere)}예요.`, `On ${place}: ${pct(winThere)} won over ${num(there)} games.`) : t(`${place} 기록은 아직 부족해요.`, `Not enough games on ${place} yet.`)),
        statBlock(k),
        text([t(`전체 ${roster.length}명 중 ${topShare(k)}예요.`, `${topShare(k)} of all ${roster.length} brawlers.`), strong && `${strong}.`].filter(Boolean).join(' ')),
        steps.length > 0 && costBlock(k, steps),
        buffies.length > 0 && text(t(`버피는 3개 중 ${3 - buffies.length}개 있어요.`, `You have ${3 - buffies.length} of its 3 buffies.`)),
      ],
      [about(k).build, about(k).counter, about(k).maps, about(k).team],
      { brawler: k },
    );
  };

  const cost = (k: string): DaptyReply => {
    const o = inv?.brawlers[k];
    if (!o) {
      const c = levelCost(1);
      return reply([lead(t(`파워 1부터라면 만렙까지 ${subj(money(c))} 들어요.`, `From power 1 it takes ${money(c)} to reach 11.`)), !!inv && text(t(`${topicOf(name(k))} 아직 없는 브롤러예요.`, `You do not own ${name(k)} yet.`))], [about(k).who, Q.costs, Q.next], { brawler: k });
    }
    const steps = stepsFor(inv!, roster, k);
    if (!steps.length) return reply([lead(t(`${topicOf(name(k))} 더 쓸 게 없어요. 이미 완성이에요.`, `${name(k)} needs nothing more.`)), lackBuffies(inv!, k).length > 0 && text(t(`남은 건 버피예요. 뽑기 한 번에 ${money(BUFFIE_PULL)}예요.`, `Only buffies are left, at ${money(BUFFIE_PULL)} a pull.`))], [about(k).build, Q.next, Q.hyper], { brawler: k });
    const need = total(steps);
    const short = { coins: Math.max(0, need.coins - (u.coins ?? Infinity)), pp: Math.max(0, need.pp - (u.pp ?? Infinity)) };
    const asked = u.coins !== null || u.pp !== null;
    return reply(
      [
        lead(
          asked
            ? short.coins || short.pp
              ? t(`완성까지는 ${subj(money(short))} 모자라요.`, `You are ${money(short)} short of finishing it.`)
              : t(`그걸로 ${name(k)} 완성까지 충분해요.`, `That is enough to finish ${name(k)}.`)
            : t(`${name(k)} 완성까지 ${subj(money(need))} 들어요.`, `Finishing ${name(k)} takes ${money(need)}.`),
        ),
        costBlock(k, steps),
        steps[0].kind === 'level' && steps.length > 1 && text(t(`만렙만 찍는다면 ${with_(money(steps[0]), '이면', '면')} 돼요. 나머지는 나중에 채워도 괜찮아요.`, `Power 11 alone is ${money(steps[0])}; the rest can wait.`)),
      ],
      [about(k).who, about(k).build, Q.next],
      { brawler: k },
    );
  };

  const build = (k: string): DaptyReply => {
    const ab = getAbilities(k);
    const n = name(k);
    if (u.part === 'buffie') {
      if (!hasBuffies(k)) return reply([lead(t(`${topicOf(n)} 아직 버피가 없는 브롤러예요.`, `The game has no buffies for ${n} yet.`))], [about(k).build, about(k).who], { brawler: k });
      const miss = inv?.brawlers[k] ? lackBuffies(inv, k) : null;
      return reply(
        [
          lead(miss ? (miss.length ? t(`${n} 버피는 3개 중 ${3 - miss.length}개 있어요.`, `You have ${3 - miss.length} of ${n}'s 3 buffies.`) : t(`${n} 버피는 다 모았어요.`, `You have all of ${n}'s buffies.`)) : t(`${n} 버피는 가젯, 스타파워, 하이퍼차지에 하나씩이에요.`, `${n} has a buffie each for gadget, star power and hypercharge.`)),
          text(t(`버피 뽑기는 한 번에 ${money(BUFFIE_PULL)}예요.`, `One pull at the buffie machine is ${money(BUFFIE_PULL)}.`)),
        ],
        [about(k).build, about(k).who],
        { brawler: k },
      );
    }
    if (!ab.sp.length && !ab.gadget.length) return reply([lead(t(`${n} 세팅 자료가 아직 없어요.`, `I have no build data for ${n} yet.`))], [about(k).who, about(k).counter], { brawler: k });
    const want = wanted(roster, k);
    const o = inv?.brawlers[k];
    const mark = (has: boolean) => (o ? (has ? t(' (보유)', ' (owned)') : t(' (없음)', ' (missing)')) : '');
    const list = [
      want.sp && t(`• 스타파워: ${gameName(want.sp)}`, `• Star power: ${gameName(want.sp)}`) + mark(!!o?.sp.includes(want.sp)),
      want.gadget && t(`• 가젯: ${gameName(want.gadget)}`, `• Gadget: ${gameName(want.gadget)}`) + mark(!!o?.gadget.includes(want.gadget)),
      ...want.gears.map((g) => t(`• 기어: ${gearName(g)}`, `• Gear: ${gearName(g)}`) + mark(!!o?.gear.includes(g))),
      ab.hyper[0] && t(`• 하이퍼차지: ${gameName(ab.hyper[0])}`, `• Hypercharge: ${gameName(ab.hyper[0])}`) + mark(!!o?.hyper),
    ].filter(Boolean);
    const steps = o ? stepsFor(inv!, roster, k).filter((s) => s.kind !== 'level') : [];
    return reply(
      [
        lead(t(`${topicOf(n)} 이렇게 맞추면 무난해요.`, `This build works for ${n} in most games.`)),
        text(list.join('\n')),
        steps.length > 0 && costBlock(k, steps),
        text(t('맵과 상대에 따라 달라질 수 있어요. 밴픽 중에는 드래프트 화면이 그 판에 맞춰 골라 줘요.', 'It can change with the map and the enemy; during a draft the draft screen picks for that match.')),
      ],
      [about(k).cost, about(k).counter, about(k).maps],
      { brawler: k },
    );
  };

  const against = (k: string): DaptyReply => {
    const foes = roster
      .map((b) => b.key)
      .filter((o) => o !== k && model.vsGames(k, o) >= ENOUGH)
      .map((o) => ({ o, edge: matchup(model, k, o), win: 1 - model.vsRate(k, o), games: model.vsGames(k, o) }));
    const row = (x: (typeof foes)[number], win: number): BrawlerRow => ({ brawler: x.o, title: state(x.o), lines: [t(`맞대결 ${num(x.games)}판`, `${num(x.games)} games against`)], value: pct(win) });
    // Chosen by the edge, which allows for few games, then listed by the figure on show.
    const hard = foes.filter((x) => x.win > 0.5).sort((a, b) => a.edge - b.edge).slice(0, 5).sort((a, b) => b.win - a.win);
    const easy = foes.filter((x) => x.win < 0.5).sort((a, b) => b.edge - a.edge).slice(0, 3).sort((a, b) => a.win - b.win);
    if (!hard.length) return reply([lead(t(`${obj(name(k))} 확실히 잡는 브롤러가 기록에는 보이지 않아요.`, `No clear counter to ${name(k)} shows up in the games.`))], [about(k).who, about(k).maps], { brawler: k });
    return reply(
      [
        lead(t(`${name(k)} 상대로는 ${subj(name(hard[0].o))} 가장 강해요.`, `${name(hard[0].o)} does best against ${name(k)}.`)),
        { kind: 'brawlers', head: t(`${obj(name(k))} 잡는 브롤러 (상대 승률)`, `Beat ${name(k)} (their win rate)`), rows: hard.map((x) => row(x, x.win)) },
        easy.length > 0 && { kind: 'brawlers', head: t(`${subj(name(k))} 잡는 브롤러 (${name(k)} 승률)`, `${name(k)} beats (its win rate)`), rows: easy.map((x) => row(x, 1 - x.win)) },
      ],
      [about(hard[0].o).who, about(k).team, about(k).maps],
      { brawler: k },
    );
  };

  const team = (k: string): DaptyReply => {
    const pals = roster
      .map((b) => b.key)
      .filter((o) => o !== k && model.withGames(k, o) >= ENOUGH)
      .map((o) => ({ o, extra: model.synergy(k, o), games: model.withGames(k, o), wins: model.stats.with.get(k)?.get(o)?.w ?? 0 }))
      .sort((a, b) => b.extra - a.extra)
      .slice(0, 5)
      .sort((a, b) => b.wins / b.games - a.wins / a.games);
    if (!pals.length) return reply([lead(t(`${name(k)} 조합 기록이 아직 부족해요.`, `Not enough games of ${name(k)} pairs yet.`))], [about(k).who, about(k).counter], { brawler: k });
    return reply(
      [
        lead(t(`${topicOf(name(k))} ${with_(name(pals[0].o), '과', '와')} 가장 잘 맞아요.`, `${name(k)} works best with ${name(pals[0].o)}.`)),
        { kind: 'brawlers', head: t('같은 팀일 때 승률', 'Win rate on one team'), rows: pals.map((x) => ({ brawler: x.o, title: state(x.o), lines: [t(`함께 ${num(x.games)}판`, `${num(x.games)} games together`)], value: pct(x.wins / x.games) })) },
      ],
      [about(k).counter, about(pals[0].o).who, about(k).maps],
      { brawler: k },
    );
  };

  const where = (k: string): DaptyReply => {
    const rows = world.maps
      .map((map) => ({ map, ctx: { map, mode: model.stats.mapMode.get(map) ?? null } }))
      .filter(({ ctx }) => model.sample(k, ctx) >= ENOUGH)
      .map(({ map, ctx }) => ({ map, mode: ctx.mode, win: model.wrMap(k, ctx), games: model.sample(k, ctx) }))
      .sort((a, b) => b.win - a.win);
    if (rows.length < 3) return reply([lead(t(`${name(k)} 맵 기록이 아직 부족해요.`, `Not enough games of ${name(k)} per map yet.`))], [about(k).who, about(k).counter], { brawler: k });
    const line = (r: (typeof rows)[number]) => `• ${gameName(r.map)} (${r.mode ? modeOf(r.mode) : ''}): ${pct(r.win)}, ${t(`${num(r.games)}판`, `${num(r.games)} games`)}`;
    return reply(
      [
        lead(t(`${topicOf(name(k))} ${gameName(rows[0].map)}에서 가장 강해요.`, `${name(k)} is strongest on ${gameName(rows[0].map)}.`)),
        text(rows.slice(0, 5).map(line).join('\n')),
        text(t(`피하면 좋은 맵은 ${rows.slice(-2).reverse().map((r) => `${gameName(r.map)} (${pct(r.win)})`).join(', ')}예요.`, `Better avoided: ${rows.slice(-2).reverse().map((r) => `${gameName(r.map)} (${pct(r.win)})`).join(', ')}.`)),
      ],
      [about(k).counter, about(k).build, about(k).who],
      { brawler: k },
    );
  };

  const compare = (keys: string[]): DaptyReply => {
    const ks = keys.slice(0, 4).sort((a, b) => rank(b) - rank(a));
    const left = (k: string) => (inv?.brawlers[k] ? total(stepsFor(inv, roster, k)) : null);
    // Nearly as good but clearly cheaper to finish wins.
    const costOf = (k: string) => { const c = left(k); return c ? c.coins + c.pp / 2 : Infinity; };
    const near = ks.filter((k) => rank(ks[0]) - rank(k) < 0.1).sort((a, b) => costOf(a) - costOf(b));
    const best = inv && near.length > 1 && costOf(near[0]) < Infinity && costOf(near[0]) < costOf(ks[0]) * 0.7 ? near[0] : ks[0];
    const why = best !== ks[0] ? t('가치는 비슷한데 완성까지 훨씬 적게 들어요.', 'Nearly as good, and much cheaper to finish.') : t('메타, 맵, 승률을 합치면 이쪽이 더 높아요.', 'It is ahead on meta, maps and win rate together.');
    return reply(
      [
        lead(t(`${name(best)}부터 추천해요.`, `I would go with ${name(best)}.`)),
        { kind: 'brawlers', rows: [best, ...ks.filter((k) => k !== best)].map((k) => { const c = left(k); return { brawler: k, title: state(k), lines: lines(figures(k), mapsLine(k), c && (c.coins || c.pp ? t(`완성까지 ${money(c)}`, `${money(c)} to finish`) : t('이미 완성', 'Already finished'))), value: topShare(k) }; }) },
        text(why),
      ],
      [about(best).cost, about(best).build, Q.coins],
      { brawler: best },
    );
  };
  const versus = ([a, b]: string[]): DaptyReply => {
    const n = model.vsGames(a, b);
    if (n < 10) return reply([lead(t(`둘이 맞붙은 기록이 ${n}판뿐이라 말하기 어려워요.`, `They have met only ${n} times, too few to say.`))], [about(a).counter, about(b).counter, t(`${name(a)}랑 ${name(b)} 누구부터 키워?`, `${name(a)} or ${name(b)}, who first?`)], { brawler: a });
    const w = model.vsRate(a, b);
    const together = model.withGames(a, b);
    const pair = model.stats.with.get(a)?.get(b);
    const [x, y, p] = w >= 0.5 ? [a, b, w] : [b, a, 1 - w];
    return reply(
      [
        lead(p < 0.51 ? t(`${with_(name(a), '과', '와')} ${topicOf(name(b))} 거의 반반이에요.`, `${name(a)} against ${name(b)} is close to even.`) : t(`${subj(name(x))} ${obj(name(y))} 상대로 ${pct(p)} 이겨요.`, `${name(x)} wins ${pct(p)} against ${name(y)}.`)),
        text(t(`맞대결 ${num(n)}판 기준이에요.`, `Over ${num(n)} games against each other.`) + (pair && together >= ENOUGH ? ` ${t(`같은 팀일 때는 ${num(together)}판에 승률 ${pct(pair.w / pair.g)}예요.`, `On one team: ${pct(pair.w / pair.g)} of ${num(together)} games.`)}` : '')),
      ],
      [about(x).who, about(y).counter, t(`${name(a)}랑 ${name(b)} 누구부터 키워?`, `${name(a)} or ${name(b)}, who first?`)],
      { brawler: x },
    );
  };

  const unknown = (): DaptyReply => {
    const showdown = NOT_RANKED.test(ask.q);
    return reply(
      [
        lead(showdown ? t('제 자료는 경쟁전 여섯 모드뿐이에요.', 'I only know the six ranked modes.') : t('그건 제가 아는 게 없어요.', 'I do not know about that.')),
        text(showdown ? t('쇼다운과 듀얼은 기록을 모으지 않아서 누가 좋은지 말할 수 없어요.', 'No showdown or duels games are collected, so I cannot say who is good there.') : t('저는 계정 성장과 브롤러 이야기만 할 수 있어요. 이렇게 물어보면 잘 알아들어요.', 'I can talk about your account and brawlers. Questions like these work well.')),
      ],
      [Q.account, Q.next, Q.coins, Q.trophies],
      ask.topic ?? null,
    );
  };

  const [k] = u.brawlers;
  if (!k && NOT_RANKED.test(ask.q)) return [unknown(), 'unknown'];
  const say = (): DaptyReply => {
    switch (u.intent) {
      case 'hello':
        return hello();
      case 'help':
        return help();
      case 'thanks':
        return reply([lead(t('도움이 됐다니 좋아요. 또 물어보세요.', 'Glad it helped. Ask any time.'))], [Q.account, Q.next, Q.record], ask.topic ?? null);
      case 'account':
        return account();
      case 'next':
        return next();
      case 'budget':
        return budget();
      case 'parts':
        return parts();
      case 'costs':
        return costs();
      case 'ranked':
        return ranked();
      case 'trophies':
        return trophies();
      case 'unlock':
        return unlock();
      case 'earn':
        return earn();
      case 'record':
        return record();
      case 'pick':
        return pick();
      case 'brawler':
        return brawler(k);
      case 'cost':
        return cost(k);
      case 'loadout':
        return build(k);
      case 'counter':
        return against(k);
      case 'synergy':
        return team(k);
      case 'maps':
        return where(k);
      case 'compare':
        return compare(u.brawlers);
      case 'versus':
        return versus(u.brawlers);
      default:
        return unknown();
    }
  };
  return [say(), u.intent];
}
