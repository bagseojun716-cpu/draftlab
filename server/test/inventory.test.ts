import './tmpdb.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeDraft } from '../../shared/engine/draft.ts';
import { provideFacts } from '../../shared/engine/facts.ts';
import { cleanTag, type Inventory, parsePlayer, readiness } from '../../shared/engine/inventory.ts';
import { loadout } from '../../shared/engine/loadout.ts';
import { MetaModel } from '../../shared/engine/model.ts';
import { buildStats } from '../../shared/engine/stats.ts';
import { gameName, setLang } from '../../shared/i18n.ts';
import { parseKoreanMaps } from '../../shared/meta/siteParse.ts';
import type { Brawler } from '../../shared/types.ts';

const AB = { sp: ['SP ONE', 'SP TWO'], gadget: ['G ONE', 'G TWO'], gear: ['SHIELD', 'DAMAGE', 'VISION', 'SPEED'], hyper: ['HYPER'] };
provideFacts({ site: () => new Map(), abilities: () => AB, buffies: (k) => k === 'COLT' });

const api = (name: string, over: object = {}) => ({
  name, power: 11, trophies: 500, starPowers: [{ name: 'SP ONE' }, { name: 'SP TWO' }], gadgets: [{ name: 'G ONE' }, { name: 'G TWO' }],
  gears: [{ name: 'SHIELD', level: 3 }, { name: 'DAMAGE', level: 3 }], hyperCharges: [{ name: 'HYPER' }], buffies: { gadget: true, starPower: true, hyperCharge: true }, ...over,
});
const inv = (...b: object[]): Inventory => parsePlayer({ tag: '#2PP', name: 'me', brawlers: b });

test('tags are read the way people type them', () => {
  assert.equal(cleanTag(' #2pp0rq '), '2PP0RQ');
  assert.equal(cleanTag('#2PPO'), '2PP0');
  for (const x of ['', '#', 'hello', '2PP/../x', 'A'.repeat(40)]) assert.equal(cleanTag(x), null);
});

test('only what the advice needs is kept from the API', () => {
  const i = inv(api('Colt', { skin: { name: 'X' }, gadgets: [] }));
  assert.deepEqual(Object.keys(i.brawlers.COLT).sort(), ['buffies', 'gadget', 'gear', 'hyper', 'power', 'sp', 'trophies']);
  assert.throws(() => parsePlayer({ reason: 'notFound' }));
});

test('a complete brawler loses nothing, every missing part costs something', () => {
  const full = readiness(inv(api('COLT')), 'COLT', { sp: 'SP ONE', gadget: 'G ONE', gears: ['SHIELD', 'DAMAGE'] });
  assert.deepEqual([full.percent, full.delta, full.missing], [100, 0, []]);
  const cost = (over: object, want = { sp: 'SP ONE', gadget: 'G ONE', gears: ['SHIELD', 'DAMAGE'] }) => readiness(inv(api('COLT', over)), 'COLT', want);
  for (const over of [{ power: 10 }, { hyperCharges: [] }, { starPowers: [] }, { gadgets: [] }, { gears: [] }, { starPowers: [{ name: 'SP TWO' }] }, { buffies: {} }, { gears: [{ name: 'VISION' }] }]) {
    const r = cost(over);
    assert.ok(r.delta < 0 && r.missing.length > 0 && r.percent <= 100, JSON.stringify([over, r]));
  }
  assert.ok(cost({ starPowers: [] }).delta < cost({ starPowers: [{ name: 'SP TWO' }] }).delta, 'none is worse than the second choice');
  assert.equal(readiness(inv(api('COLT')), 'BULL').owned, false);
});

test('buffies only count where the game has them', () => {
  const none = { buffies: { gadget: false, starPower: false, hyperCharge: false } };
  assert.ok(readiness(inv(api('COLT', none)), 'COLT').missing.includes('버피 없음'));
  assert.deepEqual(readiness(inv(api('BULL', none)), 'BULL').missing, []);
});

const roster: Brawler[] = ['COLT', 'BULL', 'SHELLY', 'JESSIE'].map((key, i) => ({ key, id: 16000000 + i, name: key, ko: key, role: 'damage' }));
const model = new MetaModel(buildStats([]), roster, 1);
const state = { mode: null, map: null, phase: 'pick' as const, firstPick: 'ally' as const, bans: [], ally: [], enemy: [] };
const sum = { matches: 0, mapMatches: 0, windowDays: 21, confidence: 'heuristic' as const, calibrated: false };
const run = (i?: Inventory) => analyzeDraft(model, roster, state, { mode: null, map: null }, [], sum, i);

test('picks: what is not owned is left out, what is incomplete falls back', () => {
  assert.equal(run().pickRecs.length, 4);
  assert.equal(run().pickRecs[0].ready, undefined);
  const a = run(inv(api('COLT', { power: 9, hyperCharges: [], gadgets: [] }), api('BULL'), api('SHELLY')));
  assert.deepEqual(a.pickRecs.map((r) => r.brawler).sort(), ['BULL', 'COLT', 'SHELLY']);
  assert.deepEqual(a.unowned.map((u) => u.brawler), ['JESSIE']);
  const colt = a.pickRecs.find((r) => r.brawler === 'COLT')!;
  const before = run().pickRecs.find((r) => r.brawler === 'COLT')!;
  assert.ok(colt.score < before.score && colt.reasons[0].text === '파워 9', JSON.stringify(colt.reasons));
});

test('loadout: only owned parts are chosen, and it says what is missing', () => {
  const free = loadout(roster, 'COLT', null, null, [], []);
  assert.equal(free.sp[0].owned, undefined);
  const want = free.sp[0].name;
  const other = AB.sp.find((x) => x !== want)!;
  const a = loadout(roster, 'COLT', null, null, [], [], inv(api('COLT', { starPowers: [{ name: other }], gadgets: [] })));
  assert.deepEqual([a.sp[0].name, a.sp[0].owned, a.sp[1].owned], [other, true, false]);
  assert.ok(a.notes.some((n) => n.includes(gameName(want))) && a.notes.some((n) => n.includes('가젯')), a.notes.join('/'));
  assert.ok(a.gears.slice(0, 2).every((g) => g.owned));
});

test('loadout: the reasons fit what is really advised', () => {
  // Nothing is known about the bushes without a map, and nobody can wear two star powers.
  for (const key of ['COLT', 'BULL', 'SHELLY']) {
    const l = loadout(roster, key, null, null, [], []);
    const why = [...l.sp, ...l.gadget, ...l.gears].flatMap((o) => o.why).join(' / ');
    assert.doesNotMatch(why, /둘 다|이 맵|부시 \d/, why);
    assert.ok(l.gears.slice(0, 2).every((g) => g.why.length > 0), key);
  }
  const l = loadout(roster, 'COLT', 'Hard Rock Mine', 'gemGrab', [], []);
  assert.ok(l.gears.find((g) => g.name === 'VISION')!.why.some((w) => w.includes('18%')), JSON.stringify(l.gears));
});

test('the chosen language reaches every text the engine writes', () => {
  try {
    setLang('en');
    const a = loadout(roster, 'COLT', null, null, [], [], inv(api('COLT', { starPowers: [], gadgets: [] })));
    const all = [...a.notes, ...a.sp.map((o) => o.label), ...a.gears.map((g) => g.label), ...a.sp.flatMap((o) => o.why)].join(' ');
    assert.doesNotMatch(all, /[가-힣]/, all);
    assert.match(a.notes.join(' '), /No star power yet/);
    const r = readiness(inv(api('COLT', { power: 7, starPowers: [], gadgets: [] })), 'COLT');
    assert.doesNotMatch(r.missing.join(' '), /[가-힣]/, r.missing.join(' '));
    assert.equal(gameName('ICE BLOCK'), 'Ice Block');
  } finally {
    setLang('ko');
  }
});

test('the Korean names of the maps are read from the links of the map list only', () => {
  const html = '<li><a href="/mode/brawlBall/Sneaky%20Fields">스니키 필드</a> — 1위 미스터 P</li><a href="/mode/knockout/Belle&#x27;s%20Rock">x</a><a href="/mode">맵</a><a href="/mode/heist/Safe%20Zone">Safe Zone</a>';
  assert.deepEqual(parseKoreanMaps(html), { 'Sneaky Fields': '스니키 필드' });
});
