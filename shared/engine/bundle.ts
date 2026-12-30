/**
 * The statistics as one JSON file, for the web page and the phone app that run without a server.
 * It holds totals only (games and wins per brawler, map and pair): no matches, no players.
 */
import type { Free } from '../meta/free.ts';
import type { ProStats } from '../meta/pro.ts';
import type { Brawler, Role } from '../types.ts';
import type { Abilities } from './facts.ts';
import type { Calibration } from './service.ts';
import { emptyStats, type GW, type Stats } from './stats.ts';

export interface Bundle {
  v: 1;
  made: number;
  newest: number | null;
  windowDays: number;
  calibration: Calibration;
  roster: [string, number | null, string, string, Role][];
  maps: [string, string][];
  abilities: Record<string, string[][]>;
  /** Brawlers that have buffies; missing in older files. */
  buffies?: string[];
  /** The brawlers ranked lends to everybody this season; missing in older files. */
  free?: Free;
  /** Picks and bans at top-tier tournaments (Liquipedia, CC-BY-SA 3.0); missing until it has been collected. */
  pro?: ProStats;
  /** The same totals for Masters-and-up ranked games only (the six players' average rank TOP_LEVEL or more), without pairs. */
  top?: { level: number; matches: number; global: number[]; modes: Record<string, [number, number[]]>; mapStats: Record<string, [string, number, number[]]> };
  keys: string[];
  matches: number;
  global: number[];
  modes: Record<string, [number, number[]]>;
  mapStats: Record<string, [string, number, number[]]>;
  vs: number[];
  with: number[];
}

const flat = (keys: string[], m: Map<string, GW> | undefined) => keys.flatMap((k) => [m?.get(k)?.g ?? 0, m?.get(k)?.w ?? 0]);
function unflat(keys: string[], xs: number[], at = 0): Map<string, GW> {
  const out = new Map<string, GW>();
  keys.forEach((k, i) => {
    const g = xs[at + 2 * i];
    if (g) out.set(k, { g, w: xs[at + 2 * i + 1] });
  });
  return out;
}

/** Masters and up, by the six players' average ranked level (Masters I is 19, Pro is 22). */
export const TOP_LEVEL = 19;

const tables = (keys: string[], s: Stats) => ({
  matches: s.matches,
  global: flat(keys, s.global),
  modes: Object.fromEntries([...s.byMode].map(([m, t]) => [m, [s.modeMatches.get(m) ?? 0, flat(keys, t)]])) as Bundle['modes'],
  mapStats: Object.fromEntries([...s.byMap].map(([m, t]) => [m, [s.mapMode.get(m) ?? '', s.mapMatches.get(m) ?? 0, flat(keys, t)]])) as Bundle['mapStats'],
});

export interface BundleInput {
  stats: Stats;
  roster: Brawler[];
  maps: { name: string; mode: string }[];
  abilities: (key: string) => Abilities;
  buffies?: string[];
  calibration: Calibration;
  windowDays: number;
  newest: number | null;
  free?: Free | null;
  pro?: ProStats | null;
  /** Masters-and-up games only. */
  top?: Stats | null;
}

export function pack(x: BundleInput): Bundle {
  const keys = [...new Set([...x.roster.map((b) => b.key), ...x.stats.global.keys()])].sort();
  const abilities: Bundle['abilities'] = {};
  for (const b of x.roster) {
    const a = x.abilities(b.key);
    abilities[b.key] = [a.sp, a.gadget, a.gear, a.hyper];
  }
  return {
    v: 1,
    made: Date.now(),
    newest: x.newest,
    windowDays: x.windowDays,
    calibration: x.calibration,
    roster: x.roster.map((b) => [b.key, b.id, b.name, b.ko, b.role]),
    maps: x.maps.map((m) => [m.name, m.mode]),
    abilities,
    buffies: x.buffies ?? [],
    ...(x.free ? { free: x.free } : {}),
    ...(x.pro ? { pro: x.pro } : {}),
    ...(x.top?.matches ? { top: { level: TOP_LEVEL, ...tables(keys, x.top) } } : {}),
    keys,
    matches: x.stats.matches,
    global: flat(keys, x.stats.global),
    modes: Object.fromEntries([...x.stats.byMode].map(([m, t]) => [m, [x.stats.modeMatches.get(m) ?? 0, flat(keys, t)]])),
    mapStats: Object.fromEntries([...x.stats.byMap].map(([m, t]) => [m, [x.stats.mapMode.get(m) ?? '', x.stats.mapMatches.get(m) ?? 0, flat(keys, t)]])),
    vs: keys.flatMap((k) => flat(keys, x.stats.vs.get(k))),
    with: keys.flatMap((k) => flat(keys, x.stats.with.get(k))),
  };
}

export function unpackStats(b: Bundle): Stats {
  const s = emptyStats();
  const { keys } = b;
  s.matches = b.matches;
  s.global = unflat(keys, b.global);
  for (const [m, [n, t]] of Object.entries(b.modes)) {
    s.modeMatches.set(m, n);
    s.byMode.set(m, unflat(keys, t));
  }
  for (const [m, [mode, n, t]] of Object.entries(b.mapStats)) {
    s.mapMode.set(m, mode);
    s.mapMatches.set(m, n);
    s.byMap.set(m, unflat(keys, t));
  }
  keys.forEach((k, i) => {
    const at = i * keys.length * 2;
    s.vs.set(k, unflat(keys, b.vs, at));
    s.with.set(k, unflat(keys, b.with, at));
  });
  return s;
}

/** The Masters-and-up totals as statistics of their own (no pairs), or null in files made before they were kept. */
export function unpackTop(b: Bundle): Stats | null {
  const top = b.top;
  if (!top?.matches) return null;
  const s = emptyStats();
  s.matches = top.matches;
  s.global = unflat(b.keys, top.global);
  for (const [m, [n, t]] of Object.entries(top.modes)) {
    s.modeMatches.set(m, n);
    s.byMode.set(m, unflat(b.keys, t));
  }
  for (const [m, [mode, n, t]] of Object.entries(top.mapStats)) {
    s.mapMode.set(m, mode);
    s.mapMatches.set(m, n);
    s.byMap.set(m, unflat(b.keys, t));
  }
  return s;
}

export const unpackRoster = (b: Bundle): Brawler[] => b.roster.map(([key, id, name, ko, role]) => ({ key, id, name, ko, role }));
export function unpackAbilities(b: Bundle, key: string): Abilities {
  const [sp = [], gadget = [], gear = [], hyper = []] = b.abilities[key] ?? [];
  return { sp, gadget, gear, hyper };
}

/** Adds the counts of b to a. */
export function mergeStats(a: Stats, b: Stats): Stats {
  const add = (to: Map<string, GW>, from: Map<string, GW>) => {
    for (const [k, v] of from) {
      const e = to.get(k);
      if (e) {
        e.g += v.g;
        e.w += v.w;
      } else to.set(k, { ...v });
    }
  };
  const addAll = (to: Map<string, Map<string, GW>>, from: Map<string, Map<string, GW>>) => {
    for (const [k, v] of from) {
      if (!to.has(k)) to.set(k, new Map());
      add(to.get(k)!, v);
    }
  };
  const count = (to: Map<string, number>, from: Map<string, number>) => {
    for (const [k, v] of from) to.set(k, (to.get(k) ?? 0) + v);
  };
  a.matches += b.matches;
  add(a.global, b.global);
  addAll(a.byMode, b.byMode);
  addAll(a.byMap, b.byMap);
  addAll(a.vs, b.vs);
  addAll(a.with, b.with);
  count(a.modeMatches, b.modeMatches);
  count(a.mapMatches, b.mapMatches);
  for (const [k, v] of b.mapMode) a.mapMode.set(k, v);
  return a;
}

/** Cheap check that a downloaded file really is a bundle this version understands. */
export function isBundle(x: unknown): x is Bundle {
  const b = x as Bundle;
  return !!b && b.v === 1 && Array.isArray(b.roster) && b.roster.length > 50 && Array.isArray(b.keys) && b.vs?.length === 2 * b.keys.length ** 2 && b.matches > 0;
}
