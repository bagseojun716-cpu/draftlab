import './tmpdb.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Brawler } from '../../shared/types.ts';
import { provideFacts } from '../../shared/engine/facts.ts';
import { MetaModel } from '../../shared/engine/model.ts';
import { metaParts, scorePicks } from '../../shared/engine/scoring.ts';
import { buildStats } from '../../shared/engine/stats.ts';
import { parsePlanetMap, type PlanetMap, planetSlug } from '../../shared/meta/siteParse.ts';

/** A page shaped like a brawlplanet.com map page: the ranked table as escaped data in a script, the count as text. */
function page(shown: number, data: number, names: string[]) {
  const rows = names.map((n, i) => `{\\"brawler\\":\\"${n}\\",\\"wr\\":${(59 - i * 0.2).toFixed(1)},\\"ur\\":${i === 0 ? 4.4 : 10},\\"sr\\":12.5}`).join(',');
  return (
    `<html><body><p>Win rates from ${shown.toLocaleString('en-US')} Ranked matches on this map, across all leagues.</p>` +
    `<script>self.__next_f.push([1,"{\\"defaultView\\":{\\"individual\\":[${rows}],\\"teams\\":[],\\"match_count\\":${data},\\"active\\":true,\\"latest_match_time\\":1796257538}}"])</script></body></html>`
  );
}
const NAMES = ['MR. P', 'LARRY \\u0026 LAWRIE', ...Array.from({ length: 43 }, (_, i) => `BRAWLER ${i}`)];

test('the Brawl Planet reader takes the ranked table and its match count', () => {
  const p = parsePlanetMap(page(771408, 771408, NAMES));
  assert.ok(p);
  assert.equal(p.matches, 771408);
  assert.equal(p.latest, 1796257538000);
  assert.equal(Object.keys(p.rows).length, 45);
  assert.deepEqual(p.rows.MRP, { wr: 0.59, ur: 0.044 });
  // "&" comes escaped inside the script.
  assert.ok(p.rows.LARRYLAWRIE);
});

test('the Brawl Planet reader refuses tables it cannot tie to the ranked count', () => {
  // A table whose count is not the ranked one printed on the page (the trophy ladder, say).
  assert.equal(parsePlanetMap(page(771408, 450956, NAMES)), null);
  // Too few brawlers to be the whole table.
  assert.equal(parsePlanetMap(page(5000, 5000, NAMES.slice(0, 10))), null);
  assert.equal(parsePlanetMap('<html>nothing here</html>'), null);
});

test('map addresses follow the site', () => {
  assert.equal(planetSlug("Belle's Rock", 'knockout'), 'bellesrock_knockout');
  assert.equal(planetSlug('Double Swoosh', 'gemGrab'), 'doubleswoosh_gemgrab');
});

test("Brawl Planet's figures move the map part of the score", () => {
  const roster: Brawler[] = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((k) => ({ key: k, id: null, name: k, ko: k, role: 'damage' }));
  // Our own games say nothing about the map: every brawler wins half.
  const matches = Array.from({ length: 3000 }, (_, i) => {
    const pick = (o: number) => [0, 1, 2].map((j) => roster[(i * 7 + o + j * 5) % roster.length].key) as [string, string, string];
    return { id: String(i), ts: i, source: 'ranked', mode: 'gemGrab', map: 'M', a: pick(0), b: pick(13), winner: (i % 2) as 0 | 1, avgLevel: null };
  });
  const model = new MetaModel(buildStats(matches), roster);
  const ctx = { mode: 'gemGrab', map: 'M' };
  const keys = roster.map((b) => b.key);
  const score = () => scorePicks(model, roster, metaParts(model, roster), keys, [], [], ctx).find((s) => s.key === 'Z')!;

  provideFacts({ site: () => new Map(), abilities: () => ({ sp: [], gadget: [], gear: [], hyper: [] }), buffies: () => false });
  const before = score();
  assert.equal(before.planet, null);

  const table: PlanetMap = { matches: 100_000, latest: null, rows: Object.fromEntries(keys.map((k) => [k, { wr: k === 'Z' ? 0.62 : 0.5, ur: 0.1 }])) };
  provideFacts({ site: (s) => (s === 'brawlplanet-map' ? new Map([['M', table]]) : new Map()), abilities: () => ({ sp: [], gadget: [], gear: [], hyper: [] }), buffies: () => false });
  const after = score();
  assert.ok(after.planet && after.planet.games === 10_000 && after.planet.rate === 0.62);
  assert.ok(after.z.map > before.z.map + 1, `map z ${before.z.map} → ${after.z.map}`);
  // Only the map being drafted on counts.
  const other = scorePicks(model, roster, metaParts(model, roster), keys, [], [], { mode: 'gemGrab', map: 'N' }).find((s) => s.key === 'Z')!;
  assert.equal(other.planet, null);
  provideFacts({ site: () => new Map(), abilities: () => ({ sp: [], gadget: [], gear: [], hyper: [] }), buffies: () => false });
});

test('Masters-and-up figures show in the pick reasons once they exist', async () => {
  const { analyzeDraft } = await import('../../shared/engine/draft.ts');
  const roster: Brawler[] = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((k) => ({ key: k, id: null, name: k, ko: k, role: 'damage' }));
  const matches = Array.from({ length: 3000 }, (_, i) => {
    const pick = (o: number) => [0, 1, 2].map((j) => roster[(i * 7 + o + j * 5) % roster.length].key) as [string, string, string];
    return { id: String(i), ts: i, source: 'ranked', mode: 'gemGrab', map: 'M', a: pick(0), b: pick(13), winner: (i % 2) as 0 | 1, avgLevel: null };
  });
  const model = new MetaModel(buildStats(matches), roster);
  const summary = { matches: 3000, mapMatches: 3000, windowDays: 21, confidence: 'high' as const, calibrated: false };
  const state = { mode: 'gemGrab', map: 'M', phase: 'pick' as const, firstPick: 'ally' as const, bans: [], ally: [], enemy: [] };
  const facts = { site: () => new Map(), abilities: () => ({ sp: [], gadget: [], gear: [], hyper: [] }), buffies: () => false };
  const texts = () => analyzeDraft(model, roster, state, { mode: 'gemGrab', map: 'M' }, [], summary).pickRecs.flatMap((r) => r.reasons.map((x) => x.text));
  provideFacts(facts);
  assert.ok(!texts().some((x) => /마스터|Masters/.test(x)));
  provideFacts({ ...facts, top: () => model });
  assert.ok(texts().some((x) => /마스터 이상|Masters\+/.test(x)));
  // Plain figures, no source names.
  assert.ok(texts().some((x) => /통산|All maps/.test(x)));
  assert.ok(!texts().some((x) => /섬원|SOMEONE/.test(x)));
  provideFacts(facts);
});
