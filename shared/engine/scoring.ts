/**
 * Pick score = 40% enemy picks + 35% map + 20% current meta + 5% ally synergy (weights set by the user).
 * Those are the weights once the whole enemy team is known. An enemy pick not made yet says nothing, so its share goes to
 * the map: with no enemy picks the advice is above all what wins on this map.
 * Every part is turned into a z-score over the brawlers that can still be picked, so a weight means
 * the same thing for every part. A part with nothing to say (no allies yet) gives its weight to the others.
 */
import type { Brawler, Role } from '../types.ts';
import type { PlanetMap } from '../meta/siteParse.ts';
import { SOMEONE_COUNTERS, SOMEONE_MODES, SOMEONE_TIERS, someoneFresh } from '../meta/someone.ts';
import { siteFacts } from './facts.ts';
import { type Ctx, logit, type MetaModel } from './model.ts';

export const WEIGHTS = { enemy: 0.4, synergy: 0.05, map: 0.35, meta: 0.2 } as const;
export type Part = keyof typeof WEIGHTS;

/** Share of the enemy weight that stays when no enemy pick is known: how open a brawler is to being countered. */
const ENEMY_UNSEEN = 0.25;
export function partWeights(enemies: number, allies: number): Record<Part, number> {
  const enemy = WEIGHTS.enemy * (ENEMY_UNSEEN + (1 - ENEMY_UNSEEN) * Math.min(1, enemies / 3));
  const w = { enemy, synergy: allies ? WEIGHTS.synergy : 0, map: WEIGHTS.map + WEIGHTS.enemy - enemy, meta: WEIGHTS.meta };
  const sum = w.enemy + w.synergy + w.map + w.meta;
  return { enemy: w.enemy / sum, synergy: w.synergy / sum, map: w.map / sum, meta: w.meta / sum };
}

/**
 * How much each source counts inside the meta part. Tried on 87,000 later ranked matches: the results of the games we
 * count named the winning team in 53.9%, the sites' tiers in 52.7%, the channel's tier list in 50% (nothing), so the
 * games lead, and the list only counts while it is new.
 */
const META_MIX = { someone: 0.15, sites: 0.25, own: 0.6 } as const;
/** The shares that count today, as they add up to 1. */
export function metaMix(): Record<keyof typeof META_MIX, number> {
  const someone = someoneFresh() ? META_MIX.someone : 0;
  const sum = someone + META_MIX.sites + META_MIX.own;
  return { someone: someone / sum, sites: META_MIX.sites / sum, own: META_MIX.own / sum };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

/** z-scores over the keys that have a value; missing keys are left out (read as 0 = average). */
export function zscores(values: Map<string, number>, clip = 2.5): Map<string, number> {
  const xs = [...values.values()];
  const m = mean(xs);
  const sd = Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
  const out = new Map<string, number>();
  for (const [k, v] of values) out.set(k, sd < 1e-9 ? 0 : Math.max(-clip, Math.min(clip, (v - m) / sd)));
  return out;
}

/** SOMEONE tier with the order inside the tier, as one number (higher = better). */
export function someoneScore(): Map<string, number> {
  const out = new Map<string, number>();
  for (const [t, list] of Object.entries(SOMEONE_TIERS)) list.forEach((k, i) => out.set(k, 7 - Number(t) - (i / list.length) * 0.9));
  return out;
}
export function someoneTier(k: string): number | null {
  for (const [t, list] of Object.entries(SOMEONE_TIERS)) if (list.includes(k)) return Number(t);
  return null;
}

export interface MetaParts {
  total: Map<string, number>;
  someone: Map<string, number>;
  sites: Map<string, number>;
  own: Map<string, number>;
}

export function metaParts(model: MetaModel, roster: Brawler[]): MetaParts {
  const keys = roster.map((b) => b.key);
  const some = someoneFresh() ? zscores(new Map([...someoneScore()].filter(([k]) => keys.includes(k)))) : new Map<string, number>();
  const up = zscores(new Map([...siteFacts('brawlup-tier')].map(([k, v]) => [k, Number(v)])));
  const bs = zscores(new Map([...siteFacts('brawlstats-tier')].map(([k, v]) => [k, 5 - Number(v)])));
  const sites = new Map<string, number>();
  for (const k of keys) {
    // brawlstats only lists part of the roster, so it counts where it has an opinion.
    const parts = [up.get(k), bs.get(k)].filter((x): x is number => x !== undefined);
    if (parts.length) sites.set(k, mean(parts));
  }
  const wins = zscores(new Map(keys.filter((k) => (model.stats.global.get(k)?.g ?? 0) >= 30).map((k) => [k, logit(model.wrGlobal(k))])));
  const picks = zscores(new Map(keys.map((k) => [k, Math.log((model.stats.global.get(k)?.g ?? 0) + 20)])));
  const own = new Map<string, number>();
  for (const k of keys) if (wins.has(k)) own.set(k, 0.85 * wins.get(k)! + 0.15 * (picks.get(k) ?? 0));
  const total = new Map<string, number>();
  for (const k of keys) {
    let s = 0;
    let w = 0;
    for (const [src, m] of [['someone', some], ['sites', sites], ['own', own]] as const) {
      const v = m.get(k);
      if (v === undefined) continue;
      s += META_MIX[src] * v;
      w += META_MIX[src];
    }
    if (w) total.set(k, s / w);
  }
  return { total: zscores(total), someone: some, sites, own };
}

/** How a role does on this map compared with how it does everywhere (our ranked games), in logits. */
export function roleOnMap(model: MetaModel, roster: Brawler[], ctx: Ctx): Map<Role, { edge: number; games: number }> {
  const out = new Map<Role, { edge: number; games: number }>();
  const table = ctx.map ? model.stats.byMap.get(ctx.map) : ctx.mode ? model.stats.byMode.get(ctx.mode) : undefined;
  if (!table) return out;
  const acc = new Map<Role, { g: number; w: number; e: number }>();
  for (const b of roster) {
    const gw = table.get(b.key);
    if (!gw || b.role === 'unknown') continue;
    const a = acc.get(b.role) ?? { g: 0, w: 0, e: 0 };
    a.g += gw.g;
    a.w += gw.w;
    a.e += gw.g * model.wrGlobal(b.key);
    acc.set(b.role, a);
  }
  for (const [role, a] of acc) {
    const prior = a.e / a.g;
    const smooth = (a.w + 150 * prior) / (a.g + 150);
    out.set(role, { edge: logit(smooth) - logit(prior), games: a.g });
  }
  return out;
}

/** Structural counters named by the channel: +1 = b answers e, -1 = e answers b. */
export const namedCounter = (b: string, e: string): number => (SOMEONE_COUNTERS[e]?.includes(b) ? 1 : 0) - (SOMEONE_COUNTERS[b]?.includes(e) ? 1 : 0);
const NAMED_LOGIT = 0.25;

/** Matchup of b against e in logits: our games plus the channel's structural counters. */
export const matchup = (model: MetaModel, b: string, e: string) => model.counter(b, e) + namedCounter(b, e) * NAMED_LOGIT;

export interface Scored {
  key: string;
  /** 0..100, 50 = an average available pick. */
  score: number;
  z: Record<Part, number>;
  weights: Record<Part, number>;
  /** Matchups against the enemy brawlers already picked. */
  versus: { key: string; value: number; games: number; named: number }[];
  /** Brawlers still available that would answer this pick best, weighted by how often they are played. */
  threats: { key: string; value: number }[];
  mapRate: number;
  mapGames: number;
  /** Brawl Planet's ranked figures for this brawler on this map, when they were read. */
  planet: { rate: number; games: number; z: number } | null;
}

/** Brawl Planet figures count for a brawler from this many ranked games on the map. */
const PLANET_MIN_GAMES = 300;

export function scorePicks(
  model: MetaModel,
  roster: Brawler[],
  meta: MetaParts,
  available: string[],
  team: string[],
  opp: string[],
  ctx: Ctx,
): Scored[] {
  const role = new Map(roster.map((b) => [b.key, b.role]));
  const oppLeft = Math.max(0, 3 - opp.length);
  // Who the other team is likely to add, by how often it is played on this map.
  const likely = available
    .map((k) => [k, model.pickRate(k, ctx)] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 24);
  const likelySum = likely.reduce((s, [, p]) => s + p, 0) || 1;

  const roles = roleOnMap(model, roster, ctx);
  const upPages = siteFacts('brawlup-modes');
  const planet = ctx.map ? (siteFacts('brawlplanet-map').get(ctx.map) as PlanetMap | undefined) : undefined;
  const rawPlanet = new Map<string, number>();
  const planetGames = new Map<string, number>();
  const rawEnemy = new Map<string, number>();
  const rawMapOwn = new Map<string, number>();
  const rawMapRole = new Map<string, number>();
  const rawMapSite = new Map<string, number>();
  const rawSyn = new Map<string, number>();
  const detail = new Map<string, Pick<Scored, 'versus' | 'threats'>>();

  for (const k of available) {
    const versus = opp.map((e) => ({ key: e, value: matchup(model, k, e), games: model.vsGames(k, e), named: namedCounter(k, e) }));
    const known = versus.reduce((s, v) => s + v.value, 0);
    const answers = likely.filter(([e]) => e !== k).map(([e, p]) => ({ key: e, p: p / likelySum, value: matchup(model, k, e) }));
    const expected = answers.reduce((s, a) => s + a.p * a.value, 0);
    const threats = answers
      .filter((a) => a.value < -0.08)
      .sort((a, b) => a.value * Math.sqrt(a.p) - b.value * Math.sqrt(b.p))
      .slice(0, 3)
      .map((a) => ({ key: a.key, value: a.value }));
    // An open slot counts half: the other team will choose its answer, so the worst threats matter too.
    const worst = threats.length ? mean(threats.map((t) => t.value)) : 0;
    rawEnemy.set(k, known + oppLeft * 0.5 * (expected + 0.35 * worst));
    detail.set(k, { versus, threats: oppLeft ? threats : [] });

    rawMapOwn.set(k, model.adv(k, ctx));
    const pr = planet?.rows[k];
    const pg = pr ? Math.round(planet!.matches * pr.ur) : 0;
    if (pr && pg >= PLANET_MIN_GAMES) {
      rawPlanet.set(k, logit(Math.min(0.85, Math.max(0.15, pr.wr))));
      planetGames.set(k, pg);
    }
    rawMapRole.set(k, roles.get(role.get(k) ?? 'unknown')?.edge ?? 0);
    const m = ctx.mode ? upPages.get(k)?.modes?.[ctx.mode] : undefined;
    const site = m && m.games >= 30 ? logit(Math.min(0.9, Math.max(0.1, (m.win * m.games + 25) / (m.games + 50)))) : 0;
    rawMapSite.set(k, site + (ctx.mode && someoneFresh() ? (SOMEONE_MODES[k]?.[ctx.mode] ?? 0) * 0.25 : 0));
    if (team.length) rawSyn.set(k, mean(team.map((a) => model.synergy(k, a))) + (model.compScore([...team, k]) - model.compScore(team)));
  }

  const zEnemy = zscores(rawEnemy);
  const zOwn = zscores(rawMapOwn);
  const zRole = zscores(rawMapRole);
  const zSite = zscores(rawMapSite);
  const zPlanet = zscores(rawPlanet);
  // Map: our ranked win rate on the map 85%, role fit on the map 10%, mode results from brawl-up 5%. The win rate alone
  // named the winner best (54.0% against 53.1% with a 60/20/20 mix), and it already falls back to mode and role on thin data.
  // With Brawl Planet's ranked sample of the same map: ours 45%, theirs 40%, role 10%, modes 5%.
  const withPlanet = rawPlanet.size >= 20;
  const zMap = zscores(
    new Map(
      available.map((k) => [
        k,
        withPlanet
          ? 0.45 * zOwn.get(k)! + 0.4 * (zPlanet.get(k) ?? 0) + 0.1 * zRole.get(k)! + 0.05 * zSite.get(k)!
          : 0.85 * zOwn.get(k)! + 0.1 * zRole.get(k)! + 0.05 * zSite.get(k)!,
      ]),
    ),
  );
  const zSyn = team.length ? zscores(rawSyn) : new Map<string, number>();

  const weights = partWeights(opp.length, team.length);
  const used = (Object.keys(weights) as Part[]).filter((p) => weights[p] > 0);

  return available
    .map((k) => {
      const z = { enemy: zEnemy.get(k) ?? 0, map: zMap.get(k) ?? 0, meta: meta.total.get(k) ?? 0, synergy: zSyn.get(k) ?? 0 };
      const total = used.reduce((s, p) => s + weights[p] * z[p], 0);
      return {
        key: k,
        score: Math.max(0, Math.min(100, 50 + 22 * total)),
        z,
        weights,
        ...detail.get(k)!,
        mapRate: model.wrMap(k, ctx),
        mapGames: model.sample(k, ctx),
        planet: withPlanet && zPlanet.has(k) ? { rate: planet!.rows[k].wr, games: planetGames.get(k)!, z: zPlanet.get(k)! } : null,
      };
    })
    .sort((x, y) => y.score - x.score);
}
