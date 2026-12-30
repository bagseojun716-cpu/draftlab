process.env.BRAWLSTARS_API_TOKEN = 'test';
process.env.BRAWLSTARS_API_URL = 'http://api.test/v1';
process.env.CRAWL_COUNTRIES = 'global';
process.env.CRAWL_PLAYERS_PER_RUN = '4';
process.env.CRAWL_RATE = '1000';
import './tmpdb.ts';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { FREE_SEED } from '../../shared/meta/free.ts';

const DAY = 86400_000;
const real = globalThis.fetch;
const clock = Date.now;
const now = FREE_SEED.from + 30 * DAY;
const NAMES = ['SHELLY', 'COLT', 'BULL', 'BROCK', 'RICO', 'NITA'];
const TAGS = ['#P1', '#P2', '#P3', '#P4', '#P5', '#P6'];
/** #P2 does not own COLT and #P3 has BULL at power 4, yet both used them in ranked. */
const power = (tag: string, i: number) => (tag === '#P2' && i === 1 ? null : tag === '#P3' && i === 2 ? 4 : 11);

before(() => {
  Date.now = () => now;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = decodeURIComponent(String(input));
    if (url.includes('/battlelog')) {
      const at = (j: number) => TAGS.slice(j, j + 3).map((tag, i) => ({ tag, name: 'x', brawler: { id: 16000000 + j + i, name: NAMES[j + i], power: 11, trophies: 15 } }));
      const battleTime = new Date(now - 3600_000).toISOString().replace(/[-:]/g, '');
      return Response.json({ items: url.includes('#P1') ? [{ battleTime, event: { mode: 'gemGrab', map: 'Hard Rock Mine' }, battle: { type: 'soloRanked', result: 'victory', teams: [at(0), at(3)] } }] : [] });
    }
    if (url.includes('/rankings/')) return Response.json({ items: [{ tag: '#P1', name: 'x' }] });
    const tag = /players\/(#\w+)$/.exec(url)?.[1];
    if (tag) return Response.json({ tag, name: 'x', brawlers: NAMES.flatMap((name, i) => (power(tag, i) === null ? [] : [{ id: 16000000 + i, name, power: power(tag, i) }])) });
    return Response.json({ items: [] });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = real;
  Date.now = clock;
});

test('the collector finds the brawlers a new ranked season lends, and keeps no player for it', async () => {
  const { db, getFree } = await import('../src/db.ts');
  const { runCollector } = await import('../src/collector/crawler.ts');
  assert.deepEqual(getFree(), FREE_SEED);
  const run = await runCollector({ model: false });
  assert.equal(run.errors, 0, run.message);
  assert.deepEqual([getFree().keys, getFree().from], [['BULL', 'COLT'], now - 3600_000]);
  const kept = (db.prepare("SELECT value FROM settings WHERE key = 'free'").get() as { value: string }).value;
  assert.ok(!/#?P\d/.test(kept));
});
