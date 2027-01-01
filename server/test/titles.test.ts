import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTitleNames } from '../../shared/meta/siteParse.ts';
import { knownTitles, titleLangs, type TitleStore, updateTitles } from '../../shared/meta/titles.ts';

const maps = ['Safe Zone', "Belle's Rock", 'Hideout'];
/** The data as the page carries it: JSON inside a script text. */
const pageOf = (maps: Record<string, string>, modes: Record<string, string> = { 'GEM GRAB': 'Elmas Kapmaca', 'BRAWL BALL': 'Savaş Topu', HEIST: 'Soygun', BOUNTY: 'Ödül Avı', 'HOT ZONE': 'Sıcak Bölge', KNOCKOUT: 'Nakavt' }) =>
  `<script>push([1,${JSON.stringify(JSON.stringify({ modes, maps }))}])</script>`;
const TR = { 'SAFE ZONE': 'Güvenli Bölge', "BELLE'S ROCK": "Belle'in Kayaları", HIDEOUT: 'Sığınak', 'SAFE ZONE 2': 'x' };

test('the names of modes and maps are read from the data of a page', () => {
  const p = parseTitleNames(pageOf(TR), maps)!;
  assert.deepEqual(p.maps, { 'Safe Zone': 'Güvenli Bölge', "Belle's Rock": "Belle'in Kayaları", Hideout: 'Sığınak' });
  assert.deepEqual([p.modes.heist, p.modes.bounty, p.modes.knockout], ['Soygun', 'Ödül Avı', 'Nakavt']);
  assert.equal(parseTitleNames('<title>Page Not Found</title>', maps), null);
  assert.equal(parseTitleNames(pageOf(TR, { HEIST: 'Soygun' }), maps), null, 'a page without the modes is another page');
});

test('a phone language is matched to the lists, others are left out', () => {
  assert.deepEqual(titleLangs(['pt-BR', 'in-ID', 'ko', 'en-US', 'ko-KR', 'ja']), ['pt', 'id', 'ko']);
});

test('a language is asked for once, again when a map is new, and a failure keeps what was known', async () => {
  const store: TitleStore = {};
  const asked: string[] = [];
  const page = (answer: string | Error) => async (url: string) => {
    asked.push(url);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  assert.equal(await updateTitles(store, ['tr'], maps, page(pageOf(TR)), 0), true);
  assert.deepEqual(asked, ['https://www.brawlplanet.com/tr/maps']);
  assert.equal(await updateTitles(store, ['tr', 'xx'], maps, page(pageOf(TR)), 0), false);
  assert.equal(asked.length, 1);
  store.tr.tried -= 2 * 86400_000;
  assert.equal(await updateTitles(store, ['tr'], maps, page(pageOf(TR)), 0), false, 'complete lists rest for longer');
  assert.equal(await updateTitles(store, ['tr'], [...maps, 'Undermine'], page(new Error('offline')), 0), false);
  assert.equal(asked.length, 2);
  assert.equal(knownTitles(store).find((x) => x.lang === 'tr')!.maps.Hideout, 'Sığınak');
  await updateTitles(store, ['tr'], [...maps, 'Undermine'], page(pageOf(TR)), 0);
  assert.equal(asked.length, 2, 'not again on the same day');
});

test('Korean comes from its own list, and its modes are known before', async () => {
  const store: TitleStore = {};
  assert.equal(knownTitles(store).find((x) => x.lang === 'ko')!.modes.heist, '하이스트');
  await updateTitles(store, ['ko'], maps, async () => '<a href="/mode/heist/Safe%20Zone">안전지대</a>', 0);
  const ko = knownTitles(store).filter((x) => x.lang === 'ko');
  assert.deepEqual([ko.length, ko[0].maps['Safe Zone'], ko[0].modes.heist], [1, '안전지대', '하이스트']);
});
