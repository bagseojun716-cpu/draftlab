import { mergeStats, unpackStats, unpackTop } from '../../../shared/engine/bundle.ts';
import { type Ctx, MetaModel } from '../../../shared/engine/model.ts';
import { brawlerDetail as detailOf, type Calibration, digest, summarise, tierList as tiersOf } from '../../../shared/engine/service.ts';
import { emptyStats } from '../../../shared/engine/stats.ts';
import type { BrawlerDetail, DataSummary, MapInfo, TierRow } from '../../../shared/types.ts';
import { countMatches, eachMatch, getMaps, getRoster, getSettings, modeOfMap } from '../db.ts';
import { published } from '../meta/published.ts';

let current: { model: MetaModel; top: MetaModel; topMatches: number; windowMatches: number; calibration: Calibration } | null = null;

function sources(): string[] {
  const s = getSettings();
  return ['ranked', 'user', ...(s.includeTrophy ? ['trophy'] : [])];
}

export function refreshModel() {
  const { windowDays, minLevel } = getSettings();
  const since = Date.now() - windowDays * 86400_000;
  const roster = getRoster();
  const count = countMatches(since, sources(), minLevel);
  // This PC collects only while it is on. The published totals are far larger, so they are the ground, and what this PC
  // knows on top of them (games newer than they are, and the player's own results) is added. They cover every rank over
  // their own window, so they only stand in for the same settings.
  const pub = published();
  let { stats, top, calibration } = digest(eachMatch(since, sources(), minLevel), count, roster);
  if (pub && pub.matches > count && minLevel === 0 && pub.windowDays >= windowDays) {
    const rest = sources().filter((s) => s !== 'ranked');
    const newer = digest(eachMatch((pub.newest ?? pub.made) + 1, ['ranked'], 0), 0, roster);
    stats = mergeStats(mergeStats(unpackStats(pub), newer.stats), digest(eachMatch(since, rest, 0), 0, roster).stats);
    top = mergeStats(unpackTop(pub) ?? emptyStats(), newer.top);
    calibration = pub.calibration;
  }
  current = {
    model: new MetaModel(stats, roster, calibration.alpha),
    top: new MetaModel(top, roster, calibration.alpha),
    topMatches: top.matches,
    windowMatches: stats.matches,
    calibration,
  };
  return current;
}

export function getModel() {
  return current ?? refreshModel();
}

export function resolveCtx(mode: string | null, map: string | null): Ctx {
  return { mode: mode ?? modeOfMap(map) ?? getModel().model.stats.mapMode.get(map ?? '') ?? null, map: map || null };
}

export function summary(ctx: Ctx, top = false): DataSummary {
  const m = getModel();
  return summarise(top ? m.top : m.model, ctx, top ? m.topMatches : m.windowMatches, getSettings().windowDays, m.calibration.calibrated);
}

export function mapList(): MapInfo[] {
  const { model } = getModel();
  return getMaps()
    .map((m) => ({ ...m, games: model.stats.mapMatches.get(m.name) ?? 0 }))
    .sort((a, b) => a.mode.localeCompare(b.mode) || b.games - a.games || a.name.localeCompare(b.name));
}

export const tierList = (ctx: Ctx, top = false): TierRow[] => tiersOf(top ? getModel().top : getModel().model, getRoster(), ctx);
export const brawlerDetail = (key: string, ctx: Ctx): BrawlerDetail => detailOf(getModel().model, getRoster(), key, ctx);

export const modelInfo = () => getModel().calibration;
