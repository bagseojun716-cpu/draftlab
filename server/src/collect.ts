/**
 * One collection run for a machine without a permanent disk (GitHub Actions).
 *   tsx src/collect.ts [minutes]
 * Starts from the leaderboards each time and forgets every player afterwards, so the stored
 * database holds matches only.
 */
import { runCollector } from './collector/crawler.ts';
import { db, getSettings, matchCounts } from './db.ts';
import { foldDays, foldedMatches } from './totals.ts';

// Within the job's hour, whatever was asked for.
const minutes = Math.min(50, Math.max(1, Number(process.argv[2]) || 20));
const stopAt = Date.now() + minutes * 60_000;
/** With more single matches than this the oldest days are kept as totals only; about 500 MB in GitHub's cache. */
const MAX_ROWS = 6_000_000;
let added = 0;
let players = 0;
let failed = '';
do {
  const r = await runCollector({ model: false });
  added += r.newMatches;
  players += r.players;
  console.log(`[collect] ${r.message}`);
  if (r.errors && !r.players) {
    failed = r.message;
    break;
  }
} while (Date.now() < stopAt);
db.exec('DELETE FROM players; DELETE FROM crawl_log;');
const folded = foldDays(getSettings().windowDays, MAX_ROWS);
if (folded) console.log(`[collect] 오래된 ${folded}일을 합계로 바꿈`);
db.exec('VACUUM');
db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
console.log(`[collect] 플레이어 ${players.toLocaleString()}명, 1명당 새 경기 ${(added / Math.max(1, players)).toFixed(1)}판`);
console.log(`[collect] 새 경기 ${added.toLocaleString()} · 전체 ${(matchCounts().total + foldedMatches()).toLocaleString()}`);
if (failed && !added) {
  console.error(`[collect] 실패: ${failed}`);
  process.exit(1);
}
