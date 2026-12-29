/**
 * Which brawler to raise to power 11 next. Among the player's own brawlers below power 11: the ones that count most
 * in ranked now (the meta part of the pick advice, 45%), that are strong on many of the current ranked maps (35%) and
 * that win (20%). A brawler the player likes to play counts extra; one far from power 11 a little less, since it costs
 * more to get there.
 */
import type { Brawler, UpgradePick } from '../types.ts';
import type { Inventory } from './inventory.ts';
import { logit, type MetaModel } from './model.ts';
import { metaParts, zscores } from './scoring.ts';

/** Rough power points for each level up, by the level it starts from; only the shape matters here (how far is far). */
const LEVEL_COST: Record<number, number> = { 1: 20, 2: 30, 3: 50, 4: 80, 5: 130, 6: 210, 7: 340, 8: 550, 9: 890, 10: 1440 };
const costTo11 = (power: number) => Object.entries(LEVEL_COST).reduce((s, [p, c]) => s + (Number(p) >= power ? c : 0), 0);
const FULL = costTo11(1);
/** A map counts as strong for a brawler when its win rate there is this far above the roster's, in standard deviations. */
const STRONG = 0.85;

/** For each brawler, the current ranked maps where its win rate stands out (with enough games to say so). */
export function strongMaps(model: MetaModel, roster: Brawler[], maps: string[]): Map<string, string[]> {
  const strong = new Map<string, string[]>();
  for (const map of maps) {
    const ctx = { map, mode: model.stats.mapMode.get(map) ?? null };
    const z = zscores(new Map(roster.map((b) => b.key).filter((k) => model.sample(k, ctx) >= 30).map((k) => [k, model.adv(k, ctx)])));
    for (const [k, v] of z) if (v >= STRONG) strong.set(k, [...(strong.get(k) ?? []), map]);
  }
  return strong;
}

export function upgradeAdvice(model: MetaModel, roster: Brawler[], inv: Inventory, maps: string[], mains: string[], limit = 5): UpgradePick[] {
  const known = new Set(roster.map((b) => b.key));
  const owned = Object.entries(inv.brawlers).filter(([k, b]) => known.has(k) && b.power < 11);
  if (!owned.length) return [];
  const meta = metaParts(model, roster).total;
  const strong = strongMaps(model, roster, maps);
  const zMaps = zscores(new Map(owned.map(([k]) => [k, strong.get(k)?.length ?? 0])));
  const zWin = zscores(new Map(owned.map(([k]) => [k, logit(model.wrGlobal(k))])));
  const liked = new Set(mains);
  const all = { map: null, mode: null };
  return owned
    .map(([k, b]) => ({
      brawler: k,
      power: b.power,
      score: 0.45 * (meta.get(k) ?? 0) + 0.35 * (zMaps.get(k) ?? 0) + 0.2 * (zWin.get(k) ?? 0) + (liked.has(k) ? 0.4 : 0) - 0.3 * (costTo11(b.power) / FULL),
      winRate: model.wrGlobal(k),
      games: model.sample(k, all),
      pickRate: model.pickRate(k, all),
      maps: strong.get(k) ?? [],
      liked: liked.has(k),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
