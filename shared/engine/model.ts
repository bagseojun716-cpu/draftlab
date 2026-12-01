import type { Brawler, Role } from '../types.ts';
import { MODE_ROLE_FIT, ROLE_COUNTERS } from '../meta/seed.ts';
import type { GW, Stats } from './stats.ts';

export const logit = (p: number) => Math.log(p / (1 - p));
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Smoothing strengths: how many "virtual games" the prior is worth at each level. */
const K_GLOBAL = 60;
const K_MODE = 40;
const K_MAP = 25;
const K_VS = 25;
const K_WITH = 30;
/** Prior scales in logit units (0.1 logit ≈ 2.5%p win rate). */
const MODE_FIT_SCALE = 0.08;
const ROLE_EDGE_SCALE = 0.12;
/** Weights of pair effects inside a team score. */
export const COUNTER_W = 0.5;
export const SYNERGY_W = 0.5;

const ROLE_EDGE = new Map<string, number>();
for (const [a, b, v] of ROLE_COUNTERS) {
  ROLE_EDGE.set(`${a}|${b}`, v);
  ROLE_EDGE.set(`${b}|${a}`, -v);
}

export interface Ctx {
  mode: string | null;
  map: string | null;
}

const smooth = (gw: GW | undefined, prior: number, k: number) => ((gw?.w ?? 0) + k * prior) / ((gw?.g ?? 0) + k);

/**
 * Turns raw match counts into smoothed, prior-aware estimates.
 * Every estimate falls back to a role-based heuristic when data is thin and
 * converges to the observed rate as samples grow.
 */
export class MetaModel {
  private roles = new Map<string, Role>();
  private cache = new Map<string, number>();

  constructor(
    public stats: Stats,
    roster: Brawler[],
    public alpha = 1,
  ) {
    for (const b of roster) this.roles.set(b.key, b.role);
  }

  role(b: string): Role {
    return this.roles.get(b) ?? 'unknown';
  }

  private memo(key: string, f: () => number): number {
    let v = this.cache.get(key);
    if (v === undefined) this.cache.set(key, (v = f()));
    return v;
  }

  wrGlobal(b: string): number {
    return this.memo(`g|${b}`, () => smooth(this.stats.global.get(b), 0.5, K_GLOBAL));
  }

  wrMode(b: string, mode: string | null): number {
    if (!mode) return this.wrGlobal(b);
    return this.memo(`m|${mode}|${b}`, () => {
      const fit = (MODE_ROLE_FIT[mode]?.[this.role(b)] ?? 0) * MODE_FIT_SCALE;
      const prior = sigmoid(logit(this.wrGlobal(b)) + fit);
      return smooth(this.stats.byMode.get(mode)?.get(b), prior, K_MODE);
    });
  }

  wrMap(b: string, ctx: Ctx): number {
    if (!ctx.map) return this.wrMode(b, ctx.mode);
    return this.memo(`p|${ctx.map}|${b}`, () =>
      smooth(this.stats.byMap.get(ctx.map!)?.get(b), this.wrMode(b, ctx.mode), K_MAP),
    );
  }

  /** Strength of a brawler on this map, in logit units (0 = average). */
  adv(b: string, ctx: Ctx): number {
    return logit(this.wrMap(b, ctx));
  }

  sample(b: string, ctx: Ctx): number {
    if (ctx.map) return this.stats.byMap.get(ctx.map)?.get(b)?.g ?? 0;
    if (ctx.mode) return this.stats.byMode.get(ctx.mode)?.get(b)?.g ?? 0;
    return this.stats.global.get(b)?.g ?? 0;
  }

  /** Share of matches (on this map, else mode, else overall) that include the brawler. */
  pickRate(b: string, ctx: Ctx): number {
    if (ctx.map && (this.stats.mapMatches.get(ctx.map) ?? 0) >= 30)
      return (this.stats.byMap.get(ctx.map)?.get(b)?.g ?? 0) / this.stats.mapMatches.get(ctx.map)!;
    if (ctx.mode && (this.stats.modeMatches.get(ctx.mode) ?? 0) >= 30)
      return (this.stats.byMode.get(ctx.mode)?.get(b)?.g ?? 0) / this.stats.modeMatches.get(ctx.mode)!;
    if (this.stats.matches >= 30) return (this.stats.global.get(b)?.g ?? 0) / this.stats.matches;
    return 0;
  }

  /** Matchup-specific edge of a over b (logit units), beyond their general strength. */
  counterRaw(a: string, b: string): number {
    return this.memo(`v|${a}|${b}`, () => {
      const base = logit(this.wrGlobal(a)) - logit(this.wrGlobal(b));
      const prior = sigmoid(base + (ROLE_EDGE.get(`${this.role(a)}|${this.role(b)}`) ?? 0) * ROLE_EDGE_SCALE);
      return logit(smooth(this.stats.vs.get(a)?.get(b), prior, K_VS)) - base;
    });
  }

  /** Symmetrised matchup edge of a over b. */
  counter(a: string, b: string): number {
    return (this.counterRaw(a, b) - this.counterRaw(b, a)) / 2;
  }

  vsGames(a: string, b: string): number {
    return this.stats.vs.get(a)?.get(b)?.g ?? 0;
  }

  /** Observed win rate of a against b (smoothed). */
  vsRate(a: string, b: string): number {
    return sigmoid(logit(this.wrGlobal(a)) - logit(this.wrGlobal(b)) + this.counter(a, b));
  }

  /** Extra value of a and b being teammates (logit units). */
  synergy(a: string, b: string): number {
    const [x, y] = a < b ? [a, b] : [b, a];
    return this.memo(`w|${x}|${y}`, () => {
      const base = logit(this.wrGlobal(x)) + logit(this.wrGlobal(y));
      return logit(smooth(this.stats.with.get(x)?.get(y), sigmoid(base), K_WITH)) - base;
    });
  }

  withGames(a: string, b: string): number {
    return this.stats.with.get(a)?.get(b)?.g ?? 0;
  }

  /** Composition heuristics for a (partial) team, logit units. */
  compScore(team: string[]): number {
    const counts = new Map<Role, number>();
    for (const b of team) counts.set(this.role(b), (counts.get(this.role(b)) ?? 0) + 1);
    let s = 0;
    for (const r of ['tank', 'assassin', 'thrower', 'marksman', 'support'] as Role[]) {
      const n = counts.get(r) ?? 0;
      if (n > 1) s -= 0.08 * (n - 1);
    }
    if (team.length === 3) {
      const ranged = ['damage', 'controller', 'marksman', 'thrower'].reduce((a, r) => a + (counts.get(r as Role) ?? 0), 0);
      if (ranged === 0) s -= 0.1;
    }
    return s;
  }

  /** Our side's advantage (pre-calibration logit) split into parts. */
  teamParts(ally: string[], enemy: string[], ctx: Ctx) {
    const sumAdv = (t: string[]) => t.reduce((s, b) => s + this.adv(b, ctx), 0);
    const pairs = (t: string[]) => {
      let s = 0;
      for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) s += this.synergy(t[i], t[j]);
      return s * SYNERGY_W;
    };
    let counters = 0;
    for (const a of ally) for (const e of enemy) counters += this.counter(a, e);
    const parts = {
      map: sumAdv(ally) - sumAdv(enemy),
      counters: counters * COUNTER_W,
      synergy: pairs(ally) - pairs(enemy),
      comp: this.compScore(ally) - this.compScore(enemy),
    };
    return { parts, raw: parts.map + parts.counters + parts.synergy + parts.comp };
  }

  winProb(ally: string[], enemy: string[], ctx: Ctx): number {
    return sigmoid(this.alpha * this.teamParts(ally, enemy, ctx).raw);
  }
}
