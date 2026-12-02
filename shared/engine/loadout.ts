/**
 * Loadout for the 15-second preparation screen.
 * 50% SOMEONE (by map bushiness and the situations the channel explains) and 50% everything else:
 * brawl-up.com's recommended build (30%) and rules from this map and the enemy picks (20%).
 * Brawlers the channel has not covered use the other half only, and say so.
 */
import { gameName, t } from '../i18n.ts';
import type { Brawler, LoadoutAdvice, LoadoutOption, Role } from '../types.ts';
import { bushiness, isOpen, isWatery, mapFeature } from '../meta/mapFeatures.ts';
import { LOADOUT_SOURCE, SOMEONE_AVOID, SOMEONE_PAIRS, SOMEONE_SITUATIONS, SOMEONE_VIDEOS, someoneLoadout } from '../meta/someone.ts';
import { type BrawlUpPage, squash } from '../meta/siteParse.ts';
import { getAbilities, siteFacts } from './facts.ts';
import { type Inventory, readiness } from './inventory.ts';

const GEAR_CODE: Record<string, string> = {
  S: 'SHIELD', D: 'DAMAGE', V: 'VISION', P: 'SPEED', H: 'HEALTH', C: 'SUPER CHARGE', R: 'RELOAD SPEED', G: 'GADGET COOLDOWN', M: 'MYTHIC',
};
const GEAR_KO: Record<string, string> = {
  SHIELD: '보호막', DAMAGE: '피해', VISION: '시야', SPEED: '속도', HEALTH: '회복', 'SUPER CHARGE': '특수 공격 충전', 'RELOAD SPEED': '재장전',
  'GADGET COOLDOWN': '가젯 쿨다운', 'GADGET CHARGE': '가젯 충전', 'PET POWER': '소환물 강화',
};
/** A gear's name in the chosen language. */
export const gearName = (g: string) => t(GEAR_KO[g] ?? gameName(g), gameName(g));
export const SHARE = { someone: 0.5, site: 0.3, rule: 0.2 } as const;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

interface Raw {
  name: string;
  label: string;
  some: number | null;
  site: number | null;
  rule: number | null;
  why: string[];
}

/**
 * Weighted score of each option. SOMEONE keeps half whenever the channel covered the brawler; the
 * sources that make up the other half share it, and take everything when the channel did not.
 */
function finish(opts: Raw[]): LoadoutOption[] {
  return opts
    .map((o) => {
      const parts: [number | null, number][] = [
        [o.some, SHARE.someone],
        [o.site, SHARE.site],
        [o.rule, SHARE.rule],
      ];
      const rest = parts.slice(1).reduce((s, [v, p]) => s + (v === null ? 0 : p), 0);
      const half = o.some === null ? 1 : 1 - SHARE.someone;
      for (const x of parts.slice(1)) x[1] = rest ? (x[1] / rest) * half : 0;
      const w = parts.reduce((s, [v, p]) => s + (v === null ? 0 : p), 0) || 1;
      const pct = ([v, p]: [number | null, number]) => (v === null ? 0 : Math.round((100 * p) / w));
      return {
        name: o.name,
        label: o.label,
        score: Math.round((100 * parts.reduce((s, [v, p]) => s + (v ?? 0) * (v === null ? 0 : p), 0)) / w),
        share: { someone: pct(parts[0]), site: pct(parts[1]), rule: pct(parts[2]) },
        why: o.why,
        some: o.some ?? 0,
      };
    })
    .sort((a, b) => b.score - a.score || b.some - a.some)
    .map(({ some: _, ...o }) => o);
}

export function loadout(roster: Brawler[], key: string, map: string | null, mode: string | null, ally: string[], enemy: string[], inv?: Inventory | null): LoadoutAdvice {
  const roleOf = (k: string): Role => roster.find((b) => b.key === k)?.role ?? 'unknown';
  const f = mapFeature(map);
  const bush = f ? bushiness(f) : 0.5;
  const roles = enemy.map(roleOf);
  const count = (...rs: Role[]) => roles.filter((r) => rs.includes(r)).length;
  const close = count('tank', 'assassin');
  const ranged = count('marksman', 'thrower', 'controller', 'damage');
  const myRole = roleOf(key);

  const cond = new Set<string>(enemy.map((e) => `vs:${e}`));
  if (mode) cond.add(`mode:${mode}`);
  if (f && isWatery(f)) cond.add('map:water');
  if (f && isOpen(f)) cond.add('map:open');
  if (count('assassin')) cond.add('enemy:assassin');
  if (count('tank')) cond.add('enemy:tank');
  if (close >= 2) cond.add('enemy:close');
  if (close === 0 && ranged >= 2) cond.add('enemy:ranged');

  const ab = getAbilities(key);
  const some = someoneLoadout(key);
  const site = siteFacts('brawlup-page').get(key) as BrawlUpPage | undefined;
  const situations = SOMEONE_SITUATIONS.filter((s) => s.brawler === key && cond.has(s.when));

  // ---------- star power & gadget ----------
  const two = (kind: 'sp' | 'gadget') => {
    const base = some ? (kind === 'sp' ? some.sp : some.gadget) : null;
    const sit = situations.find((s) => s.kind === kind);
    const rec = site ? (kind === 'sp' ? site.recStar : site.recGadget) : null;
    return finish(
      ab[kind].slice(0, 2).map((name, i) => {
        const n = i + 1;
        const why: string[] = [];
        let s: number | null = base ? base[i] : null;
        if (s !== null && sit) s = sit.pick === n ? 0.9 : 0.1;
        if (sit?.pick === n) why.push(t(`섬원: ${sit.why}`, `SOMEONE: ${sit.en}`));
        else if (base && base[i] >= 0.7) why.push(t('섬원 기본 선택', 'SOMEONE’s usual choice'));
        else if (base && base[i] === 0.5) why.push(t('섬원: 둘 다 사용', 'SOMEONE: uses both'));
        const st = rec ? (squash(rec) === squash(name) ? 1 : 0) : null;
        if (st === 1) why.push(t('brawl-up 추천', 'brawl-up pick'));
        return { name, label: kind === 'sp' ? t(`${n}스타파워`, `Star power ${n}`) : t(`${n}가젯`, `Gadget ${n}`), some: s, site: st, rule: null, why };
      }),
    );
  };
  const sp = two('sp');
  const gadget = two('gadget');
  const idx = (o: LoadoutOption | undefined, kind: 'sp' | 'gadget') => (o ? ab[kind].indexOf(o.name) + 1 : 0);
  const swapGadget = (why: string) => {
    if (gadget.length < 2) return;
    gadget.reverse();
    gadget[0].why.push(why);
  };
  // Pairs the channel says belong together, or should not be combined.
  if (SOMEONE_AVOID.some((a) => a.brawler === key && a.sp === idx(sp[0], 'sp') && a.gadget === idx(gadget[0], 'gadget'))) swapGadget(t('섬원: 이 스타파워와는 다른 가젯을 피함', 'SOMEONE: not this gadget with this star power'));
  const pair = SOMEONE_PAIRS.find((p) => p.brawler === key && p.sp === idx(sp[0], 'sp'));
  if (pair && idx(gadget[0], 'gadget') !== pair.gadget) swapGadget(t('섬원: 이 스타파워와 함께 쓰는 가젯', 'SOMEONE: the gadget for this star power'));

  // ---------- gears ----------
  const few = some ? [...some.few].map((c) => GEAR_CODE[c]) : [];
  const many = some ? [...some.many].map((c) => GEAR_CODE[c]) : [];
  const special = ab.gear.filter((g) => !(g in GEAR_KO));
  // "Mythic" in the channel's list is the brawler's own special gear, if the game still has it.
  const real = (g: string) => (g === 'MYTHIC' ? (special[0] ?? null) : ab.gear.includes(g) ? g : null);
  const recGears = (site?.recGears ?? []).map(squash);
  const burst = count('assassin', 'marksman');
  const gears = finish(
    ab.gear.map((g) => {
      const why: string[] = [];
      const inFew = few.some((x) => real(x) === g);
      const inMany = many.some((x) => real(x) === g);
      const s = some ? (1 - bush) * Number(inFew) + bush * Number(inMany) : null;
      if (inFew && inMany) why.push(t('섬원: 항상', 'SOMEONE: always'));
      else if (inMany && bush >= 0.5) why.push(t('섬원: 부시 많은 맵', 'SOMEONE: maps with many bushes'));
      else if (inFew && bush < 0.5) why.push(t('섬원: 부시 적은 맵', 'SOMEONE: maps with few bushes'));
      const st = site ? Number(recGears.includes(squash(g))) : null;
      if (st === 1) why.push(t('brawl-up 추천', 'brawl-up pick'));
      let rule = 0.35;
      if (g === 'VISION') {
        rule = f ? 0.15 + 0.8 * bush : 0.4;
        if (f && bush >= 0.6) why.push(t(`이 맵 부시 ${f.bush}%`, `Bushes on this map ${f.bush}%`));
      } else if (g === 'SPEED') rule = f ? 0.1 + 0.6 * bush : 0.3;
      else if (g === 'SHIELD') {
        rule = 0.5 + 0.15 * burst;
        if (burst >= 2) why.push(t(`상대 순간 화력 ${burst}명`, `${burst} enemies with burst damage`));
      } else if (g === 'DAMAGE') rule = 0.5 + (['assassin', 'damage', 'tank'].includes(myRole) ? 0.2 : 0) + (count('tank') ? 0.1 : 0);
      else if (g === 'HEALTH') rule = 0.3 + (myRole === 'tank' ? 0.15 : 0) + (burst === 0 && enemy.length >= 2 ? 0.15 : 0);
      return { name: g, label: gearName(g), some: s, site: st, rule: clamp(rule), why };
    }),
  );

  // The player's own brawler: what is owned comes first, and the advice says when the first choice is missing.
  const own = inv?.brawlers[key];
  const ready = inv && own ? readiness(inv, key, { sp: sp[0]?.name, gadget: gadget[0]?.name, gears: gears.slice(0, 2).map((g) => g.name) }) : undefined;
  const lack: string[] = [];
  const mine = (list: LoadoutOption[], have: string[], kind: 'sp' | 'gadget' | 'gear', need: number) => {
    if (!own || !list.length) return list;
    const marked = list.map((o) => ({ ...o, owned: have.includes(o.name) }));
    const got = marked.filter((o) => o.owned);
    const gone = marked.slice(0, need).filter((o) => !o.owned);
    const title = (o: LoadoutOption) => (kind === 'gear' ? o.label : gameName(o.name));
    const word = { sp: t('스타파워가', 'star power'), gadget: t('가젯이', 'gadget'), gear: t('기어가', 'gear') }[kind];
    const plain = { sp: t('스타파워', 'star power'), gadget: t('가젯', 'gadget'), gear: t('기어', 'gear') }[kind];
    const first = marked.slice(0, need).map(title).join(', ');
    const missing = gone.map(title).join(', ');
    if (!got.length) lack.push(t(`${word} 없어요. 얻는다면 ${first}부터예요.`, `No ${word} yet. If you get one, start with ${first}.`));
    else if (gone.length) lack.push(t(`추천 ${plain} 중 ${missing} 미보유. 가진 것 중에 골랐어요.`, `You do not have the recommended ${plain} ${missing}, so this is chosen from what you own.`));
    return [...got, ...marked.filter((o) => !o.owned)];
  };
  const spMine = mine(sp, own?.sp ?? [], 'sp', 1);
  const gadgetMine = mine(gadget, own?.gadget ?? [], 'gadget', 1);
  const gearsMine = mine(gears, own?.gear ?? [], 'gear', 2);

  const video = SOMEONE_VIDEOS.find((v) => v.id === (LOADOUT_SOURCE[key] ?? 'd-_7M5n1iD8'))!;
  const notes: string[] = [...lack];
  if (!some) notes.push(t('섬원 채널이 아직 다루지 않은 브롤러예요. brawl-up 추천과 맵·상대 조합만으로 골랐어요.', 'SOMEONE has not covered this brawler yet. Chosen from the brawl-up build, the map and the enemy picks only.'));
  if (!site) notes.push(t('brawl-up 추천 세팅을 아직 받지 못했어요.', 'The brawl-up build has not been fetched yet.'));
  if (map && !f) notes.push(t('이 맵의 부시 자료가 없어 부시를 보통으로 보고 골랐어요.', 'No bush data for this map, so an average amount was assumed.'));
  if (!ab.sp.length) notes.push(t('스타파워·가젯 목록이 아직 없어요 (공식 API 동기화 필요).', 'No list of star powers and gadgets yet (the official API has to be synced).'));
  return {
    brawler: key,
    sp: spMine,
    gadget: gadgetMine,
    gears: gearsMine.slice(0, 4),
    ready,
    hyper: ab.hyper[0] ?? null,
    bush: f ? { percent: f.bush, level: bush < 0.34 ? t('적음', 'few') : bush < 0.67 ? t('보통', 'average') : t('많음', 'many') } : null,
    source: some ? { videoId: video.id, date: video.date, about: t(video.about, video.en) } : null,
    notes,
  };
}
