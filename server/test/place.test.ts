import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barPlace, panelPlace } from '../../client/src/overlay/place.ts';

// Screens in dp: the test phone, 19.5:9, 21:9, 18:9, 16:9, a tablet.
const SCREENS = [[853, 384], [844, 390], [915, 392], [800, 400], [683, 384], [1280, 800]].map(([w, h]) => ({ w, h }));

test('at rest the bar covers no brawler, no filter button and nothing that is read', () => {
  for (const s of SCREENS) {
    const u = s.h / 900;
    const b = barPlace(s);
    const at = `${s.w}x${s.h} ${JSON.stringify(b)}`;
    assert.ok(b.x >= 1144 * u && b.x + b.w <= s.w && b.y >= 0, `clear of the panel and the map title: ${at}`);
    assert.ok(b.y + b.h <= 118 * u, `above the first row of brawlers: ${at}`);
    const filters = b.x + b.w > s.w - 532 * u && b.y < 62 * u;
    assert.ok(!filters, `clear of the filter and search buttons: ${at}`);
    assert.ok(b.w >= 110 && b.h >= 17, `big enough to read: ${at}`);
  }
});

test('long screens get portraits, short ones the slim strip', () => {
  assert.equal(barPlace({ w: 853, h: 384 }).slim, false);
  assert.equal(barPlace({ w: 683, h: 384 }).slim, true);
});

test('the opened list stays clear of everything that is read', () => {
  for (const s of SCREENS) {
    const p = panelPlace(s);
    assert.ok(p.x >= 1144 * (s.h / 900) || (p.x >= 712 * (s.h / 900) && p.y >= 100 * (s.h / 900)), JSON.stringify([s, p]));
    assert.ok(p.x + p.w <= s.w && p.y + p.h <= s.h);
  }
});
