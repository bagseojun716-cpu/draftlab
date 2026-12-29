process.env.BRAWLSTARS_API_TOKEN = 'test';
process.env.BRAWLSTARS_API_URL = 'http://api.test/v1';
process.env.CRAWL_COUNTRIES = 'global';
process.env.CRAWL_PLAYERS_PER_RUN = '4';
process.env.CRAWL_RATE = '1000';
import './tmpdb.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pack } from '../../shared/engine/bundle.ts';
import { calibrate, digest, NOT_CALIBRATED } from '../../shared/engine/service.ts';
import { buildStats, type Played } from '../../shared/engine/stats.ts';

const HOUR = 3600_000;
const real = globalThis.fetch;
const asked: string[] = [];
const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, '');
const BRAWLERS = ['SHELLY', 'COLT', 'BULL', 'BROCK', 'RICO', 'NITA'];
/** A ranked game of the six players, at one ranked level. */
const game = (t: number, tags: string[], level: number) => ({
  battleTime: stamp(t),
  event: { mode: 'gemGrab', map: 'Hard Rock Mine' },
  battle: {
    type: 'soloRanked',
    result: 'victory',
    teams: [0, 3].map((at) => tags.slice(at, at + 3).map((tag, i) => ({ tag, name: 'x', brawler: { id: 16000000 + at + i, name: BRAWLERS[at + i], trophies: level } }))),
  },
});
const now = Date.now();
const LOGS: Record<string, unknown[]> = {
  // The two at the top of the board: one game everybody read last time already, one that was missing then.
  '#TOP1': [game(now - 30 * HOUR, ['#TOP1', '#OLD1', '#OLD2', '#OLD3', '#OLD4', '#OLD5'], 22)],
  '#TOP2': [game(now - 20 * HOUR, ['#TOP2', '#NEW1', '#NEW2', '#NEW3', '#NEW4', '#NEW5'], 12)],
};

before(() => {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = decodeURIComponent(String(input));
    const tag = /players\/(#\w+)\/battlelog/.exec(url)?.[1];
    if (tag) asked.push(tag);
    const items = tag ? (LOGS[tag] ?? []) : url.includes('/rankings/') ? [{ tag: '#TOP1', name: 'x' }, { tag: '#TOP2', name: 'x' }] : [];
    return Response.json({ items });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = real;
});

test('most of a batch are players from games nobody had read yet, the rest the highest ranked ones', async () => {
  const { insertMatch } = await import('../src/db.ts');
  const { runCollector, toMatch } = await import('../src/collector/crawler.ts');
  // The earlier run stored TOP1's game and forgot its players.
  insertMatch(toMatch(LOGS['#TOP1'][0] as never, '#TOP1', false)!);
  const first = await runCollector({ model: false });
  assert.deepEqual([first.players, first.newMatches], [2, 1]);
  assert.deepEqual([...asked].sort(), ['#TOP1', '#TOP2']);
  asked.length = 0;
  await runCollector({ model: false });
  assert.equal(asked.length, 4);
  assert.deepEqual(asked.map((t) => t.slice(0, 4)).sort(), ['#NEW', '#NEW', '#NEW', '#OLD']);
});

test('totals read one match at a time equal the ones counted together, Masters and up apart', () => {
  const key = (i: number) => BRAWLERS[i % 6];
  const roster = BRAWLERS.map((k, i) => ({ key: k, id: i, name: k, ko: k, role: 'damage' as const }));
  const ms: (Played & { avgLevel: number })[] = Array.from({ length: 1000 }, (_, i) => ({ mode: 'heist', map: 'Safe Zone', a: [key(i), key(i + 1), key(i + 2)], b: [key(i + 3), key(i + 4), key(i + 5)], winner: (i % 5 < 3 ? 0 : 1) as 0 | 1, avgLevel: i % 4 ? 15 : 20 }));
  function* stream() {
    yield* ms;
  }
  const d = digest(stream(), ms.length, roster);
  assert.deepEqual(d.stats, buildStats(ms));
  assert.deepEqual(d.top, buildStats(ms.filter((m) => m.avgLevel === 20)));
  assert.equal(d.calibration.holdout, 200);
  assert.deepEqual(d.calibration, calibrate(ms, roster));
});

test('old days kept as totals count the same, and a game from such a day is not taken twice', async () => {
  const { db, eachMatch, insertMatch, matchCounts } = await import('../src/db.ts');
  const { dayTotals, foldDays, foldedMatches, foldedUntil } = await import('../src/totals.ts');
  const DAY = 24 * HOUR;
  const since = now - 21 * DAY;
  db.exec('BEGIN');
  try {
    for (let i = 0; i < 400; i++) {
      const k = (j: number) => BRAWLERS[(i + j) % 6];
      insertMatch({ id: `f${i}`, ts: now - 12 * DAY + i * (DAY / 40), source: 'ranked', mode: 'heist', map: 'Safe Zone', a: [k(0), k(1), k(2)], b: [k(3), k(4), k(5)], winner: (i % 3 ? 0 : 1) as 0 | 1, avgLevel: i % 2 ? 20 : 14 });
    }
    const total = matchCounts().total;
    const want = digest(eachMatch(since, ['ranked'], 0), 0, []);
    assert.equal(foldDays(21, 1_000_000), 0, 'nothing to do while there is room');
    assert.ok(foldDays(21, 200) >= 4);
    assert.ok(matchCounts().total <= 205 && foldedMatches() > 0);
    assert.equal(matchCounts().total + foldedMatches(), total);
    const got = digest(eachMatch(since, ['ranked'], 0), 0, [], dayTotals(since));
    for (const [a, b] of [[got.stats, want.stats], [got.top, want.top]]) {
      assert.equal(a.matches, b.matches);
      assert.deepEqual([...a.global].sort(), [...b.global].sort());
      assert.deepEqual([...a.byMap.get('Safe Zone')!].sort(), [...b.byMap.get('Safe Zone')!].sort());
    }
    assert.deepEqual([...got.stats.vs.get('COLT')!].sort(), [...want.stats.vs.get('COLT')!].sort());
    assert.ok(foldedUntil() <= now - 2 * DAY && foldedUntil() > now - 12 * DAY);
  } finally {
    db.exec('ROLLBACK');
  }
});

test('the PC shows the published totals plus what only it knows, and its own alone once they are too old', async () => {
  const { config } = await import('../src/config.ts');
  const { getRoster, insertMatch } = await import('../src/db.ts');
  const { refreshModel } = await import('../src/engine/service.ts');
  const roster = getRoster();
  const ms: Played[] = Array.from({ length: 50 }, () => ({ mode: 'heist', map: 'Safe Zone', a: ['SHELLY', 'COLT', 'BULL'], b: ['BROCK', 'RICO', 'NITA'], winner: 0 }));
  const made = pack({ stats: buildStats(ms), roster, maps: [{ name: 'Safe Zone', mode: 'heist' }], abilities: () => ({ sp: [], gadget: [], gear: [], hyper: [] }), calibration: { ...NOT_CALIBRATED, alpha: 0.7 }, windowDays: 21, newest: now - 25 * HOUR });
  fs.writeFileSync(path.join(path.dirname(config.dbPath), 'published.json'), JSON.stringify(made));
  const row = { source: 'user' as const, mode: 'heist', map: 'Safe Zone', a: ['SHELLY', 'COLT', 'BULL'] as [string, string, string], b: ['BROCK', 'RICO', 'NITA'] as [string, string, string], winner: 1 as const, avgLevel: null };
  insertMatch({ ...row, id: 'mine', ts: now - 40 * HOUR });
  const got = refreshModel();
  // 50 published, the game played after them, and the player's own result; the one from before them is in the 50 already.
  assert.equal(got.windowMatches, 52);
  assert.equal(got.calibration.alpha, 0.7);
  const clock = Date.now;
  Date.now = () => now + 8 * 24 * HOUR;
  try {
    assert.equal(refreshModel().windowMatches, 3);
  } finally {
    Date.now = clock;
  }
});
