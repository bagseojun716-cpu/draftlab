import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metaMix, partWeights, WEIGHTS } from '../../shared/engine/scoring.ts';
import { SOMEONE_TIERS_DATE, someoneFresh } from '../../shared/meta/someone.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('the chosen weights hold once the whole enemy team is known', () => {
  const w = partWeights(3, 2);
  for (const p of ['enemy', 'map', 'meta', 'synergy'] as const) near(w[p], WEIGHTS[p]);
});

test('an enemy pick not made yet gives its weight to the map', () => {
  const by = [0, 1, 2, 3].map((n) => partWeights(n, 1));
  for (const w of by) near(w.enemy + w.map + w.meta + w.synergy, 1);
  for (let n = 1; n < 4; n++) {
    assert.ok(by[n].enemy > by[n - 1].enemy);
    assert.ok(by[n].map < by[n - 1].map);
    near(by[n].meta, WEIGHTS.meta);
  }
  assert.ok(by[0].map > 0.6, 'with no enemy known the map decides');
  assert.equal(partWeights(0, 0).synergy, 0);
});

test('an old tier list no longer counts, and the shares still add up', () => {
  const day = 86400_000;
  assert.equal(someoneFresh(Date.parse(SOMEONE_TIERS_DATE) + 5 * day), true);
  assert.equal(someoneFresh(Date.parse(SOMEONE_TIERS_DATE) + 40 * day), false);
  const m = metaMix();
  near(m.someone + m.sites + m.own, 1);
});
