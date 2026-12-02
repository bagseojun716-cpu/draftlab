import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brawlerKeys, gamesOf, proStats } from '../../shared/meta/pro.ts';

const toKey = brawlerKeys(['MR. P', '8-BIT', 'RUFFS', 'LARRY & LAWRIE', 'LOU', 'GENE', 'AMBER', 'RICO', 'CHESTER', 'GUS', 'MELODIE', 'SURGE']);

test('brawler names are read the way Liquipedia writes them', () => {
  assert.equal(toKey('Mr. P'), 'MR. P');
  assert.equal(toKey('8-Bit'), '8-BIT');
  assert.equal(toKey('Colonel Ruffs'), 'RUFFS');
  assert.equal(toKey('Larry & Lawrie'), 'LARRY & LAWRIE');
  assert.equal(toKey('Nobody'), null);
  assert.equal(toKey(42), null);
});

test('picks and bans are found wherever a game keeps them', () => {
  const match = {
    match2id: 'BSC_Final_R1M1',
    date: '2026-11-20 14:00:00',
    tournament: 'Brawl Stars World Finals 2026',
    liquipediatier: 1,
    match2games: [
      // picks in the game's opponents, bans in extradata
      {
        map: 'Hard Rock Mine',
        winner: '1',
        opponents: [{ players: [{ brawler: 'Lou' }, { brawler: 'Gene' }, { brawler: 'Mr. P' }] }, { players: [{ brawler: 'Amber' }, { brawler: 'Rico' }, { brawler: 'Gus' }] }],
        extradata: { t1b1: 'Melodie', t2b1: 'Surge', t2b2: '' },
      },
      // picks in extradata only
      { map: 'Sneaky Fields', winner: 2, extradata: { t1c1: 'Chester', t1c2: 'Lou', t1c3: '8-Bit', t2c1: 'Gene', t2c2: 'Colonel Ruffs', t2c3: 'Amber', team1ban1: 'Rico' } },
      // participants
      { map: 'Gem Fort', winner: '', participants: { '1_1': { brawler: 'Gus' }, '2_1': { character: 'Lou' } } },
      // a game that was not played
      { map: 'Ring of Fire', winner: '' },
    ],
  };
  const g = gamesOf(match, toKey);
  assert.equal(g.length, 3);
  assert.deepEqual(g[0].picks, [
    ['LOU', 'GENE', 'MR. P'],
    ['AMBER', 'RICO', 'GUS'],
  ]);
  assert.deepEqual(g[0].bans, [['MELODIE'], ['SURGE']]);
  assert.equal(g[0].winner, 1);
  assert.equal(g[0].date, '2026-11-20');
  assert.deepEqual(g[1].picks[1], ['GENE', 'RUFFS', 'AMBER']);
  assert.deepEqual(g[1].bans[0], ['RICO']);
  assert.equal(g[1].winner, 2);
  assert.deepEqual(g[2].picks, [['GUS'], ['LOU']]);
  assert.equal(g[2].winner, 0);
  assert.deepEqual(gamesOf(null, toKey), []);

  const s = proStats(g, '2026-01-01', 1);
  assert.equal(s.games, 3);
  assert.equal(s.events, 1);
  assert.deepEqual(s.pick.LOU, [3, 1]);
  assert.deepEqual(s.pick.GENE, [2, 2]);
  assert.equal(s.ban.RICO, 1);
  assert.equal(s.map['Hard Rock Mine'].LOU, 1);
  assert.equal(proStats(g, '2027-01-01').games, 0);
});
