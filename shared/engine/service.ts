/** Everything the app asks of the statistics, independent of where they are stored. */
import type { Brawler, BrawlerDetail, DataSummary, MatchupRow, TierRow } from '../types.ts';
import { type Ctx, logit, MetaModel, sigmoid } from './model.ts';
import { buildStats, type Played } from './stats.ts';

export interface Calibration {
  alpha: number;
  calibrated: boolean;
  holdout: number;
  accuracy: number | null;
  logLoss: number | null;
}
export const NOT_CALIBRATED: Calibration = { alpha: 1, calibrated: false, holdout: 0, accuracy: null, logLoss: null };

/**
 * Fits one scale factor on the newest 20% of matches using stats built from
 * the older 80%, so win probabilities are honest rather than over-confident.
 */
export function calibrate(matches: Played[], roster: Brawler[]): Calibration {
  if (matches.length < 400) return NOT_CALIBRATED;
  const cut = Math.floor(matches.length * 0.8);
  const model = new MetaModel(buildStats(matches.slice(0, cut)), roster, 1);
  const test = matches.slice(cut);
  const xs = test.map((m) => model.teamParts([...m.a], [...m.b], { mode: m.mode, map: m.map }).raw);
  const ys = test.map((m) => (m.winner === 0 ? 1 : 0));
  let alpha = 1;
  for (let it = 0; it < 30; it++) {
    let g = 0;
    let h = 0;
    for (let i = 0; i < xs.length; i++) {
      const p = sigmoid(alpha * xs[i]);
      g += (p - ys[i]) * xs[i];
      h += p * (1 - p) * xs[i] * xs[i];
    }
    if (h < 1e-9) break;
    alpha = Math.min(3, Math.max(0.05, alpha - g / h));
  }
  let correct = 0;
  let ll = 0;
  for (let i = 0; i < xs.length; i++) {
    const p = Math.min(1 - 1e-6, Math.max(1e-6, sigmoid(alpha * xs[i])));
    correct += xs[i] === 0 ? 0.5 : (p > 0.5) === (ys[i] === 1) ? 1 : 0;
    ll -= ys[i] ? Math.log(p) : Math.log(1 - p);
  }
  return { alpha, calibrated: true, holdout: test.length, accuracy: correct / test.length, logLoss: ll / test.length };
}

export function summarise(model: MetaModel, ctx: Ctx, windowMatches: number, windowDays: number, calibrated: boolean): DataSummary {
  const mapMatches = ctx.map ? (model.stats.mapMatches.get(ctx.map) ?? 0) : ctx.mode ? (model.stats.modeMatches.get(ctx.mode) ?? 0) : windowMatches;
  return {
    matches: windowMatches,
    mapMatches,
    windowDays,
    confidence: mapMatches >= 1500 ? 'high' : mapMatches >= 300 ? 'medium' : mapMatches >= 60 ? 'low' : 'heuristic',
    calibrated,
  };
}

export function tierList(model: MetaModel, roster: Brawler[], ctx: Ctx): TierRow[] {
  const rows = roster.map((b) => {
    const adv = model.adv(b.key, ctx);
    return {
      brawler: b.key,
      winRate: model.wrMap(b.key, ctx),
      pickRate: model.pickRate(b.key, ctx),
      sample: model.sample(b.key, ctx),
      // Rank by strength, with a small nudge for proven popularity.
      adv: adv + Math.min(0.05, model.pickRate(b.key, ctx) * 0.2),
      tier: 'C' as TierRow['tier'],
    };
  });
  rows.sort((a, b) => b.adv - a.adv);
  const n = rows.length;
  rows.forEach((r, i) => {
    const q = i / n;
    r.tier = q < 0.08 ? 'S' : q < 0.25 ? 'A' : q < 0.55 ? 'B' : q < 0.82 ? 'C' : 'D';
  });
  return rows;
}

export function brawlerDetail(model: MetaModel, roster: Brawler[], key: string, ctx: Ctx): BrawlerDetail {
  const others = roster.map((b) => b.key).filter((k) => k !== key);
  const row = (o: string, delta: number, rate: number, sample: number): MatchupRow => ({ brawler: o, delta, winRate: rate, sample });
  const vs = others.map((o) => row(o, model.counter(key, o), model.vsRate(key, o), model.vsGames(key, o)));
  const syn = others.map((o) => {
    const d = model.synergy(key, o);
    return row(o, d, sigmoid(logit(model.wrGlobal(key)) + logit(model.wrGlobal(o)) + d), model.withGames(key, o));
  });
  const bestMaps = [...model.stats.byMap.entries()]
    .map(([map, m]) => ({ map, mode: model.stats.mapMode.get(map) ?? '', sample: m.get(key)?.g ?? 0 }))
    .filter((m) => m.sample >= 20)
    .map((m) => ({ ...m, winRate: model.wrMap(key, { map: m.map, mode: m.mode }) }))
    .sort((a, b) => b.winRate - a.winRate)
    .slice(0, 6);
  return {
    brawler: key,
    winRate: model.wrMap(key, ctx),
    sample: model.sample(key, ctx),
    bestMaps,
    counters: [...vs].sort((a, b) => a.delta - b.delta).slice(0, 8),
    goodAgainst: [...vs].sort((a, b) => b.delta - a.delta).slice(0, 8),
    synergies: [...syn].sort((a, b) => b.delta - a.delta).slice(0, 8),
  };
}
