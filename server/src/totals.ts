/**
 * Old days as totals. The statistics only ever add matches up, so once a day is a few days old its matches are replaced by
 * their sums: the collection can grow by millions a day while the database stays small enough for GitHub's cache.
 * A single match is still needed for a while to notice that two players' logs hold the same game; for that reason a game
 * from a day that has been summed up is no longer taken in (see foldedUntil).
 */
import { mergeStats, pack, unpackStats, unpackTop } from '../../shared/engine/bundle.ts';
import { digest, NOT_CALIBRATED } from '../../shared/engine/service.ts';
import { emptyStats, type Stats } from '../../shared/engine/stats.ts';
import { db, eachMatch, tx } from './db.ts';

const DAY = 86400_000;
/** The newest days always stay single matches. */
const MIN_DAYS = 3;
/** Sums are kept this long, whatever the window is. */
const KEEP_DAYS = 45;

db.exec('CREATE TABLE IF NOT EXISTS day_totals (day INTEGER PRIMARY KEY, matches INTEGER NOT NULL, data TEXT NOT NULL)');

/** Games before this moment are summed up already. */
export function foldedUntil(): number {
  const { d } = db.prepare('SELECT MAX(day) AS d FROM day_totals').get() as { d: number | null };
  return d === null ? 0 : (d + 1) * DAY;
}

/** Sums up the oldest days: all that left the window, and more of them while over `maxRows` single matches are stored. */
export function foldDays(windowDays: number, maxRows: number, now = Date.now()): number {
  const today = Math.floor(now / DAY);
  db.prepare("DELETE FROM matches WHERE source = 'ranked' AND ts < ?").run((today - KEEP_DAYS) * DAY);
  let folded = 0;
  for (;;) {
    const { oldest, n } = db.prepare("SELECT MIN(ts) AS oldest, COUNT(*) AS n FROM matches WHERE source = 'ranked'").get() as { oldest: number | null; n: number };
    if (oldest === null) break;
    const day = Math.floor(oldest / DAY);
    if (day > today - MIN_DAYS || (n <= maxRows && day >= today - windowDays)) break;
    const { stats, top } = digest(eachMatch(day * DAY, ['ranked'], 0, (day + 1) * DAY), 0, []);
    const data = pack({ stats, top, roster: [], maps: [], abilities: () => ({ sp: [], gadget: [], gear: [], hyper: [] }), calibration: NOT_CALIBRATED, windowDays: 1, newest: null });
    tx(() => {
      db.prepare('INSERT INTO day_totals (day, matches, data) VALUES (?, ?, ?)').run(day, stats.matches, JSON.stringify(data));
      db.prepare("DELETE FROM matches WHERE source = 'ranked' AND ts < ?").run((day + 1) * DAY);
    });
    folded++;
  }
  db.prepare('DELETE FROM day_totals WHERE day < ?').run(today - KEEP_DAYS);
  return folded;
}

/** The sums of every folded day the window still touches. */
export function dayTotals(sinceTs: number): { stats: Stats; top: Stats } {
  const stats = emptyStats();
  const top = emptyStats();
  for (const { data } of db.prepare('SELECT data FROM day_totals WHERE day >= ? ORDER BY day').iterate(Math.floor(sinceTs / DAY)) as Iterable<any>) {
    const b = JSON.parse(data);
    mergeStats(stats, unpackStats(b));
    const t = unpackTop(b);
    if (t) mergeStats(top, t);
  }
  return { stats, top };
}

export const foldedMatches = (): number => (db.prepare('SELECT COALESCE(SUM(matches), 0) AS n FROM day_totals').get() as { n: number }).n;
