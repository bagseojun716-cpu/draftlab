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
import { type Inventory, lend, readiness } from './inventory.ts';

const GEAR_CODE: Record<string, string> = {
  S: 'SHIELD', D: 'DAMAGE', V: 'VISION', P: 'SPEED', H: 'HEALTH', C: 'SUPER CHARGE', R: 'RELOAD SPEED', G: 'GADGET COOLDOWN', M: 'MYTHIC',
};
const GEAR_KO: Record<string, string> = {
  SHIELD: '보호막', DAMAGE: '피해', VISION: '시야', SPEED: '속도', HEALTH: '회복', 'SUPER CHARGE': '특수 공격 충전', 'RELOAD SPEED': '재장전',
  'GADGET COOLDOWN': '가젯 쿨다운', 'GADGET CHARGE': '가젯 충전', 'PET POWER': '소환물 강화',
};
/** What a gear does, for the ones chosen without a reason of their own. */
const GEAR_DOES: Record<string, () => string> = {
  SHIELD: () => t('체력이 가득 차면 보호막이 생겨요', 'Gives a shield at full health'),
  DAMAGE: () => t('체력이 적을 때 더 세게 때려요', 'Hits harder at low health'),
  VISION: () => t('부시에 숨은 상대를 맞히면 보여요', 'Shows enemies you hit in bushes'),
  SPEED: () => t('부시 안에서 빨라져요', 'Faster inside bushes'),
  HEALTH: () => t('쉴 때 체력이 빨리 차요', 'Heals faster at rest'),
  'SUPER CHARGE': () => t('특수 공격이 빨리 차요', 'Charges the Super faster'),
  'RELOAD SPEED': () => t('재장전이 빨라져요', 'Reloads faster'),
  'GADGET COOLDOWN': () => t('가젯을 더 자주 써요', 'Gadget ready sooner'),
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

export function loadout(roster: Brawler[], key: string, map: string | null, mode: string | null, ally: string[], enemy: string[], given?: Inventory | null): LoadoutAdvice {
  const inv = given && lend(given);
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
        if (sit) {
          if (sit.pick === n) why.push(t(sit.why, sit.en));
        } else if (base && base[i] >= 0.7) why.push(t('자주 쓰는 선택', 'The usual choice'));
        // Only one of the two can be worn, so "both are used" would read as advice to wear both.
        else if (base && base[i] === 0.5) why.push(t(`${3 - n}번도 똑같이 좋아요`, `Number ${3 - n} is just as good`));
        const st = rec ? (squash(rec) === squash(name) ? 1 : 0) : null;
        if (st === 1) why.push(t('많이 추천되는 선택', 'Often recommended'));
        return { name, label: kind === 'sp' ? t(`${n}스타파워`, `Star power ${n}`) : t(`${n}가젯`, `Gadget ${n}`), some: s, site: st, rule: null, why };
      }),
    );
  };
  const sp = two('sp');
  const gadget = two('gadget');
  const idx = (o: LoadoutOption | undefined, kind: 'sp' | 'gadget') => (o ? ab[kind].indexOf(o.name) + 1 : 0);
  /** The gadgets for the star power that is worn: some pairs belong together, others should not be combined. */
  const gadgetsFor = (star: LoadoutOption | undefined): LoadoutOption[] => {
    const n = idx(star, 'sp');
    const first = idx(gadget[0], 'gadget');
    const pair = SOMEONE_PAIRS.find((p) => p.brawler === key && p.sp === n);
    const avoid = SOMEONE_AVOID.some((a) => a.brawler === key && a.sp === n && a.gadget === first);
    const top = pair ? pair.gadget : avoid ? 3 - first : first;
    if (gadget.length < 2 || (!pair && !avoid)) return gadget;
    const fits = t(`${star!.label}와 잘 맞는 가젯`, `Goes well with ${star!.label}`);
    return [...gadget].sort((a, b) => Number(idx(b, 'gadget') === top) - Number(idx(a, 'gadget') === top)).map((g, i) => (i === 0 ? { ...g, why: [fits] } : { ...g, why: [] }));
  };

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
      if (inFew && inMany) why.push(t('어느 맵에서나 좋아요', 'Good on every map'));
      // The measured figure instead of "many" or "few": without a map there is nothing to say about its bushes.
      else if (f && ((inMany && bush >= 0.5) || (inFew && bush < 0.5))) why.push(t(`부시 ${f.bush}%인 이 맵에 맞아요`, `Suits this map with ${f.bush}% bushes`));
      else if (!f && inMany) why.push(t('부시 많은 맵에서 좋아요', 'Good on bushy maps'));
      else if (!f && inFew) why.push(t('부시 적은 맵에서 좋아요', 'Good on open maps'));
      const st = site ? Number(recGears.includes(squash(g))) : null;
      if (st === 1) why.push(t('많이 추천되는 선택', 'Often recommended'));
      let rule = 0.35;
      if (g === 'VISION') rule = f ? 0.15 + 0.8 * bush : 0.4;
      else if (g === 'SPEED') rule = f ? 0.1 + 0.6 * bush : 0.3;
      else if (g === 'SHIELD') {
        rule = 0.5 + 0.15 * burst;
        if (burst >= 2) why.unshift(t(`한 번에 크게 때리는 상대 ${burst}명`, `${burst} enemies with burst damage`));
      } else if (g === 'DAMAGE') rule = 0.5 + (['assassin', 'damage', 'tank'].includes(myRole) ? 0.2 : 0) + (count('tank') ? 0.1 : 0);
      else if (g === 'HEALTH') rule = 0.3 + (myRole === 'tank' ? 0.15 : 0) + (burst === 0 && enemy.length >= 2 ? 0.15 : 0);
      if (!why.length && GEAR_DOES[g]) why.push(GEAR_DOES[g]());
      return { name: g, label: gearName(g), some: s, site: st, rule: clamp(rule), why };
    }),
  );

  // The player's own brawler: what is owned comes first, and the advice says when the first choice is missing.
  const own = inv?.brawlers[key];
  const lack: string[] = [];
  const mine = (list: LoadoutOption[], have: string[], kind: 'sp' | 'gadget' | 'gear', need: number) => {
    if (!own || !list.length) return list;
    const marked = list.map((o) => ({ ...o, owned: have.includes(o.name) }));
    const got = marked.filter((o) => o.owned);
    const gone = marked.slice(0, need).filter((o) => !o.owned);
    const title = (o: LoadoutOption) => (kind === 'gear' ? o.label : gameName(o.name));
    const word = { sp: t('스타파워가', 'star power'), gadget: t('가젯이', 'gadget'), gear: t('기어가', 'gear') }[kind];
    const first = marked.slice(0, need).map(title).join(', ');
    const missing = gone.map(title).join(', ');
    if (!got.length) lack.push(t(`${word} 없어요. 얻는다면 ${first}부터예요.`, `No ${word} yet. If you get one, start with ${first}.`));
    else if (gone.length) lack.push(t(`${missing} ${word} 없어서 가진 것 중에 골랐어요.`, `You do not have the ${word} ${missing}, so this is chosen from what you own.`));
    return [...got, ...marked.filter((o) => !o.owned)];
  };
  const spMine = mine(sp, own?.sp ?? [], 'sp', 1);
  // The gadget has to fit the star power that is really worn, not one the player does not have.
  const gadgetMine = mine(gadgetsFor(spMine[0]?.owned === false ? sp[0] : spMine[0]), own?.gadget ?? [], 'gadget', 1);
  const gearsMine = mine(gears, own?.gear ?? [], 'gear', 2);
  // What the notes above already say about the parts is not said again.
  const full = inv && own ? readiness(inv, key) : undefined;
  const said = [t('스타파워 없음', 'No star power'), t('가젯 없음', 'No gadget'), t('기어 없음', 'No gears')];
  const ready = full && { ...full, missing: full.missing.filter((x) => !said.includes(x)) };

  const video = SOMEONE_VIDEOS.find((v) => v.id === (LOADOUT_SOURCE[key] ?? 'd-_7M5n1iD8'))!;
  const notes: string[] = [...lack];
  if (own?.lent) notes.push(t('경쟁전이 이번 시즌에 무료로 빌려주는 만렙이에요.', 'Ranked lends you this one at power 11 this season.'));
  if (!some) notes.push(t('세팅 자료가 적은 브롤러예요. 맵과 상대 조합으로 골랐어요.', 'Little loadout data for this brawler yet: chosen from the map and the enemy picks.'));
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
