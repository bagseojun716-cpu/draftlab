import assert from 'node:assert/strict';
import { test } from 'node:test';
import { battleTime, matesFromBattles, PARTY_MS } from '../../shared/engine/party.ts';
import { addFriend, EMPTY_PARTY, mergeMates, toggleFriend } from '../../client/src/lib/party.ts';

const me = { tag: '#ME0', name: 'me' };
const p = (tag: string, name = tag) => ({ tag: `#${tag}`, name });
const at = (ms: number) => {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}T${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}.000Z`;
};
const NOW = Date.UTC(2026, 11, 2, 9, 0, 0);
const battle = (type: string, mine: object[], ago: number, result = 'victory') => ({
  battleTime: at(NOW - ago),
  battle: { type, result, teams: [[me, ...mine], [p('X1'), p('X2'), p('X3')]] },
});

test('battle times are read as UTC', () => {
  assert.equal(battleTime('20261202T085229.000Z'), Date.UTC(2026, 11, 2, 8, 52, 29));
  assert.equal(battleTime('nonsense'), 0);
});

test('friends come from team ranked, strangers from solo ranked do not', () => {
  const log = {
    items: [
      battle('teamRanked', [p('F1', 'Ann'), p('F2', 'Bo')], 10 * 60_000),
      battle('soloRanked', [p('R1'), p('R2')], 60 * 60_000),
      battle('ranked', [p('F1', 'Ann'), p('R3')], 2 * 3600_000, 'defeat'),
      battle('ranked', [p('F3', 'Cy'), p('R4')], 3 * 3600_000),
      battle('ranked', [p('F3', 'Cy'), p('R5')], 4 * 3600_000),
    ],
  };
  const m = matesFromBattles(log, '#me0', NOW);
  assert.deepEqual(
    m.mates.map((x) => [x.tag, x.games, x.teamRanked]),
    [
      ['F1', 2, 1],
      ['F2', 1, 1],
      ['F3', 2, 0],
    ],
  );
  // The last team ranked game was ten minutes ago: that party is still together.
  assert.deepEqual(m.party, ['F1', 'F2']);
  assert.equal(matesFromBattles(log, 'ME0', NOW + PARTY_MS).party.length, 0);
});

test('a new team ranked game decides the party, choices by hand stay otherwise', () => {
  const first = matesFromBattles({ items: [battle('teamRanked', [p('F1'), p('F2')], 5 * 60_000)] }, 'ME0', NOW);
  let party = mergeMates(EMPTY_PARTY, first, NOW);
  assert.deepEqual(party.friends.filter((f) => f.on).map((f) => f.tag), ['F1', 'F2']);
  party = toggleFriend(party, 'F2');
  // The same battle log again: the player's choice is kept.
  party = mergeMates(party, first, NOW + 60_000);
  assert.deepEqual(party.friends.filter((f) => f.on).map((f) => f.tag), ['F1']);
  // At most two friends are in a party with the player.
  party = addFriend(party, '#2PP0')!;
  party = toggleFriend(party, 'F2');
  assert.equal(party.friends.filter((f) => f.on).length, 2);
  assert.equal(addFriend(party, 'not a tag'), null);
});
