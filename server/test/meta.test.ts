import './tmpdb.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOMEONE_LOADOUT_COUNT, SOMEONE_TIERS, someoneLoadout } from '../../shared/meta/someone.ts';
import { bushiness, describeMap, mapFeature } from '../../shared/meta/mapFeatures.ts';

test('SOMEONE tier list covers 108 brawlers once each', () => {
  const all = Object.values(SOMEONE_TIERS).flat();
  assert.equal(all.length, 108);
  assert.equal(new Set(all).size, 108);
  assert.equal(SOMEONE_LOADOUT_COUNT, 105);
  for (const k of all) if (!['COSMO', 'VINCE', 'WENDY'].includes(k)) assert.ok(someoneLoadout(k), k);
});
test('map features tell bushy and open maps apart', () => {
  assert.ok(bushiness(mapFeature('Double Swoosh')!) > 0.9);
  assert.ok(bushiness(mapFeature('Triple Dribble')!) === 0);
  assert.ok(describeMap(mapFeature('New Horizons')!).some((t) => t.includes('트인')));
});
test('site parsers read the saved page shapes', async () => {
  const { parseBrawlUpPage, parseBrawlUpTiers, parseBrawlStatsTiers, squash } = await import('../../shared/meta/siteParse.ts');
  const t = parseBrawlUpTiers('<a class="x" href="/brawlers/larry_lawrie" title="Larry &amp; Lawrie · Meta Index 41"><a href="/brawlers/mr_p" style="" title="Mr. P · Meta Index 62">');
  assert.deepEqual(t.index, { [squash('LARRY & LAWRIE')]: 41, MRP: 62 });
  const page = parseBrawlUpPage('<div>DAMAGE DEALER</div><section id="build"><h3 data-i18n="brawler.section.star_powers"></h3><div class="bd-build-item"><div class="bd-build-item__name">Come to Papa</div></div><div class="bd-build-item bd-build-item--recommended"><div class="bd-build-item__name">Bug Bandage<span class="bd-recommended-tag">Recommended</span></div></div><h3 data-i18n="brawler.section.gadgets"></h3><div class="bd-build-item bd-build-item--recommended"><div class="bd-build-item__name">Hot Coffee<span class="bd-recommended-tag">R</span></div></div><h3 data-i18n="brawler.section.rec_gears"></h3><div class="bd-gear-chip bd-gear-chip--recommended"><span class="i"></span><span>Shield</span></div><div class="hub-build-cta"></div></section><h2>Win rate by mode</h2><b>Brawl Ball</b><i>68.3%</i><i>2,093 games</i>');
  assert.deepEqual([page.role, page.recStar, page.recGadget, page.recGears, page.modes], ['DAMAGE DEALER', 'Bug Bandage', 'Hot Coffee', ['SHIELD'], { brawlBall: { win: 0.683, games: 2093 } }]);
  const s = parseBrawlStatsTiers('<h2>2026년 11월 브롤러 전체 티어표</h2><b>OP</b><a>보 카운터</a>· <a>보 빌드</a><a>비비 카운터</a><b>1티어</b><a>에드거 빌드</a>', new Map([['보', 'BO'], ['비비', 'BIBI'], ['에드거', 'EDGAR']]));
  assert.deepEqual(s, { BO: 0, BIBI: 0, EDGAR: 1 });
});
