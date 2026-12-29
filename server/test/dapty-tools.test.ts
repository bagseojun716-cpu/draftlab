import './tmpdb.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import type { DaptyWorld } from '../../shared/dapty/answer.ts';
import type { PlayedGame } from '../../shared/dapty/record.ts';
import { brief, plain, replyOf, runTool, TOOLS } from '../../shared/dapty/tools.ts';
import { type Bundle, unpackAbilities, unpackRoster, unpackStats } from '../../shared/engine/bundle.ts';
import { provideFacts } from '../../shared/engine/facts.ts';
import type { Inventory } from '../../shared/engine/inventory.ts';
import { MetaModel } from '../../shared/engine/model.ts';
import { setLang } from '../../shared/i18n.ts';

const bundle = JSON.parse(fs.readFileSync(new URL('../../client/public/data/meta.json', import.meta.url), 'utf8')) as Bundle;
const roster = unpackRoster(bundle);
const stats = unpackStats(bundle);
const model = new MetaModel(stats, roster, bundle.calibration.alpha);
const maps = [...stats.mapMatches].filter(([, n]) => n >= 300).map(([m]) => m);
const world: DaptyWorld = { model, top: null, roster, maps, windowDays: 21 };
const inventory: Inventory = {
  tag: '2PQRLYV8',
  name: 'SecretName',
  t: 0,
  brawlers: Object.fromEntries(roster.slice(0, 60).map((b, i) => [b.key, { power: i < 13 ? 11 : 9, sp: [], gadget: [], gear: [], hyper: i % 2 === 0, buffies: { gadget: false, sp: false, hyper: false }, trophies: 400 + i }])),
};
const record: PlayedGame[] = Array.from({ length: 30 }, (_, i) => ({ t: Date.now() - i * 3e6, type: 'soloRanked', mode: i % 2 ? 'heist' : 'gemGrab', map: maps[i % 3], brawler: roster[i % 4].key, win: i % 3 ? 1 : -1, change: 0 }));
const tool = (name: string, input: unknown, inv: Inventory | null = inventory) => runTool(world, { tool: name, input, inventory: inv, mains: [], record: inv ? record : [] });

before(() => {
  setLang('ko');
  provideFacts({ site: () => new Map(), abilities: (k) => unpackAbilities(bundle, k), buffies: () => true, top: () => null });
});
after(() => setLang('ko'));

test('neither the name nor the tag of the player is in what the AI gets', () => {
  const all = [brief(world, { inventory, mains: [] }), ...['review', 'next_to_max', 'trophies', 'unlock', 'ranked_requirements'].map((view) => tool('account', { view }).text), tool('my_games', {}).text, tool('my_brawlers', { limit: 110 }).text].join('\n');
  assert.ok(!all.includes(inventory.name));
  assert.ok(!all.includes(inventory.tag));
});

test('every tool answers in both languages, with and without an account', () => {
  const inputs: Record<string, unknown[]> = {
    account: [...['review', 'next_to_max', 'trophies', 'unlock', 'ranked_requirements'].map((view) => ({ view })), ...['hyper', 'buffie', 'gear', 'gadget', 'sp'].map((part) => ({ view: 'missing_parts', part })), { view: 'next_to_max', role: 'thrower' }],
    my_brawlers: [{}, { role: 'tank' }, { power_from: 11 }, { power_to: 9, limit: 3 }],
    spend_plan: [{ coins: 5000 }, { coins: 0, power_points: 0 }, { power_points: 3000 }, {}],
    my_games: [{}, { mode: 'heist' }, { brawler: roster[0].ko }, { map: maps[0] }, { brawler: 'MORTIS' }],
    brawler_info: [{ brawler: 'colt', about: ['value', 'cost', 'build', 'counters', 'partners', 'maps'] }, { brawler: '콜트', about: ['value'], map: maps[0] }, { brawler: 'El Primo', about: ['value'], mode: 'knockout' }],
    compare_brawlers: [{ brawlers: ['콜트', '브록'] }, { brawlers: ['SHELLY', 'COLT', 'BULL', 'BROCK'] }],
    strong_brawlers: [{}, { mode: 'heist' }, { map: maps[0] }, { map: maps[0].toLowerCase(), role: 'thrower' }],
  };
  assert.deepEqual(Object.keys(inputs).sort(), TOOLS.map((x) => x.name).sort());
  for (const lang of ['ko', 'en'] as const) {
    setLang(lang);
    for (const inv of [inventory, null])
      for (const [name, xs] of Object.entries(inputs))
        for (const x of xs) {
          const r = tool(name, x, inv);
          assert.ok(!r.error, `${lang} ${name} ${JSON.stringify(x)}: ${r.text}`);
          assert.ok(r.text.length > 10 && !/undefined|NaN|\[object/.test(r.text), `${lang} ${name} ${JSON.stringify(x)}: ${r.text}`);
          assert.ok(r.brawlers.every((k) => roster.some((b) => b.key === k)));
        }
    assert.ok(!/undefined|NaN/.test(brief(world, { inventory, mains: ['COLT'] })));
  }
  setLang('ko');
});

test('a tool call that makes no sense is turned down, not run', () => {
  const wrong: [string, unknown][] = [
    ['account', {}], ['account', { view: 'everything' }], ['account', { view: 'missing_parts' }], ['account', null], ['my_brawlers', { role: 'wizard' }], ['my_brawlers', { power_from: 'many' }],
    ['spend_plan', { coins: -5 }], ['brawler_info', { about: ['value'] }], ['brawler_info', { brawler: 'zzz', about: ['value'] }], ['compare_brawlers', { brawlers: ['콜트'] }], ['compare_brawlers', { brawlers: '콜트' }],
    ['strong_brawlers', { map: 'Nowhere' }], ['strong_brawlers', { mode: 'showdown' }], ['delete_account', {}],
  ];
  for (const [name, input] of wrong) assert.equal(tool(name, input).error, true, `${name} ${JSON.stringify(input)}`);
});

test('its words become a turn of the talk', () => {
  const looked = [tool('compare_brawlers', { brawlers: ['비', '콜트'] })];
  // "비용" is not the brawler 비, and one that was not looked up is not shown.
  const r = replyOf('콜트가 비용이 적어요. 브록은 다음에요.', { q: 'q', topic: null, roster }, looked);
  assert.deepEqual(r.blocks.map((b) => b.kind), ['prose', 'faces']);
  assert.deepEqual(r.blocks[1], { kind: 'faces', brawlers: ['COLT'] });
  assert.equal(r.topic?.brawler, 'COLT');
  assert.ok(r.next.length > 0 && r.next.every((q) => q.startsWith('콜트')));
  assert.equal(plain(r.blocks, (k) => k), '콜트가 비용이 적어요. 브록은 다음에요.');
  assert.deepEqual(replyOf('네.', { q: 'q', topic: { brawler: 'BROCK' }, roster }), { blocks: [{ kind: 'prose', text: '네.' }], next: [], topic: { brawler: 'BROCK' } });
});
