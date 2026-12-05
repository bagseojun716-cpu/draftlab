import './tmpdb.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isBundle, mergeStats, pack, unpackAbilities, unpackRoster, unpackStats } from '../../shared/engine/bundle.ts';
import { NOT_CALIBRATED } from '../../shared/engine/service.ts';
import { buildStats, type Played } from '../../shared/engine/stats.ts';
import type { Brawler } from '../../shared/types.ts';

const roster: Brawler[] = Array.from({ length: 60 }, (_, i) => ({ key: `B${String(i).padStart(2, '0')}`, id: 16000000 + i, name: `B${i}`, ko: `브${i}`, role: 'damage' }));
const play = (n: number): Played[] =>
  Array.from({ length: n }, (_, i) => {
    const p = (k: number) => roster[(i * 7 + k * 11) % 60].key;
    return { mode: i % 2 ? 'heist' : 'bounty', map: i % 2 ? 'Safe Zone' : 'Shooting Star', a: [p(0), p(1), p(2)], b: [p(3), p(4), p(5)], winner: (i % 3 ? 0 : 1) as 0 | 1 };
  });
const make = (ms: Played[]) =>
  pack({ stats: buildStats(ms), roster, maps: [{ name: 'Safe Zone', mode: 'heist' }], abilities: (k) => ({ sp: [`${k} sp`], gadget: [], gear: ['SHIELD'], hyper: [] }), calibration: NOT_CALIBRATED, windowDays: 21, newest: 5 });

test('the bundle gives back exactly the statistics that went in', () => {
  const ms = play(300);
  const want = buildStats(ms);
  const b = JSON.parse(JSON.stringify(make(ms)));
  assert.ok(isBundle(b));
  const got = unpackStats(b);
  assert.equal(got.matches, 300);
  assert.deepEqual(got.global, want.global);
  assert.deepEqual(got.byMap.get('Safe Zone'), want.byMap.get('Safe Zone'));
  assert.deepEqual(got.mapMode.get('Shooting Star'), 'bounty');
  for (const { key } of roster) assert.deepEqual([got.vs.get(key), got.with.get(key)], [want.vs.get(key) ?? new Map(), want.with.get(key) ?? new Map()]);
  assert.deepEqual(unpackRoster(b), roster);
  assert.deepEqual(unpackAbilities(b, 'B03'), { sp: ['B03 sp'], gadget: [], gear: ['SHIELD'], hyper: [] });
});

test('adding new matches to a published bundle equals counting them all at once', () => {
  const ms = play(300);
  const merged = mergeStats(buildStats(ms.slice(200)), unpackStats(make(ms.slice(0, 200))));
  const want = buildStats(ms);
  assert.equal(merged.matches, want.matches);
  assert.deepEqual([...merged.global].sort(), [...want.global].sort());
  assert.deepEqual([...merged.vs.get('B07')!].sort(), [...want.vs.get('B07')!].sort());
  assert.equal(merged.mapMatches.get('Safe Zone'), want.mapMatches.get('Safe Zone'));
});

test('a bundle holds no players and refuses broken files', () => {
  assert.ok(!/#[0-9A-Z]{5,}|"tag"/.test(JSON.stringify(make(play(50)))));
  for (const x of [null, {}, { v: 2 }, { ...make(play(50)), vs: [1] }]) assert.ok(!isBundle(x));
});

test('Masters-and-up totals travel in the bundle and come back on their own', async () => {
  const { unpackTop } = await import('../../shared/engine/bundle.ts');
  const ms = play(300);
  const top = ms.filter((_, i) => i % 3 === 0);
  const input = { stats: buildStats(ms), roster, maps: [{ name: 'Safe Zone', mode: 'heist' }], abilities: () => ({ sp: [], gadget: [], gear: [], hyper: [] }), calibration: NOT_CALIBRATED, windowDays: 21, newest: 5 };
  const b = JSON.parse(JSON.stringify(pack({ ...input, top: buildStats(top) })));
  assert.ok(isBundle(b));
  const got = unpackTop(b)!;
  const want = buildStats(top);
  assert.equal(got.matches, 100);
  assert.deepEqual(got.global, want.global);
  assert.deepEqual(got.byMap.get('Shooting Star'), want.byMap.get('Shooting Star'));
  assert.equal(got.mapMode.get('Safe Zone'), 'heist');
  // Pairs are left out to keep the file small.
  assert.equal(got.vs.size, 0);
  // Files made before Masters+ totals were kept, or with none of those games, have none.
  assert.equal(unpackTop(JSON.parse(JSON.stringify(pack(input)))), null);
  assert.equal(unpackTop(JSON.parse(JSON.stringify(pack({ ...input, top: buildStats([]) })))), null);
});
