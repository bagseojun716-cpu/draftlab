import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySnapshot, type Board, byHand, EMPTY, follow, looksNew, playAs, screenGone, type Snapshot, startTrack, steps, type Track } from '../../client/src/lib/board.ts';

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

// ---------- one match after another: the connection drops in the draft and ranked is started again ----------
const OLD = { map: 'Safe Zone', firstPick: 'enemy' as const, mySeat: 1, lockedPicks: 3, lockedBans: 6, bansOver: true, hits: [put('COLT', 'enemy', 0), put('BULL', 'ally', 0), put('NITA', 'ally', 1), put('LOU', 'bans', 0), put('GUS', 'bans', 3)] };
/** Feeds frames every 0.4 s; says after how long the old board was given up (null: never). */
function watch(t: Track, frames: Partial<Snapshot>[], from: number) {
  let left: number | null = null;
  frames.forEach((f, i) => {
    const r = follow(t, snap(f), maps, from + i * 400);
    if (r.old && left === null) left = i * 400;
    t = r.track;
  });
  return { t, left };
}
const many = (n: number, f: (i: number) => Partial<Snapshot>) => Array.from({ length: n }, (_, i) => f(i));
/** A draft that has been read for a while, then the screen is away for `away` ms. */
const dropped = (away: number, old: Partial<Snapshot> = OLD, overGame = true) => {
  const { t } = watch(startTrack(EMPTY, overGame), many(5, () => old), 100_000);
  return { t: screenGone(t, 102_000), from: 102_000 + away };
};

test('after a lost connection the next draft is read anew, however soon it starts', () => {
  for (const away of [4000, 12_000, 40_000, 300_000]) {
    const { t, from } = dropped(away);
    const other = watch(t, many(10, () => ({ map: 'Shooting Star' })), from);
    assert.ok(other.left !== null && other.left <= 400, `another map after ${away}: ${other.left}`);
    assert.deepEqual([other.t.board.map, other.t.board.mode, other.t.board.ally, other.t.board.enemy, other.t.board.bans.filter(Boolean), other.t.board.mySeat], ['Shooting Star', 'bounty', [null, null, null], [null, null, null], [], null]);
    const again = watch(t, many(10, () => ({ map: 'Safe Zone' })), from);
    assert.ok(again.left !== null && again.left <= 2000, `the same map again: ${again.left}`);
    assert.deepEqual(again.t.board.ally, [null, null, null]);
  }
});

test('the old map does not stay when the new title flickers or cannot be read', () => {
  const { t, from } = dropped(15_000);
  const flicker = watch(t, many(12, (i) => ({ map: i % 2 ? 'Shooting Star' : null })), from);
  assert.equal(flicker.t.board.map, 'Shooting Star');
  const unread = watch(t, many(14, () => ({})), from);
  assert.ok(unread.left !== null && unread.left <= 4000, String(unread.left));
  assert.deepEqual([unread.t.board.map, unread.t.board.mode], [null, null]);
  // The same without the screen ever having been seen to go away.
  const here = watch(watch(startTrack(EMPTY, true), many(5, () => OLD), 0).t, many(14, (i) => ({ map: i % 2 ? 'Shooting Star' : null })), 2000);
  assert.equal(here.t.board.map, 'Shooting Star');
  assert.deepEqual(here.t.board.enemy, [null, null, null]);
});

test('a drop on the preparation screen does not carry the six picks over', () => {
  const six = { ...OLD, lockedPicks: 6, hits: [...OLD.hits, put('SPIKE', 'ally', 2), put('JESSIE', 'enemy', 1), put('PAM', 'enemy', 2)] };
  const { t, from } = dropped(8000, six);
  assert.equal(watch(t, many(10, () => ({ map: 'Shooting Star' })), from).t.board.ally[0], null);
  assert.equal(watch(t, many(14, () => ({ map: 'Safe Zone' })), from).t.board.ally[0], null);
  // Without a break, what flashes by after the last pick clears nothing.
  const stays = watch(watch(startTrack(EMPTY, true), many(5, () => six), 100_000).t, many(20, () => ({ map: 'Safe Zone' })), 102_000);
  assert.equal(stays.left, null);
});

test('coming back to the same draft keeps it, with the seat and the corrections', () => {
  const { t, from } = dropped(9000);
  const mine = { ...t, board: byHand(t.board, (b) => ({ ...b, ally: ['POCO', 'NITA', null] })) };
  // The seat number is no longer shown once the team has locked.
  const back = watch(mine, many(8, () => ({ ...OLD, mySeat: null })), from);
  assert.equal(back.left, null);
  assert.deepEqual([back.t.doubt, back.t.board.mySeat, back.t.board.ally[0]], [null, 1, 'POCO']);
  // One more pick was made meanwhile, and one ✓ is covered.
  assert.equal(watch(t, many(8, () => ({ ...OLD, lockedPicks: 2, hits: [...OLD.hits, put('SPIKE', 'ally', 2)] })), from).left, null);
  // A popup for a moment is no break at all.
  const popup = dropped(1200);
  assert.equal(follow(popup.t, snap(OLD), maps, popup.from).track.doubt, null);
});

test('a board set up by hand on the PC survives the start of the screen sharing', () => {
  const set = byHand(EMPTY, (b) => ({ ...b, map: 'Safe Zone', mode: 'heist', ally: ['BULL', null, null] }));
  const pc = watch(startTrack(set), many(8, () => ({})), 1e6);
  assert.deepEqual([pc.t.board.map, pc.t.board.ally[0]], ['Safe Zone', 'BULL']);
  // Over the game it is from an earlier match.
  assert.equal(watch(startTrack(set, true), many(14, () => ({})), 1e6).t.board.map, null);
});

// ---------- teammates swap their brawlers ----------
const FULL = { ...OLD, lockedPicks: 6, hits: [...OLD.hits, put('SPIKE', 'ally', 2), put('JESSIE', 'enemy', 1), put('PAM', 'enemy', 2)] };
const swap = (f: typeof FULL, i: number, j: number) => {
  const at = (x: number) => f.hits.find((h) => h.kind === 'ally' && h.i === x)!.key;
  return { ...f, hits: [...f.hits.filter((h) => h.kind !== 'ally' || (h.i !== i && h.i !== j)), put(at(j), 'ally', i), put(at(i), 'ally', j)] };
};

test('a swap between teammates is the same match, and my brawler changes', () => {
  for (const base of [FULL, { ...FULL, lockedPicks: 3, hits: FULL.hits.filter((h) => h.kind !== 'enemy' || h.i === 0) }]) {
    const { t } = watch(startTrack(EMPTY, true), many(5, () => base), 100_000);
    const after = watch(t, many(12, () => swap(base, 1, 2)), 102_000);
    assert.equal(after.left, null);
    assert.deepEqual([after.t.doubt, after.t.board.ally, after.t.board.mySeat, after.t.board.bans[3]], [null, ['BULL', 'SPIKE', 'NITA'], 1, 'GUS']);
  }
});

test('all three swapping in a circle, and a swap seen on one card first', () => {
  const { t } = watch(startTrack(EMPTY, true), many(5, () => FULL), 100_000);
  const circle = watch(t, many(12, () => swap(swap(FULL, 0, 1), 1, 2)), 102_000);
  assert.deepEqual([circle.left, circle.t.board.ally], [null, ['NITA', 'SPIKE', 'BULL']]);
  const half = follow(t, snap({ ...FULL, hits: [put('SPIKE', 'ally', 1)] }), maps, 102_000).track.board;
  assert.deepEqual(half.ally, ['BULL', 'SPIKE', 'NITA']);
});

test('a swap while the draft screen was away keeps the match', () => {
  const { t, from } = dropped(6000, FULL);
  const back = watch(t, many(12, () => swap(FULL, 0, 1)), from);
  assert.deepEqual([back.left, back.t.board.ally], [null, ['NITA', 'BULL', 'SPIKE']]);
});

test('a corrected brawler keeps its correction when it is swapped', () => {
  let b = applySnapshot(EMPTY, snap(FULL), maps);
  b = byHand(b, (x) => ({ ...x, ally: ['POCO', 'NITA', 'SPIKE'] }));
  b = applySnapshot(b, snap(swap(FULL, 0, 1)), maps);
  assert.deepEqual(b.ally, ['NITA', 'POCO', 'SPIKE']);
});

test('a swap said by hand on the preparation screen stays, whatever the draft screen says afterwards', () => {
  const read = applySnapshot(EMPTY, snap(FULL), maps);
  const said = byHand(read, (b) => playAs(b, 'SPIKE'));
  assert.deepEqual([said.ally, said.mySeat], [['BULL', 'SPIKE', 'NITA'], 1]);
  assert.deepEqual(applySnapshot(said, snap(FULL), maps).ally, said.ally, 'the old picture');
  assert.deepEqual(applySnapshot(said, snap(swap(FULL, 1, 2)), maps).ally, said.ally, 'the new picture');
  assert.equal(playAs({ ...read, mySeat: null }, 'SPIKE').mySeat, 2);
  assert.equal(playAs(read, 'NITA'), read);
});

test('both open picks of a shared turn are current', () => {
  const b: Board = { ...EMPTY, phase: 'pick', firstPick: 'enemy', enemy: ['COLT', null, null], ally: [null, 'BULL', null] };
  assert.deepEqual(steps(b).now, [2]);
  assert.deepEqual(steps({ ...b, ally: [null, null, null] }).now, [2, 3]);
  assert.deepEqual(steps({ ...EMPTY, phase: 'ban' }).now, []);
});

// ---------- the mode is read, the map name is not ----------
test('the mode alone is filled in, and a map chosen by hand stays', () => {
  const read = applySnapshot(EMPTY, snap({ mode: 'heist' }), maps);
  assert.deepEqual([read.map, read.mode], [null, 'heist']);
  const chosen = byHand(read, (b) => ({ ...b, map: 'Safe Zone', mode: 'heist' }));
  assert.deepEqual([chosen.map, chosen.mode], ['Safe Zone', 'heist']);
  const later = watch(startTrack(chosen, true), many(14, () => ({ mode: 'heist' })), 100_000);
  assert.equal(applySnapshot(chosen, snap({ mode: 'heist' }), maps).map, 'Safe Zone');
  assert.equal(later.t.board.mode, 'heist');
  // A name that can be read after all is right about its own mode.
  assert.equal(applySnapshot(read, snap({ mode: 'heist', map: 'Safe Zone' }), maps).mode, 'heist');
});

test('a map chosen by hand survives a short look elsewhere, not another mode or a long absence', () => {
  const start = watch(startTrack(EMPTY, true), many(4, () => ({ mode: 'heist' })), 100_000).t;
  const t = { ...start, board: byHand(start.board, (b) => ({ ...b, map: 'Safe Zone', mode: 'heist' })) };
  const back = (away: number, mode: string | null) => watch(screenGone(t, 102_000), many(16, () => ({ mode })), 102_000 + away).t.board;
  assert.equal(back(1500, 'heist').map, 'Safe Zone', 'a popup');
  assert.equal(back(6000, 'heist').map, 'Safe Zone', 'six seconds in the chat');
  assert.deepEqual([back(6000, 'bounty').map, back(6000, 'bounty').mode], [null, 'bounty'], 'another mode is another match');
  assert.equal(back(300_000, 'heist').map, null, 'five minutes later');
  assert.equal(back(6000, null).map, null, 'nothing read at all');
});
