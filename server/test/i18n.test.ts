import './tmpdb.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { answer, type DaptyWorld } from '../../shared/dapty/answer.ts';
import type { PlayedGame } from '../../shared/dapty/record.ts';
import type { DaptyReply } from '../../shared/dapty/types.ts';
import { type Bundle, unpackAbilities, unpackRoster, unpackStats } from '../../shared/engine/bundle.ts';
import { provideFacts } from '../../shared/engine/facts.ts';
import type { Inventory } from '../../shared/engine/inventory.ts';
import { MetaModel } from '../../shared/engine/model.ts';
import { addWords, gameName, type Lang, LANGS, original, setLang, t, type WordList } from '../../shared/i18n.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const LISTED = LANGS.map((l) => l.id).filter((l) => l !== 'ko' && l !== 'en');
const words = Object.fromEntries(LISTED.map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, `shared/lang/${l}.json`), 'utf8')) as WordList]));
const gaps = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join();

/** Every text the app shows: t(ko, en) calls and { ko, en } objects, with {0}, {1}… for what is filled in. */
function texts(): Map<string, string> {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) files.push(p);
    }
  };
  walk(path.join(root, 'shared'));
  walk(path.join(root, 'client/src'));
  const found = new Map<string, string>();
  const shape = (n: ts.Expression | undefined) =>
    !n ? null : ts.isStringLiteralLike(n) ? n.text : ts.isTemplateExpression(n) ? n.head.text + n.templateSpans.map((x, i) => `{${i}}${x.literal.text}`).join('') : null;
  for (const f of files) {
    const src = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const add = (en: string | null, node: ts.Node) => {
      // Signs and bare figures are the same everywhere.
      if (en && /[A-Za-z]{2}/.test(en.replace(/\{\d\}/g, ''))) found.set(en, `${path.relative(root, f)}:${src.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    };
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 't' && n.arguments.length === 2) add(shape(n.arguments[1]), n);
      if (ts.isObjectLiteralExpression(n)) {
        const at = (k: string) => n.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === k)?.initializer;
        if (at('en') && (at('ko') || at('about') || at('why'))) add(shape(at('en')), n);
      }
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return found;
}

const bundle = JSON.parse(fs.readFileSync(path.join(root, 'client/public/data/meta.json'), 'utf8')) as Bundle;
const roster = unpackRoster(bundle);
const stats = unpackStats(bundle);
const maps = [...stats.mapMatches].filter(([, n]) => n >= 300).map(([m]) => m);
const world: DaptyWorld = { model: new MetaModel(stats, roster, bundle.calibration.alpha), top: null, roster, maps, windowDays: 21 };
const inventory: Inventory = {
  tag: 'T',
  name: 'me',
  t: 0,
  brawlers: Object.fromEntries(roster.slice(0, 60).map((b, i) => [b.key, { power: i < 13 ? 11 : 9, sp: [], gadget: [], gear: [], hyper: i % 2 === 0, buffies: { gadget: false, sp: false, hyper: false }, trophies: 400 + i }])),
};
const record: PlayedGame[] = Array.from({ length: 30 }, (_, i) => ({ t: Date.now() - i * 3e6, type: 'soloRanked', mode: i % 2 ? 'heist' : 'gemGrab', map: maps[i % 3], brawler: roster[i % 4].key, win: i % 3 ? 1 : -1, change: 0 }));

before(() => {
  for (const l of LISTED) addWords(l, words[l]);
  provideFacts({ site: () => new Map(), abilities: (k) => unpackAbilities(bundle, k), buffies: () => true, top: () => null });
});
after(() => setLang('ko'));

test('every text of the app is in every word list, with the same gaps', () => {
  const all = texts();
  assert.ok(all.size > 800, `only ${all.size} texts found`);
  for (const l of LISTED) {
    const missing = [...all].filter(([en]) => !words[l][en]?.trim()).map(([en, at]) => `${at}  ${en}`);
    assert.deepEqual(missing, [], `${l} lacks texts`);
    assert.deepEqual([...all.keys()].filter((en) => gaps(en) !== gaps(words[l][en])), [], `${l} has other gaps`);
    assert.deepEqual(Object.keys(words[l]).filter((en) => !all.has(en)), [], `${l} has texts the app no longer shows`);
  }
});

test('figures and names find their place in another language', () => {
  setLang('es');
  assert.equal(t('콜트 카운터는?', 'Who counters Colt?'), '¿Quién le gana a Colt?');
  assert.equal(original('¿Quién le gana a Colt?'), 'Who counters Colt?');
  setLang('ja');
  // Here the words of the sentence change their order.
  assert.equal(t('', '3 won 2 lost'), '3勝2敗');
  assert.equal(t('', '12 of 40 won'), '40試合で12勝');
  // What no list knows stays as it is.
  assert.equal(t('', 'Nothing like this'), 'Nothing like this');
});

/** What an answer says, apart from the words. */
const bones = (r: DaptyReply) =>
  JSON.stringify([r.topic, r.next.length, r.blocks.map((b) => (b.kind === 'brawlers' ? [b.kind, b.rows.map((x) => [x.brawler, x.lines.length])] : b.kind === 'stats' ? [b.kind, b.items.length] : b.kind === 'costs' ? [b.kind, b.total.coins, b.total.pp] : b.kind))]);

test('a suggested question gets the same answer in every language', () => {
  const ask = (l: Lang, q: string, topic: DaptyReply['topic'], own: boolean) => {
    setLang(l);
    return answer(world, { q, topic, inventory: own ? inventory : null, mains: [], record: own ? record : [] });
  };
  for (const own of [true, false])
    for (const l of LISTED) {
      const seen = new Set<string>();
      let turn = [{ en: ask('en', '', null, own), xx: ask(l, '', null, own) }];
      for (let depth = 0; depth < 4; depth++) {
        const then: typeof turn = [];
        for (const { en, xx } of turn)
          en.next.forEach((q, i) => {
            if (seen.has(q)) return;
            seen.add(q);
            const a = { en: ask('en', q, en.topic, own), xx: ask(l, xx.next[i], xx.topic, own) };
            assert.equal(bones(a.xx), bones(a.en), `${l}: ${xx.next[i]} (${q})`);
            then.push(a);
          });
        turn = then;
      }
      assert.ok(seen.size > 8, `${l}: only ${seen.size} questions tried`);
    }
});

test('no English sentence is left in a Japanese or Chinese answer', () => {
  // Names of the game stay English: brawlers, maps, their parts, and in Chinese the modes.
  const names = [...roster.flatMap((b) => [b.name, b.key, ...Object.values(unpackAbilities(bundle, b.key) ?? {}).flat().map(gameName)]), ...maps.map(gameName), 'Gem Grab', 'Brawl Ball', 'Hot Zone'].sort((a, b) => b.length - a.length);
  const all: Record<string, string[]> = {};
  for (const l of ['ja', 'zh'] as const) {
    setLang(l);
    const queue = ['', ...Object.values(words[l]).filter((x) => /[?？]$/.test(x) && !x.includes('{'))];
    for (const q of queue) {
      let s = JSON.stringify(answer(world, { q, inventory, mains: [], record }));
      for (const n of names) s = s.replaceAll(n, '');
      const left = s.replace(/"(kind|text|label|value|note|rows|head|lines|title|brawler|next|topic|items|focus|href|blocks|total|coins|pp|map|mode)":|"(lead|text|stats|brawlers|costs|link)"/g, '').match(/[A-Za-z']+ [A-Za-z']+[A-Za-z' ]*/g);
      if (left) (all[l] ??= []).push(`${q}: ${left.join(' | ')}`);
    }
  }
  assert.deepEqual(all, {});
});
