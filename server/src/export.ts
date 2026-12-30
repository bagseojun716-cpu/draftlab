/**
 * Writes the statistics bundle used by the web page and the phone app.
 *   tsx src/export.ts <out.json> [base.json]
 * Only totals leave this machine: no matches, no player tags, nothing from other sites.
 * With a base bundle (the one already published), matches newer than it are added on top.
 */
import fs from 'node:fs';
import path from 'node:path';
import { type Bundle, isBundle, mergeStats, pack, unpackAbilities, unpackRoster, unpackStats, unpackTop } from '../../shared/engine/bundle.ts';
import { digest } from '../../shared/engine/service.ts';
import { newerFree } from '../../shared/meta/free.ts';
import { isProStats, proStats } from '../../shared/meta/pro.ts';
import { readPro } from './collector/proStore.ts';
import { countMatches, db, eachMatch, getAbilities, getBuffies, getFree, getMaps, getRoster, getSettings } from './db.ts';
import { dayTotals } from './totals.ts';

const [out, basePath] = process.argv.slice(2);
if (!out) throw new Error('usage: export <out.json> [base.json]');

const { windowDays, minLevel } = getSettings();
const since = Date.now() - windowDays * 86400_000;
let base: Bundle | null = null;
if (basePath && fs.existsSync(basePath)) {
  const x: unknown = JSON.parse(fs.readFileSync(basePath, 'utf8'));
  // Once the base is older than the window its totals no longer describe the current meta.
  if (isBundle(x) && (x.newest ?? x.made) > since) base = x;
}

const count = countMatches(since, ['ranked'], minLevel);
const old = dayTotals(since);
const collected = count + old.stats.matches;
const baseEnd = base ? (base.newest ?? base.made) + 1 : since;
const newer = base ? countMatches(baseEnd, ['ranked'], minLevel) : count;
// The two overlap, so they are never simply added up: either the base plus what is newer, or the
// collected matches alone once they are the larger set.
const addBase = !!base && base.matches + newer > collected;
const roster = getRoster();
const known = new Map((base ? unpackRoster(base) : []).map((b) => [b.key, b]));
// Korean names and classes are maintained in the base; the API only knows names and ids.
const merged = roster.map((b) => {
  const k = known.get(b.key);
  return k ? { ...b, ko: k.ko, role: b.role === 'unknown' ? k.role : k.role !== 'unknown' ? k.role : b.role } : b;
});
// The matches are read one at a time: a few million of them once filled the memory and stopped the updates for four days.
let { stats, top, calibration } = digest(eachMatch(since, ['ranked'], minLevel), count, merged, old);
if (base && addBase) {
  const added = digest(eachMatch(baseEnd, ['ranked'], minLevel), 0, merged);
  stats = mergeStats(added.stats, unpackStats(base));
  // Masters and up: the base's own counts plus what is newer, or every collected one when the base has none yet.
  const baseTop = unpackTop(base);
  if (baseTop) top = mergeStats(added.top, baseTop);
}
const maps = new Map([...(base?.maps ?? []), ...getMaps().map((m) => [m.name, m.mode] as [string, string])].filter(([name]) => stats.mapMatches.has(name)));
const bundle = pack({
  stats,
  roster: merged,
  maps: [...maps].map(([name, mode]) => ({ name, mode })),
  abilities: (k) => {
    const a = getAbilities(k);
    return a.sp.length || !base ? a : unpackAbilities(base, k);
  },
  buffies: [...new Set([...getBuffies(), ...(base?.buffies ?? [])])].sort(),
  free: newerFree(getFree(), base?.free),
  calibration: calibration.calibrated || !base ? calibration : base.calibration,
  windowDays,
  top,
  newest: (db.prepare("SELECT MAX(ts) AS t FROM matches WHERE source = 'ranked'").get() as { t: number | null }).t ?? base?.newest ?? null,
  // Tournaments: the last six months of what has been collected, else what was published before.
  pro: (() => {
    const kept = readPro().games;
    if (kept.length) return proStats(kept, new Date(Date.now() - 182 * 86400_000).toISOString().slice(0, 10));
    return isProStats(base?.pro) ? base.pro : null;
  })(),
});
if (!isBundle(bundle)) throw new Error('자료가 모자라 내보내지 않았습니다.');
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify(bundle));
console.log(`[export] 경기 ${bundle.matches.toLocaleString()}판 (새 경기 ${(addBase ? newer : collected).toLocaleString()}, 마스터 이상 ${top.matches.toLocaleString()}) · 브롤러 ${bundle.roster.length} · 맵 ${bundle.maps.length} · ${(fs.statSync(out).size / 1024).toFixed(0)}KB`);
