import './tmpdb.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Brawler } from '../../shared/types.ts';
import type { Inventory, OwnedBrawler } from '../../shared/engine/inventory.ts';
import { MetaModel, sigmoid } from '../../shared/engine/model.ts';
import { buildStats } from '../../shared/engine/stats.ts';
import { upgradeAdvice } from '../../shared/engine/upgrade.ts';

const roster: Brawler[] = [...'ABCDEFGHIJKLMNOPQRSTUVWX'].map((k) => ({ key: k, id: null, name: k, ko: k, role: 'damage' }));

/** Two ranked maps; A wins a lot on both, B on map M only, the rest are even. */
function world(n = 30000, seed = 3) {
  let s = seed;
  const rnd = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Array.from({ length: n }, (_, i) => {
    const pool = roster.map((b) => b.key);
    for (let j = pool.length - 1; j > 0; j--) {
      const k = Math.floor(rnd() * (j + 1));
      [pool[j], pool[k]] = [pool[k], pool[j]];
    }
    const map = i % 2 ? 'M' : 'N';
    const power = (k: string) => (k === 'A' ? 0.7 : k === 'B' && map === 'M' ? 0.7 : 0);
    const a = pool.slice(0, 3) as [string, string, string];
    const b = pool.slice(3, 6) as [string, string, string];
    const x = a.reduce((v, k) => v + power(k), 0) - b.reduce((v, k) => v + power(k), 0);
    return { mode: 'gemGrab', map, a, b, winner: (rnd() < sigmoid(x) ? 0 : 1) as 0 | 1 };
  });
}
const own = (power: number): OwnedBrawler => ({ power, sp: [], gadget: [], gear: [], hyper: false, buffies: { gadget: false, sp: false, hyper: false }, trophies: 0 });

test('the next brawler to max is the one strong on the most ranked maps, never one already at 11', () => {
  const model = new MetaModel(buildStats(world()), roster);
  const inv: Inventory = { tag: 'T', name: 'me', t: 0, brawlers: { A: own(11), B: own(7), C: own(7), D: own(9) } };
  const picks = upgradeAdvice(model, roster, inv, ['M', 'N'], []);
  assert.ok(!picks.some((p) => p.brawler === 'A'), 'A is already at power 11');
  assert.equal(picks[0].brawler, 'B');
  assert.deepEqual(picks[0].maps, ['M']);
  assert.ok(picks[0].winRate > 0.55 && picks[0].games > 1000 && picks[0].pickRate > 0.1);
  // Between two even brawlers the one the player likes goes first (it does not jump a clearly stronger one).
  const order = (mains: string[]) => upgradeAdvice(model, roster, inv, ['M', 'N'], mains).map((p) => p.brawler);
  assert.ok(order(['C']).indexOf('C') < order(['C']).indexOf('D'));
  assert.ok(order(['D']).indexOf('D') < order(['D']).indexOf('C'));
  assert.equal(order(['C'])[0], 'B');
  // Everything at power 11: nothing to suggest.
  assert.deepEqual(upgradeAdvice(model, roster, { ...inv, brawlers: { A: own(11) } }, ['M', 'N'], []), []);
});
