/**
 * What the player's brawlers still lack, what that costs, and what is worth buying first. "Finished" means ready for
 * ranked: power 11 with a gadget, a star power, two gears and the hypercharge.
 */
import { gameName, t } from '../i18n.ts';
import type { Brawler } from '../types.ts';
import { getAbilities, hasBuffies } from '../engine/facts.ts';
import type { Inventory } from '../engine/inventory.ts';
import { gearName, loadout } from '../engine/loadout.ts';
import { logit, type MetaModel } from '../engine/model.ts';
import { metaParts, zscores } from '../engine/scoring.ts';
import { strongMaps } from '../engine/upgrade.ts';
import { levelCost, MAX_POWER, PRICE, RANKED } from './costs.ts';

export interface Rating {
  score: number;
  /** Share of the roster it stands above, 0..1. */
  pct: number;
  /** Current ranked maps where it stands out. */
  maps: string[];
}
/** How much each brawler counts in ranked now: the same mix as the "next to max" advice, over the whole roster. */
export function ratings(model: MetaModel, roster: Brawler[], maps: string[]): Map<string, Rating> {
  const meta = metaParts(model, roster).total;
  const strong = strongMaps(model, roster, maps);
  const zMaps = zscores(new Map(roster.map((b) => [b.key, strong.get(b.key)?.length ?? 0])));
  const zWin = zscores(new Map(roster.map((b) => [b.key, logit(model.wrGlobal(b.key))])));
  const scored = roster
    .map((b) => ({ key: b.key, score: 0.45 * (meta.get(b.key) ?? 0) + 0.35 * (zMaps.get(b.key) ?? 0) + 0.2 * (zWin.get(b.key) ?? 0) }))
    .sort((a, b) => a.score - b.score);
  return new Map(scored.map((s, i) => [s.key, { score: s.score, pct: scored.length > 1 ? i / (scored.length - 1) : 0.5, maps: strong.get(s.key) ?? [] }]));
}

export type StepKind = 'level' | 'gadget' | 'sp' | 'gear' | 'hyper';
export interface Step {
  kind: StepKind;
  brawler: string;
  label: string;
  coins: number;
  pp: number;
  /** How much it adds, on the scale the pick advice uses for what is missing (inventory.ts). */
  gain: number;
}

/** The first choice of each kind when everything were owned. */
export function wanted(roster: Brawler[], key: string) {
  const l = loadout(roster, key, null, null, [], []);
  return { sp: l.sp[0]?.name, gadget: l.gadget[0]?.name, gears: l.gears.slice(0, 2).map((g) => g.name) };
}

/** What this brawler needs to be finished, in the order to get it; empty when it is finished or not owned. */
export function stepsFor(inv: Inventory, roster: Brawler[], key: string): Step[] {
  const o = inv.brawlers[key];
  if (!o) return [];
  const ab = getAbilities(key);
  const want = wanted(roster, key);
  const steps: Step[] = [];
  const add = (kind: StepKind, label: string, gain: number, c: { coins: number; pp: number }) => steps.push({ kind, brawler: key, label, gain, ...c });
  if (o.power < MAX_POWER) add('level', t(`파워 ${o.power} → 11`, `Power ${o.power} → 11`), 14, levelCost(o.power));
  const has = (owned: string[], possible: string[]) => owned.some((x) => possible.includes(x));
  if (ab.gadget.length && !has(o.gadget, ab.gadget)) add('gadget', t(`가젯 ${gameName(want.gadget ?? ab.gadget[0])}`, `Gadget ${gameName(want.gadget ?? ab.gadget[0])}`), 6, { coins: PRICE.gadget, pp: 0 });
  if (ab.sp.length && !has(o.sp, ab.sp)) add('sp', t(`스타파워 ${gameName(want.sp ?? ab.sp[0])}`, `Star power ${gameName(want.sp ?? ab.sp[0])}`), 6, { coins: PRICE.sp, pp: 0 });
  const lackGears = want.gears.filter((g) => !o.gear.includes(g)).slice(0, Math.max(0, 2 - o.gear.length));
  lackGears.forEach((g, i) => add('gear', t(`${gearName(g)} 기어`, `${gearName(g)} gear`), o.gear.length + i === 0 ? 3 : 1.5, { coins: PRICE.gear, pp: 0 }));
  if (ab.hyper.length && !o.hyper) add('hyper', t('하이퍼차지', 'Hypercharge'), 4, { coins: PRICE.hyper, pp: 0 });
  return steps;
}

/** Buffies the game has for this brawler that the player lacks. */
export function lackBuffies(inv: Inventory, key: string): ('gadget' | 'sp' | 'hyper')[] {
  const o = inv.brawlers[key];
  if (!o || !hasBuffies(key)) return [];
  return (['gadget', 'sp', 'hyper'] as const).filter((k) => !o.buffies[k]);
}

export const total = (steps: { coins: number; pp: number }[]) => steps.reduce((s, x) => ({ coins: s.coins + x.coins, pp: s.pp + x.pp }), { coins: 0, pp: 0 });
export const maxedOf = (inv: Inventory) => Object.entries(inv.brawlers).filter(([, b]) => b.power >= MAX_POWER).map(([k]) => k);

export interface Plan {
  buys: Step[];
  left: { coins: number | null; pp: number | null };
  /** The most useful thing the budget does not reach, and what is short for it. */
  goal: { step: Step; short: { coins: number; pp: number } } | null;
}

/**
 * What to buy first: the most gain for the cost, on brawlers that count in ranked now. Parts are only bought for a
 * brawler at power 11 (ranked takes no other), and until the player has the brawlers ranked asks for, a new power 11
 * counts extra. A budget of null means that currency is not limited; `parts` leaves level-ups out.
 */
export function plan(inv: Inventory, roster: Brawler[], rate: Map<string, Rating>, mains: string[], budget: { coins: number | null; pp: number | null }, { limit = 5, onePerBrawler = false, parts = false } = {}): Plan {
  const liked = new Set(mains);
  let maxed = maxedOf(inv).length;
  const left = { ...budget };
  const queue = new Map<string, Step[]>();
  for (const b of roster) {
    const steps = stepsFor(inv, roster, b.key);
    if (steps.length && !(parts && steps[0].kind === 'level')) queue.set(b.key, steps);
  }
  const worth = (s: Step) => {
    const r = rate.get(s.brawler)?.pct ?? 0.5;
    return (s.kind === 'level' && maxed < RANKED.brawlers ? s.gain + 6 : s.gain) * (0.12 + r * r) * (liked.has(s.brawler) ? 1.4 : 1);
  };
  // Power points come along with play faster than coins, so they weigh half.
  const perCost = (s: Step) => worth(s) / (s.coins + s.pp / 2 + 200);
  const open = () => [...queue.values()].flatMap((steps) => (steps[0].kind === 'level' ? [steps[0]] : steps));
  const fits = (s: Step) => (left.coins === null || s.coins <= left.coins) && (left.pp === null || s.pp <= left.pp);
  const buys: Step[] = [];
  while (buys.length < limit) {
    const best = open().filter(fits).sort((a, b) => perCost(b) - perCost(a))[0];
    if (!best) break;
    buys.push(best);
    if (left.coins !== null) left.coins -= best.coins;
    if (left.pp !== null) left.pp -= best.pp;
    if (best.kind === 'level') maxed++;
    const rest = queue.get(best.brawler)!.filter((s) => s !== best);
    if (rest.length && !onePerBrawler) queue.set(best.brawler, rest);
    else queue.delete(best.brawler);
  }
  const goalStep = open().filter((s) => !fits(s)).sort((a, b) => perCost(b) - perCost(a))[0];
  const goal = goalStep
    ? { step: goalStep, short: { coins: left.coins === null ? 0 : Math.max(0, goalStep.coins - left.coins), pp: left.pp === null ? 0 : Math.max(0, goalStep.pp - left.pp) } }
    : null;
  return { buys, left, goal };
}
