import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySnapshot, type Board, byHand, EMPTY, looksNew, type Snapshot, steps } from '../../client/src/lib/board.ts';

const maps = [{ name: 'Safe Zone', mode: 'heist', games: 1 }, { name: 'Shooting Star', mode: 'bounty', games: 1 }];
const snap = (p: Partial<Snapshot>): Snapshot => ({ hits: [], wishes: [null, null, null], map: null, firstPick: null, mySeat: null, lockedPicks: 0, lockedBans: 0, bansOver: false, still: false, ...p });
const put = (key: string, kind: 'ally' | 'enemy' | 'bans', i: number) => ({ kind, i, key });

test('the screen fills map, mode, order, seat and picks', () => {
  const b = applySnapshot(EMPTY, snap({ map: 'Safe Zone', firstPick: 'enemy', mySeat: 2, lockedPicks: 1, hits: [put('COLT', 'enemy', 0)] }), maps);
  assert.deepEqual([b.map, b.mode, b.firstPick, b.mySeat, b.phase, b.enemy[0]], ['Safe Zone', 'heist', 'enemy', 2, 'pick', 'COLT']);
  assert.equal(applySnapshot(b, snap({ map: 'Safe Zone', firstPick: 'enemy', mySeat: 2, lockedPicks: 1, hits: [put('COLT', 'enemy', 0)] }), maps), b, 'an unchanged frame keeps the same object');
});

test('a hand correction survives the same reading but not a new one', () => {
  let b = applySnapshot(EMPTY, snap({ lockedPicks: 1, hits: [put('COLT', 'ally', 0)] }), maps);
  b = byHand(b, (x) => ({ ...x, ally: ['BULL', null, null] }));
  b = applySnapshot(b, snap({ lockedPicks: 1, hits: [put('COLT', 'ally', 0)] }), maps);
  assert.equal(b.ally[0], 'BULL');
  b = applySnapshot(b, snap({ lockedPicks: 1, hits: [put('SHELLY', 'ally', 0)] }), maps);
  assert.equal(b.ally[0], 'SHELLY');
});

test('a try-out pick on an empty slot is replaced by the real one', () => {
  let b = byHand(EMPTY, (x) => ({ ...x, ally: ['BULL', null, null] }));
  b = applySnapshot(b, snap({ lockedPicks: 1, hits: [put('COLT', 'ally', 0)] }), maps);
  assert.equal(b.ally[0], 'COLT');
});

test('one brawler read on two cards moves nothing', () => {
  let b = applySnapshot(EMPTY, snap({ lockedPicks: 1, hits: [put('COLT', 'ally', 0)] }), maps);
  b = applySnapshot(b, snap({ lockedPicks: 2, hits: [put('COLT', 'ally', 0), put('COLT', 'enemy', 1)] }), maps);
  assert.deepEqual([b.ally[0], b.enemy[1]], ['COLT', null]);
});

test('a new match is told apart from the one on the board', () => {
  const b: Board = applySnapshot(EMPTY, snap({ map: 'Safe Zone', lockedPicks: 2, lockedBans: 6, bansOver: true, hits: [put('COLT', 'ally', 0), put('BULL', 'enemy', 0), put('MORTIS', 'bans', 0)] }), maps);
  assert.ok(looksNew(b, snap({ map: 'Safe Zone' })), 'empty slots');
  assert.ok(looksNew(b, snap({ map: 'Shooting Star', lockedPicks: 2 })), 'another map');
  assert.ok(looksNew(b, snap({ map: 'Safe Zone', lockedPicks: 2, hits: [put('JESSIE', 'ally', 0), put('NITA', 'enemy', 0)] })), 'other picks');
  assert.ok(!looksNew(b, snap({ map: 'Safe Zone', lockedPicks: 1 })), 'a covered tick is not a new match');
  assert.ok(!looksNew(b, snap({ lockedPicks: 0 })), 'nothing is decided without the map title');
  assert.ok(!looksNew(EMPTY, snap({ map: 'Safe Zone' })), 'an empty board has nothing to clear');
  const manual = byHand(EMPTY, (x) => ({ ...x, ally: ['BULL', null, null] }));
  assert.ok(!looksNew(manual, snap({ map: 'Safe Zone' })), 'try-out picks alone do not count');
});

test('both open picks of a shared turn are current', () => {
  const b: Board = { ...EMPTY, phase: 'pick', firstPick: 'enemy', enemy: ['COLT', null, null], ally: [null, 'BULL', null] };
  assert.deepEqual(steps(b).now, [2]);
  assert.deepEqual(steps({ ...b, ally: [null, null, null] }).now, [2, 3]);
  assert.deepEqual(steps({ ...EMPTY, phase: 'ban' }).now, []);
});
