import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addTurn, asText, type Book, cutAt, drop, KEEP_CHATS, KEEP_TURNS, listed, newChat, open, pin, readBook, rename, search, titleOf, trim } from '../../shared/dapty/chats.ts';
import type { DaptyReply } from '../../shared/dapty/types.ts';

const say = (text: string): DaptyReply => ({ blocks: [{ kind: 'lead', text }], next: [], topic: null });
const plain = (r: DaptyReply) => r.blocks.map((b) => ('text' in b ? b.text : '')).join('\n');
const talk = (b: Book, q: string, a: string, at: number) => addTurn(b, b.now, { q, reply: say(a) }, at);

test('the one talk of earlier versions becomes the first of many', () => {
  const b = readBook([{ q: '', reply: say('안녕') }, { q: '콜트 어때?', reply: say('좋아요') }, { q: 3 }], 'a', 5);
  assert.equal(b.chats.length, 1);
  assert.equal(open(b).turns.length, 2);
  assert.equal(titleOf(open(b)), '콜트 어때?');
  // Nothing, or nonsense, gives one empty talk.
  for (const x of [null, 'x', 7, {}, { chats: [{}] }]) assert.deepEqual(readBook(x, 'a', 5), { now: 'a', chats: [{ id: 'a', at: 5, turns: [] }] });
  // What was written comes back the same.
  const c = pin(rename(talk(newChat(b, 'b', 6), 'q', 'r', 7), 'b', ' 내 대화 '), 'b');
  assert.deepEqual(readBook(JSON.parse(JSON.stringify(c)), 'z', 9), c);
});

test('talks are kept apart, and an empty one is used again', () => {
  let b = talk(readBook(null, 'a', 1), '하나', '1', 2);
  b = newChat(b, 'b', 3);
  assert.equal(b.now, 'b');
  assert.equal(newChat(b, 'c', 4).chats.length, 2);
  b = talk(b, '둘', '2', 5);
  assert.deepEqual(listed(b.chats).map(titleOf), ['둘', '하나']);
  assert.deepEqual(listed(pin(b, 'a').chats).map(titleOf), ['하나', '둘']);
  assert.equal(titleOf(open(rename(b, 'b', ''))), '둘');
  assert.deepEqual(cutAt(b, 'b', 0).chats.find((c) => c.id === 'b')!.turns, []);
  assert.deepEqual(search(b.chats, '2', plain).map((c) => c.id), ['b']);
  assert.equal(asText(open(b), '나', '댑티', plain), '나: 둘\n댑티: 2');
});

test('deleting a talk opens the next one, and the last one leaves an empty talk', () => {
  let b = talk(newChat(talk(readBook(null, 'a', 1), '하나', '1', 2), 'b', 3), '둘', '2', 4);
  assert.equal(drop(b, 'a', 'x', 5).now, 'b');
  b = drop(b, 'b', 'x', 5);
  assert.equal(b.now, 'a');
  assert.deepEqual(drop(b, 'a', 'x', 6), { now: 'x', chats: [{ id: 'x', at: 6, turns: [] }] });
});

test('too many talks: the oldest go, pinned and open ones stay', () => {
  let b = readBook(null, 'c0', 0);
  for (let i = 0; i < KEEP_CHATS + 5; i++) {
    b = talk(newChat(b, `c${i}`, i), `q${i}`, 'a', i);
    if (i === 0) b = pin(b, 'c0');
  }
  assert.equal(b.chats.length, KEEP_CHATS);
  assert.ok(b.chats.some((c) => c.id === 'c0'));
  assert.ok(!b.chats.some((c) => c.id === 'c1'));
  assert.equal(open(trim({ ...b, now: 'c6' }, 2)).id, 'c6');
  for (let i = 0; i < KEEP_TURNS + 3; i++) b = talk(b, `n${i}`, 'a', 100);
  assert.equal(open(b).turns.length, KEEP_TURNS);
});
