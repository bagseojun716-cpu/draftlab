import './tmpdb.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { answer, type DaptyWorld } from '../../shared/dapty/answer.ts';
import { levelCost } from '../../shared/dapty/costs.ts';
import { plan, ratings, stepsFor, total } from '../../shared/dapty/growth.ts';
import { gamesFromBattles, mergeGames, type PlayedGame, settled, tally } from '../../shared/dapty/record.ts';
import type { DaptyAsk, DaptyReply } from '../../shared/dapty/types.ts';
import { readNumber, understand } from '../../shared/dapty/understand.ts';
import { type Bundle, unpackAbilities, unpackRoster, unpackStats, unpackTop } from '../../shared/engine/bundle.ts';
import { provideFacts } from '../../shared/engine/facts.ts';
import type { Inventory, OwnedBrawler } from '../../shared/engine/inventory.ts';
import { MetaModel } from '../../shared/engine/model.ts';
import { tierList } from '../../shared/engine/service.ts';
import { setLang } from '../../shared/i18n.ts';

// The statistics that ship with the app: real names, real maps.
const bundle = JSON.parse(fs.readFileSync(new URL('../../client/public/data/meta.json', import.meta.url), 'utf8')) as Bundle;
const roster = unpackRoster(bundle);
const stats = unpackStats(bundle);
const model = new MetaModel(stats, roster, bundle.calibration.alpha);
const topStats = unpackTop(bundle);
const maps = [...stats.mapMatches].filter(([, n]) => n >= 300).map(([m]) => m);
const world: DaptyWorld = { model, top: topStats ? new MetaModel(topStats, roster, 1) : null, roster, maps, windowDays: 21 };

before(() => {
  setLang('ko');
  provideFacts({ site: () => new Map(), abilities: (k) => unpackAbilities(bundle, k), buffies: () => true, top: () => null });
});
after(() => setLang('ko'));

const own = (power: number, more: Partial<OwnedBrawler> = {}): OwnedBrawler => ({ power, sp: [], gadget: [], gear: [], hyper: false, buffies: { gadget: false, sp: false, hyper: false }, trophies: 500, ...more });
const inv = (brawlers: Record<string, OwnedBrawler>): Inventory => ({ tag: 'T', name: 'me', t: 0, brawlers });
const read = (q: string, topic?: DaptyAsk['topic']) => understand(q, roster, maps, topic);
const ask = (q: string, more: Partial<DaptyAsk> = {}) => answer(world, { q, inventory: null, mains: [], record: [], ...more });
const words = (r: DaptyReply) => JSON.stringify(r.blocks);

test('reads what a question is about', () => {
  const cases: [string, string, string?][] = [
    ['내 계정 분석해줘', 'account'],
    ['다음 만렙 누구부터?', 'next'],
    ['뭐부터 키워야 해?', 'next'],
    ['하이퍼차지 누구부터 사?', 'parts'],
    ['만렙까지 얼마 들어?', 'costs'],
    ['다이아 가려면 만렙 몇 명 필요해?', 'ranked'],
    ['트로피 올리는 법', 'trophies'],
    ['없는 브롤러 중에 누가 좋아?', 'unlock'],
    ['코인 어떻게 모아', 'earn'],
    ['내 승률 왜 이래', 'record'],
    ['요즘 누가 강해?', 'pick'],
    ['콜트 어때?', 'brawler', 'COLT'],
    ['내콜트어때', 'brawler', 'COLT'],
    ['콜트 카운터는?', 'counter', 'COLT'],
    ['콜트 만렙까지 얼마나 들어', 'cost', 'COLT'],
    ['쉘리 세팅', 'loadout', 'SHELLY'],
    ['타라 어디서 써', 'maps', 'TARA'],
    ['콜트 누구랑 같이 써', 'synergy', 'COLT'],
    ['엘프리모 만렙 찍을까', 'brawler', 'EL PRIMO'],
    ['브록이랑 콜트 중에 누구 키워', 'compare', 'BROCK'],
    ['오늘 날씨 어때', 'unknown'],
    ['고마워', 'thanks'],
    ['댑티야 안녕', 'hello'],
    ['who should i max next', 'next'],
    ['how do i counter mortis', 'counter', 'MORTIS'],
    ['is Max worth it', 'brawler', 'MAX'],
    ['max level cost', 'costs'],
  ];
  for (const [q, intent, brawler] of cases) {
    const u = read(q);
    assert.equal(u.intent, intent, q);
    assert.equal(u.brawlers[0], brawler, q);
  }
});

test('short names inside other words are not brawlers', () => {
  for (const q of ['트로피 올리는 법', '올리려면 뭐가 필요해', '플레이 스타일 추천', '보니까 누가 좋아', '진짜 뭐 키워', '왜 자꾸 지지', '레벨 올릴 거 추천'])
    assert.deepEqual(read(q).brawlers, [], q);
  assert.deepEqual(read('올리 어때').brawlers, ['OLLIE']);
  assert.deepEqual(read('보 세팅').brawlers, ['BO']);
  assert.deepEqual(read('비비 vs 비 누가 이겨').brawlers, ['BIBI', 'BEA']);
});

test('every brawler is understood by its Korean and English name in the questions the app offers', () => {
  const wrong: string[] = [];
  for (const b of roster) {
    const n = b.ko;
    const qs: [string, string][] = [[`${n} 어때?`, 'brawler'], [`${n} 키울 만해?`, 'brawler'], [`${n} 카운터는?`, 'counter'], [`${n} 세팅 알려줘`, 'loadout'], [`${n} 어느 맵이 좋아?`, 'maps'], [`${n} 누구랑 같이 써?`, 'synergy'], [`${n} 완성까지 얼마?`, 'cost']];
    const e = b.name;
    qs.push([`How is ${e}?`, 'brawler'], [`Is ${e} worth it?`, 'brawler'], [`Who counters ${e}?`, 'counter'], [`${e} build`, 'loadout'], [`Best maps for ${e}`, 'maps'], [`Who pairs with ${e}?`, 'synergy'], [`Cost to finish ${e}`, 'cost']);
    for (const [q, intent] of qs) {
      const u = read(q);
      if (u.intent !== intent || u.brawlers.join() !== b.key) wrong.push(`${q} -> ${u.intent} ${u.brawlers.join('/')}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('one letter off still finds a longer name', () => {
  assert.deepEqual(read('콜래트 좋아?').brawlers, ['COLETTE']);
});

test('maps, modes and roles', () => {
  assert.equal(read('더블 스우시 뭐 써?').map, 'Double Swoosh');
  assert.equal(read('젬그랩 뭐쓰지').mode, 'gemGrab');
  assert.equal(read('best brawler for heist').mode, 'heist');
  assert.equal(read('하드락 마인 탱커 추천').role, 'tank');
});

test('coins and power points in the ways people write them', () => {
  assert.equal(readNumber('1만 2천'), 12000);
  assert.equal(readNumber('12k'), 12000);
  const money = (q: string) => [read(q).coins, read(q).pp];
  assert.deepEqual(money('코인 5000 파포 2000'), [5000, 2000]);
  assert.deepEqual(money('5,000코인 2000파포로 뭐 하지'), [5000, 2000]);
  assert.deepEqual(money('1만 2천 코인 파포 3천'), [12000, 3000]);
  assert.deepEqual(money('골드 만원 있음'), [10000, null]);
  assert.deepEqual(money('파포 2000 있는데 누구 올려'), [null, 2000]);
  assert.deepEqual(money('내 계정 분석해줘'), [null, null]);
});

test('a short follow-up stays with the brawler of the last answer', () => {
  const topic = { brawler: 'COLT' };
  assert.deepEqual([read('카운터는?', topic).intent, read('카운터는?', topic).brawlers[0]], ['counter', 'COLT']);
  assert.deepEqual([read('그럼 세팅은?', topic).intent, read('그럼 세팅은?', topic).brawlers[0]], ['loadout', 'COLT']);
  assert.equal(read('내 계정 분석해줘', topic).intent, 'account');
  assert.equal(read('하이퍼차지 누구부터 사?', topic).intent, 'parts');
});

test('level costs add up', () => {
  assert.deepEqual(levelCost(1), { coins: 7765, pp: 3740 });
  assert.deepEqual(levelCost(9), { coins: 4675, pp: 2330 });
  assert.deepEqual(levelCost(11), { coins: 0, pp: 0 });
});

test('a finished brawler needs nothing; an unfinished one lists what is missing', () => {
  const ab = unpackAbilities(bundle, 'COLT');
  const done = inv({ COLT: own(11, { sp: [ab.sp[0]], gadget: [ab.gadget[0]], gear: ab.gear.slice(0, 2), hyper: true }) });
  assert.deepEqual(stepsFor(done, roster, 'COLT'), []);
  const steps = stepsFor(inv({ COLT: own(9) }), roster, 'COLT');
  assert.deepEqual(steps.map((s) => s.kind), ['level', 'gadget', 'sp', 'gear', 'gear', 'hyper']);
  assert.deepEqual(total(steps), { coins: 4675 + 1000 + 2000 + 2000 + 5000, pp: 2330 });
  assert.deepEqual(stepsFor(done, roster, 'SHELLY'), []);
});

test('a plan never spends more than there is, and only fits out brawlers at power 11', () => {
  const mine = inv(Object.fromEntries(roster.map((b, i) => [b.key, own(i % 3 ? 9 : 11)])));
  const rate = ratings(model, roster, maps);
  for (const budget of [{ coins: 900, pp: 0 }, { coins: 5000, pp: 2000 }, { coins: 20000, pp: 5000 }, { coins: 5000, pp: null }]) {
    const p = plan(mine, roster, rate, [], budget);
    const spent = total(p.buys);
    assert.ok(spent.coins <= budget.coins);
    if (budget.pp !== null) assert.ok(spent.pp <= budget.pp);
    const levelled = new Set<string>();
    for (const s of p.buys) {
      if (s.kind === 'level') levelled.add(s.brawler);
      else assert.ok(mine.brawlers[s.brawler].power === 11 || levelled.has(s.brawler), `${s.brawler} ${s.label}`);
    }
  }
  assert.equal(plan(mine, roster, rate, [], { coins: 900, pp: 0 }).buys.length, 0);
  assert.ok(plan(mine, roster, rate, [], { coins: 900, pp: 0 }).goal);
});

test('answers that need the account say so and link to it', () => {
  for (const q of ['내 계정 분석해줘', '다음 만렙 누구부터?', '코인 5000으로 뭐 할까?', '트로피 올리는 법', '하이퍼차지 누구부터 사?'])
    assert.ok(ask(q).blocks.some((b) => b.kind === 'link' && b.href === '#profile'), q);
  // General questions work without one.
  for (const q of ['콜트 어때?', '콜트 카운터', '요즘 누가 강해?', '만렙까지 얼마 들어?', '하이스트 추천']) assert.ok(!ask(q).blocks.some((b) => b.kind === 'link'), q);
});

test('every suggested question is understood, in both languages', () => {
  const mine = inv(Object.fromEntries(roster.slice(0, 80).map((b, i) => [b.key, own(i % 3 ? 9 : 11)])));
  const record: PlayedGame[] = Array.from({ length: 40 }, (_, i) => ({ t: Date.now() - i * 1e6, type: 'soloRanked', mode: i % 2 ? 'heist' : 'gemGrab', map: maps[0], brawler: roster[(i % 4) * 3].key, win: i % 3 ? 1 : -1, change: 0 }));
  for (const lang of ['ko', 'en'] as const) {
    setLang(lang);
    for (const account of [null, mine]) {
      const seen = new Set<string>();
      let queue = [lang === 'ko' ? '안녕' : 'hello'];
      for (let round = 0; round < 4; round++) {
        const next: string[] = [];
        for (const q of queue) {
          if (seen.has(q)) continue;
          seen.add(q);
          assert.notEqual(read(q).intent, 'unknown', q);
          const r = ask(q, { inventory: account, record: account ? record : [] });
          assert.ok(r.blocks.length > 0 && r.next.length > 0, q);
          assert.doesNotMatch(words(r), /undefined|NaN|null|\[object/, q);
          if (lang === 'en') assert.doesNotMatch(words(r), /[가-힣]/, q);
          next.push(...r.next);
        }
        queue = next;
      }
      assert.ok(seen.size > 15);
    }
  }
  setLang('ko');
});

test('what it has no data about it does not answer', () => {
  assert.match(words(ask('쇼다운 뭐가 좋아')), /여섯 모드/);
  assert.match(words(ask('오늘 날씨 어때')), /아는 게 없어요/);
  assert.match(words(ask('코인 어떻게 모아')), /정확히 몰라요/);
});

test('with few matches behind it, advice says so', () => {
  const thin = { ...world, model: new MetaModel({ ...stats, matches: 900 }, roster, bundle.calibration.alpha) };
  const q = (text: string) => words(answer(thin, { q: text, inventory: null, mains: [], record: [] }));
  assert.match(q('요즘 누가 강해?'), /900판뿐/);
  assert.doesNotMatch(q('만렙까지 얼마 들어?'), /900판뿐/);
  assert.doesNotMatch(words(ask('요즘 누가 강해?')), /판뿐/);
});

const battle = (time: string, brawler: string, over: object) => ({
  battleTime: time,
  event: { mode: 'heist', map: 'Safe Zone' },
  battle: { type: 'soloRanked', result: 'victory', teams: [[{ tag: '#ME', brawler: { name: brawler } }, { tag: '#X', brawler: { name: 'COLT' } }], [{ tag: '#Y', brawler: { name: 'BULL' } }]], ...over },
});
test('own games are read from the battle log, each once, and friendlies left out', () => {
  const log = { items: [battle('20261226T101500.000Z', 'Shelly', {}), battle('20261226T101000.000Z', 'Nita', { result: 'defeat' }), battle('20261226T100000.000Z', 'Nita', { type: 'friendly' })] };
  const games = gamesFromBattles(log, 'me');
  assert.deepEqual(games.map((g) => [g.brawler, g.win, g.mode]), [['SHELLY', 1, 'heist'], ['NITA', -1, 'heist']]);
  const later = gamesFromBattles({ items: [battle('20261226T110000.000Z', 'Shelly', {}), ...log.items] }, '#ME');
  const all = mergeGames(games, later);
  assert.equal(all.length, 3);
  assert.ok(all[0].t > all[1].t);
  assert.deepEqual(gamesFromBattles({ items: null }, 'me'), []);
  assert.deepEqual(gamesFromBattles(null, 'me'), []);
});

test('a few lucky games do not make a best brawler', () => {
  const g = (n: number, wins: number): PlayedGame[] => Array.from({ length: n }, (_, i) => ({ t: i + 1, type: 'ranked', mode: 'heist', map: '', brawler: 'A', win: i < wins ? 1 : -1, change: 0 }));
  assert.ok(settled(tally(g(30, 21))) > settled(tally(g(3, 3))));
});

test('Dapty names the same strongest brawlers, in the same order, as the meta tab', () => {
  for (const [q, ctx] of [['요즘 누가 강해?', { map: null, mode: null }], ['하이스트 추천', { map: null, mode: 'heist' }]] as const) {
    const block = ask(q).blocks.find((b) => b.kind === 'brawlers');
    assert.ok(block?.kind === 'brawlers', q);
    assert.deepEqual(block.rows.map((r) => r.brawler), tierList(model, roster, ctx).filter((r) => r.sample >= 30).slice(0, block.rows.length).map((r) => r.brawler), q);
  }
});
