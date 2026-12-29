import './tmpdb.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import type { DaptyWorld } from '../../shared/dapty/answer.ts';
import { converse, explain, GroqError, type GroqTalk, tryKey } from '../../shared/dapty/groq.ts';
import { TalkError } from '../../shared/dapty/talk.ts';
import { brief, runTool, TOOLS } from '../../shared/dapty/tools.ts';
import { type Bundle, unpackAbilities, unpackRoster, unpackStats } from '../../shared/engine/bundle.ts';
import { provideFacts } from '../../shared/engine/facts.ts';
import type { Inventory } from '../../shared/engine/inventory.ts';
import { MetaModel } from '../../shared/engine/model.ts';
import { setLang } from '../../shared/i18n.ts';

const bundle = JSON.parse(fs.readFileSync(new URL('../../client/public/data/meta.json', import.meta.url), 'utf8')) as Bundle;
const roster = unpackRoster(bundle);
const stats = unpackStats(bundle);
const maps = [...stats.mapMatches].filter(([, n]) => n >= 300).map(([m]) => m);
const world: DaptyWorld = { model: new MetaModel(stats, roster, bundle.calibration.alpha), top: null, roster, maps, windowDays: 21 };
const inventory: Inventory = {
  tag: '2PQRLYV8',
  name: 'SecretName',
  t: 0,
  brawlers: Object.fromEntries(roster.map((b, i) => [b.key, { power: i < 13 ? 11 : 9, sp: [], gadget: [], gear: [], hyper: false, buffies: { gadget: false, sp: false, hyper: false }, trophies: 400 + i }])),
};

before(() => {
  setLang('ko');
  provideFacts({ site: () => new Map(), abilities: (k) => unpackAbilities(bundle, k), buffies: () => true, top: () => null });
});
after(() => setLang('ko'));

// ---------- a stand-in for the API ----------
const stream = (chunks: unknown[], size = 7) => {
  const bytes = new TextEncoder().encode(`${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n`);
  // Cut anywhere, in the middle of a letter too.
  return new Response(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size));
        c.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
};
const delta = (d: object) => ({ choices: [{ index: 0, delta: d, finish_reason: null }] });
const words = (text: string) => () => stream([delta({ role: 'assistant' }), ...(text.match(/[\s\S]{1,4}/g) ?? []).map((content) => delta({ content })), { choices: [{ delta: {}, finish_reason: 'stop' }], x_groq: { usage: {} } }]);
const looks = (...calls: [string, string][]) => () => stream([delta({ tool_calls: calls.map(([name, args], index) => ({ index, id: `c${index}`, type: 'function', function: { name, arguments: args } })) })]);
const refuse = (status: number, message: string, more: object = {}, headers: Record<string, string> = {}) => () => new Response(JSON.stringify({ error: { message, type: 'x', ...more } }), { status, headers });
const MINUTE = 'Rate limit reached for model `openai/gpt-oss-120b` in organization `org_x` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 6100, Requested 3900. Please try again in 14.9s.';
const DAY = 'Rate limit reached for model `openai/gpt-oss-120b` in organization `org_x` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s.';

interface Body {
  model: string;
  messages: { role: string; content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; tool_call_id?: string }[];
  tools: { type: string; function: { name: string; parameters: unknown } }[];
  [k: string]: unknown;
}
function talk(answers: (() => Response)[], more: Partial<GroqTalk> = {}) {
  const sent: { url: string; headers: Headers; body: Body }[] = [];
  const pauses: number[] = [];
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) as Body });
    return answers[Math.min(sent.length, answers.length) - 1]();
  }) as typeof globalThis.fetch;
  const said = converse({
    key: 'gsk_test',
    model: 'openai/gpt-oss-120b',
    system: brief(world, { inventory, mains: [] }),
    past: [],
    q: '다음에 누구 키워?',
    run: (tool, input) => Promise.resolve(runTool(world, { tool, input, inventory, mains: [], record: [] })),
    fetch,
    pause: async (s) => void pauses.push(s),
    ...more,
  });
  said.catch(() => {});
  return { sent, pauses, said };
}

test('Groq looks things up, then answers', async () => {
  const seen: string[] = [];
  const { sent, said } = talk([looks(['account', '{"view":"next_to_max"}']), words('**콜트**부터 키우세요.')], { past: [{ q: '', a: '어서 오세요' }, { q: '안녕', a: '반가워요.' }], onText: (x) => seen.push(x) });
  const r = await said;
  assert.equal(r.text, '**콜트**부터 키우세요.');
  assert.equal(seen.at(-1), r.text);
  assert.ok(seen.every((x) => !x.includes('\ufffd')));
  assert.equal(r.looked.length, 1);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(sent[0].headers.get('authorization'), 'Bearer gsk_test');
  assert.deepEqual(sent[0].body.tools.map((x) => x.function.name), TOOLS.map((x) => x.name));
  assert.deepEqual(sent[0].body.messages.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
  // The second round repeats the first one unchanged and adds to it.
  assert.deepEqual(sent[1].body.messages.slice(0, 4), sent[0].body.messages);
  const [call, result] = sent[1].body.messages.slice(4);
  assert.equal(call.tool_calls![0].id, 'c0');
  assert.equal(result.tool_call_id, 'c0');
  assert.match(result.content!, /파워/);
  const all = JSON.stringify(sent.map((s) => s.body));
  assert.ok(!all.includes(inventory.name) && !all.includes(inventory.tag));
});

test('a call that arrives in pieces is put together', async () => {
  const pieces = () => stream([delta({ tool_calls: [{ index: 0, id: 'z', function: { name: 'strong_brawlers', arguments: '' } }] }), delta({ tool_calls: [{ index: 0, function: { arguments: '{"mode":' } }] }), delta({ tool_calls: [{ index: 0, function: { arguments: '"heist"}' } }] })]);
  const { sent, said } = talk([pieces, words('네.')]);
  await said;
  assert.deepEqual(sent[1].body.messages.at(-2)!.tool_calls, [{ id: 'z', type: 'function', function: { name: 'strong_brawlers', arguments: '{"mode":"heist"}' } }]);
  assert.match(sent[1].body.messages.at(-1)!.content!, /하이스트/);
});

test('little enough is sent for the free plan', async () => {
  const past = Array.from({ length: 12 }, (_, i) => ({ q: `질문 ${i}`, a: '가'.repeat(3000) }));
  const { sent, said } = talk([looks(['my_brawlers', '{"limit":110}']), looks(['my_brawlers', 'not json']), words('네.')], { past });
  await said;
  const [, ...m] = sent[2].body.messages;
  assert.equal(m.filter((x) => x.role === 'user').length, 5);
  assert.ok(m.every((x) => (x.content ?? '').length < 2400));
  assert.match(m.find((x) => x.role === 'tool')!.content!, /cut here/);
});

test('waits when the minute is used up, and goes on', async () => {
  const told: number[] = [];
  const { sent, pauses, said } = talk([looks(['account', '{"view":"review"}']), refuse(429, MINUTE, { code: 'rate_limit_exceeded' }), words('네.')], { onWait: (s) => told.push(s) });
  assert.equal((await said).text, '네.');
  assert.deepEqual(pauses, [16]);
  assert.deepEqual(told, [16]);
  assert.deepEqual(sent[2].body, sent[1].body);
});

test('does not wait for tomorrow, nor for ever', async () => {
  const day = talk([refuse(429, DAY)]);
  await assert.rejects(day.said, (e) => e instanceof GroqError && e.daily && /오늘/.test(explain(e)));
  assert.equal(day.sent.length, 1);
  const always = talk([refuse(429, MINUTE)]);
  await assert.rejects(always.said, (e) => e instanceof GroqError && /1분/.test(explain(e)));
  assert.equal(always.sent.length, 5);
  assert.ok(always.pauses.reduce((a, b) => a + b, 0) <= 90);
  for (const [say, want] of [['Please try again in 1m2.5s.', 64], ['Please try again in 250ms.', 2], ['Slow down', 21], ['Please try again in 2m.', 121]] as const) assert.equal(new GroqError(429, { message: say }).wait, want, say);
  assert.equal(new GroqError(429, { message: 'x' }, '7').wait, 8);
});

test('a slip of the model is tried again; too much at once is sent without the earlier talk', async () => {
  const slip = refuse(400, 'Failed to call a function.', { code: 'tool_use_failed', failed_generation: '<x>' });
  const a = talk([slip, words('네.')]);
  assert.equal((await a.said).text, '네.');
  const b = talk([refuse(413, 'Request too large', { code: 'rate_limit_exceeded' }), words('네.')], { past: [{ q: '안녕', a: '반가워요.' }] });
  assert.equal((await b.said).text, '네.');
  assert.deepEqual(b.sent[1].body.messages.map((m) => m.role), ['system', 'user']);
  await assert.rejects(talk([refuse(413, 'Request too large')]).said, (e) => e instanceof GroqError && /짧게/.test(explain(e)));
});

test('stops looking things up at some point, and never shows an empty answer', async () => {
  const again = talk([looks(['my_games', '{}'])]);
  await assert.rejects(again.said, (e) => e instanceof TalkError && e.trouble === 'long');
  assert.equal(again.sent.length, 5);
  assert.match(again.sent[4].body.messages.at(-1)!.content!, /last look-up/);
  await assert.rejects(talk([words('')]).said, (e) => e instanceof TalkError);
});

test('tables and odd spaces become plain lines', async () => {
  const { said } = talk([words('콜트\u202f1위예요.\n\n| 브롤러 | 승률 |\n|---|---:|\n| 콜트 | 52% |\n| 비‑비 | 50% |\n끝【1†x】')]);
  assert.equal((await said).text, '콜트 1위예요.\n\n- 콜트, 52%\n- 비-비, 50%\n끝');
});

test('says in plain words what went wrong with Groq', async () => {
  const cases: [() => Response, RegExp][] = [
    [refuse(401, 'Invalid API Key', { code: 'invalid_api_key' }), /키가 맞지 않아요/],
    [refuse(403, 'Access denied. Please check your network settings.'), /VPN/],
    [refuse(404, 'The model does not exist', { code: 'model_not_found' }), /모델/],
    [refuse(503, 'Service unavailable'), /붐벼요/],
    [refuse(400, 'messages: wrong'), /\(400\)/],
    [() => stream([delta({ content: '음' }), { error: { message: 'broke', status_code: 500 } }]), /붐벼요/],
    [() => { throw new TypeError('Failed to fetch'); }, /연결하지 못했어요/],
  ];
  for (const [answer, want] of cases) {
    const e = await talk([answer]).said.then(() => assert.fail('must not answer'), (x: unknown) => x);
    assert.ok(e instanceof GroqError);
    assert.match(explain(e), want);
  }
});

test('Groq can be stopped, while it writes and while it waits', async () => {
  const c = new AbortController();
  await assert.rejects(talk([words('아주 긴 답이에요. 정말 길어요.')], { signal: c.signal, onText: () => c.abort() }).said, (e) => (e as Error).name === 'AbortError');
  const w = new AbortController();
  await assert.rejects(talk([refuse(429, MINUTE)], { signal: w.signal, pause: undefined, onWait: () => setTimeout(() => w.abort(), 5) }).said, (e) => (e as Error).name === 'AbortError');
});

test('a key is checked before it is kept', async () => {
  const ok = (async () => new Response('{"data":[{"id":"openai/gpt-oss-20b"}]}')) as unknown as typeof fetch;
  assert.deepEqual(await tryKey('gsk_x', ok), ['openai/gpt-oss-20b']);
  await assert.rejects(tryKey('gsk_x', (async () => refuse(401, 'Invalid API Key')()) as unknown as typeof fetch), (e) => e instanceof GroqError && e.status === 401);
});
