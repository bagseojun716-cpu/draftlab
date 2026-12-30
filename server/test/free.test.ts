import './tmpdb.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeDraft } from '../../shared/engine/draft.ts';
import { provideFacts } from '../../shared/engine/facts.ts';
import { type Inventory, lend, readiness } from '../../shared/engine/inventory.ts';
import { loadout } from '../../shared/engine/loadout.ts';
import { MetaModel } from '../../shared/engine/model.ts';
import { buildStats, type Played } from '../../shared/engine/stats.ts';
import { upgradeAdvice } from '../../shared/engine/upgrade.ts';
import { FREE_SEED, type Free, freeAt, newerFree, updateFree } from '../../shared/meta/free.ts';
import type { Brawler } from '../../shared/types.ts';

const DAY = 86400_000;
const AB = { sp: ['SP ONE'], gadget: ['G ONE'], gear: ['SHIELD', 'DAMAGE'], hyper: ['HYPER'] };
const facts = (free: string[]) => provideFacts({ site: () => new Map(), abilities: () => AB, buffies: () => false, free: () => free });
const KEYS = ['SHELLY', 'COLT', 'BULL', 'BROCK', 'RICO', 'NITA', 'PAM', 'JANET'];
const roster: Brawler[] = KEYS.map((key, i) => ({ key, id: i, name: key, ko: key, role: 'damage' }));
const games: Played[] = Array.from({ length: 400 }, (_, i) => {
  const k = (n: number) => KEYS[(i + n) % 8];
  return { mode: 'heist', map: 'Safe Zone', a: [k(0), k(1), k(2)], b: [k(3), k(4), k(5)], winner: (i % 3 ? 0 : 1) as 0 | 1 };
});
const model = new MetaModel(buildStats(games), roster);
const own = (power: number) => ({ power, sp: ['SP ONE'], gadget: ['G ONE'], gear: ['SHIELD', 'DAMAGE'], hyper: true, buffies: { gadget: false, sp: false, hyper: false }, trophies: 100 });
const inv: Inventory = { tag: '2PP', name: 'me', t: 0, brawlers: { SHELLY: own(11), JANET: own(3) } };
const analyze = () => analyzeDraft(model, roster, { map: 'Safe Zone', mode: 'heist', bans: [], ally: [], enemy: [], firstPick: 'ally' } as never, { map: 'Safe Zone', mode: 'heist' }, [], {} as never, inv);

test('a lent brawler is picked and equipped like an own one at power 11, and what to raise next is not changed by it', () => {
  facts([]);
  assert.deepEqual(analyze().pickRecs.map((r) => r.brawler).sort(), ['JANET', 'SHELLY']);
  const cost = analyze().pickRecs.find((r) => r.brawler === 'JANET')!;
  assert.ok(cost.ready!.delta < 0);
  facts(['PAM', 'JANET', 'SHELLY']);
  const picks = analyze().pickRecs;
  assert.deepEqual(picks.map((r) => r.brawler).sort(), ['JANET', 'PAM', 'SHELLY']);
  for (const k of ['PAM', 'JANET']) {
    const r = picks.find((x) => x.brawler === k)!;
    assert.deepEqual([r.ready!.lent, r.ready!.delta, r.ready!.missing, r.reasons[0].text], [true, 0, [], '이번 시즌 무료 만렙']);
  }
  assert.equal(picks.find((x) => x.brawler === 'SHELLY')!.ready!.lent, undefined, 'an own power 11 stays the own one');
  const kit = loadout(roster, 'PAM', null, null, [], [], inv);
  assert.ok(kit.sp[0].owned && kit.gadget[0].owned && kit.gears[0].owned);
  assert.ok(kit.notes.some((n) => n.includes('무료')));
  assert.equal(inv.brawlers.PAM, undefined, 'the collection itself is left alone');
  assert.equal(readiness(inv, 'PAM').owned, false);
  assert.deepEqual(upgradeAdvice(model, roster, inv, ['Safe Zone'], []).map((u) => u.brawler), ['JANET']);
  assert.equal(lend(inv).brawlers.JANET.trophies, 100);
  const bare = { ...inv, brawlers: { SHELLY: { ...own(11), sp: [] } } };
  assert.equal(lend(bare).brawlers.SHELLY.lent, true, 'power 11 without its parts: the lent one is better');
});

test('a new season is noticed from two players, filled in over several runs, and an old list runs out', () => {
  const start = FREE_SEED.from + 28 * DAY;
  const s = (key: string, who: string, ts = start + 1000) => ({ key, who, ts });
  assert.deepEqual(updateFree(FREE_SEED, [s('PAM', 'a', start - DAY)]).keys, FREE_SEED.keys);
  assert.deepEqual(updateFree(FREE_SEED, [s('BULL', 'a')]).keys, FREE_SEED.keys, 'one odd answer changes nothing');
  assert.deepEqual(updateFree(FREE_SEED, [s('BULL', 'a', FREE_SEED.from - 1), s('COLT', 'b', FREE_SEED.from - 1)]).keys, FREE_SEED.keys, 'games of the season before do not count');
  let f = updateFree(FREE_SEED, [s('PAM', 'z', start - 2000), s('BULL', 'a'), s('COLT', 'b', start + 5000)]);
  assert.deepEqual([f.keys, f.from], [['BULL', 'COLT'], start + 1000]);
  f = updateFree(f, [s('PAM', 'y', start - 1000), s('RICO', 'c', start + 9000), s('NITA', 'd', start + 9000), s('BULL', 'e', start + 9500)]);
  assert.deepEqual([f.keys, f.seen], [['BULL', 'COLT', 'NITA', 'RICO'], start + 9500]);
  // The season after that one, reached with a list that never got complete.
  assert.deepEqual(updateFree(f, [s('BO', 'a', start + 29 * DAY), s('MAX', 'b', start + 29 * DAY)]).keys, ['BO', 'MAX']);
  assert.deepEqual(freeAt(FREE_SEED, start - 1), FREE_SEED.keys);
  assert.deepEqual(freeAt(FREE_SEED, start), []);
  assert.deepEqual(freeAt({ ...FREE_SEED, seen: start }, start + DAY), FREE_SEED.keys, 'still in use: a longer season');
});

test('of two lists the later season counts, and halves of one season are joined', () => {
  const a: Free = { keys: ['BULL', 'COLT'], from: FREE_SEED.from + 28 * DAY, seen: FREE_SEED.from + 29 * DAY };
  assert.deepEqual(newerFree(FREE_SEED, a), a);
  assert.deepEqual(newerFree(a, undefined, { keys: [] }, FREE_SEED), a);
  assert.deepEqual(newerFree(a, { keys: ['RICO', 'COLT'], from: a.from - 1000, seen: a.seen + 5 }), { keys: ['BULL', 'COLT', 'RICO'], from: a.from - 1000, seen: a.seen + 5 });
});
