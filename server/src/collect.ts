/**
 * One collection run for a machine without a permanent disk (GitHub Actions).
 *   tsx src/collect.ts [minutes]
 * Starts from the leaderboards each time and forgets every player afterwards, so the stored
 * database holds matches only.
 */
import { runCollector } from './collector/crawler.ts';
import { db, matchCounts } from './db.ts';

// Within the job's hour, whatever was asked for.
const minutes = Math.min(50, Math.max(1, Number(process.argv[2]) || 20));
const stopAt = Date.now() + minutes * 60_000;
let added = 0;
let failed = '';
do {
  const r = await runCollector();
  added += r.newMatches;
  console.log(`[collect] ${r.message}`);
  if (r.errors && !r.players) {
    failed = r.message;
    break;
  }
} while (Date.now() < stopAt);
db.exec('DELETE FROM players; DELETE FROM crawl_log;');
db.prepare('DELETE FROM matches WHERE ts < ?').run(Date.now() - 45 * 86400_000);
db.exec('VACUUM');
db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
console.log(`[collect] 새 경기 ${added.toLocaleString()} · 전체 ${matchCounts().total.toLocaleString()}`);
if (failed && !added) {
  console.error(`[collect] 실패: ${failed}`);
  process.exit(1);
}
