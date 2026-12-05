import { TOP_LEVEL } from '../../../shared/engine/bundle.ts';
import { type Ctx, MetaModel } from '../../../shared/engine/model.ts';
import { brawlerDetail as detailOf, type Calibration, calibrate, summarise, tierList as tiersOf } from '../../../shared/engine/service.ts';
import { buildStats } from '../../../shared/engine/stats.ts';
import type { BrawlerDetail, DataSummary, MapInfo, TierRow } from '../../../shared/types.ts';
import { config } from '../config.ts';
import { getMaps, getRoster, getSettings, loadMatches, modeOfMap } from '../db.ts';

let current: { model: MetaModel; top: MetaModel; topMatches: number; windowMatches: number; calibration: Calibration } | null = null;

function sources(): string[] {
  const s = getSettings();
  return ['ranked', 'user', ...(s.includeTrophy ? ['trophy'] : [])];
}

/** Matches inside the analysis window, oldest first. */
export function windowMatches() {
  const s = getSettings();
  return loadMatches(Date.now() - s.windowDays * 86400_000, sources(), s.minLevel);
}

export function refreshModel() {
  const matches = windowMatches();
  const calibration = calibrate(matches, getRoster());
  // Masters and up: ranked games whose six players average rank TOP_LEVEL or more.
  const top = matches.filter((m) => m.source === 'ranked' && (m.avgLevel ?? 0) >= TOP_LEVEL);
  current = {
    model: new MetaModel(buildStats(matches), getRoster(), calibration.alpha),
    top: new MetaModel(buildStats(top), getRoster(), calibration.alpha),
    topMatches: top.length,
    windowMatches: matches.length,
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
export const visionModelName = () => config.visionModel;
