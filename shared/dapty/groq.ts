/**
 * The free talk with Dapty on Groq's free plan, with the player's own key. The page calls the API itself, so the key and
 * the talk go from this device to Groq and nowhere else. The free plan allows few tokens a minute, so little is
 * sent, and when the minute is used up the talk waits and goes on.
 */
import { t } from '../i18n.ts';
import type { GroqModel } from './models.ts';
import { LAST_LOOK, type Said, type Talk, TalkError, talkTrouble } from './talk.ts';
import { TOOLS, type ToolReply } from './tools.ts';

const BASE = 'https://api.groq.com/openai/v1';
/** Rounds of looking things up before an answer is due; these models look up one thing at a time. */
const ROUNDS = 4;
/** Room for the thinking and the answer together. */
const MAX_TOKENS = 1500;
/** Of the earlier talk and of one look-up, no more than this is sent. */
const PAST_TURNS = 4;
const PAST_CHARS = 500;
const RESULT_CHARS = 2200;
/** Seconds one answer may spend waiting for the limit in all, and how often it tries again. */
const PATIENCE = 90;
const TRIES = 4;
/** An answer that takes longer than this is given up. */
const SLOW_MS = 90_000;

interface Call {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
type Message = { role: 'system' | 'user'; content: string } | { role: 'assistant'; content: string | null; tool_calls?: Call[] } | { role: 'tool'; tool_call_id: string; content: string };
interface Fault {
  message?: string;
  code?: string;
  failed_generation?: string;
  status_code?: number;
}

/** Turned down by Groq; status 0 when it was not reached at all. */
export class GroqError extends Error {
  constructor(
    readonly status: number,
    readonly fault: Fault = {},
    private readonly after: string | null = null,
  ) {
    super(fault.message ?? `Groq ${status}`);
  }
  /** The limit of the day, which no short wait helps. */
  get daily() {
    return this.status === 429 && /per day|\((?:RPD|TPD)\)/i.test(this.message);
  }
  /** The model wrote a call that does not fit the tool. Asked again, it mostly gets it right. */
  get slip() {
    return this.status === 400 && (this.fault.code === 'tool_use_failed' || this.fault.failed_generation !== undefined);
  }
  /** Seconds until it is worth trying again; null when it is not. */
  get wait(): number | null {
    if (this.status === 498 || this.status >= 500) return 3;
    if (this.status !== 429 || this.daily) return null;
    // The header is not open to web pages, so the sentence is read too: "Please try again in 1m7.66s."
    const said = /try again in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i.exec(this.message);
    const read = said ? Number(said[1] ?? 0) * 3600 + Number(said[2] ?? 0) * 60 + Number(said[3] ?? 0) / (said[4] === 'ms' ? 1000 : 1) : 0;
    return Math.ceil(Number(this.after) || read || 20) + 1;
  }
}

export interface GroqTalk extends Talk {
  key: string;
  model: GroqModel;
  fetch?: typeof globalThis.fetch;
  pause?: (seconds: number, signal?: AbortSignal) => Promise<void>;
}

const sleep = (seconds: number, signal?: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const off = () => {
      clearTimeout(id);
      fail(signal!.reason);
    };
    const id = setTimeout(() => {
      signal?.removeEventListener('abort', off);
      done();
    }, seconds * 1000);
    signal?.addEventListener('abort', off, { once: true });
  });

export async function converse(o: GroqTalk): Promise<Said> {
  let past = o.past
    .filter((x) => x.q.trim() && x.a.trim())
    .slice(-PAST_TURNS)
    .flatMap(({ q, a }): Message[] => [{ role: 'user', content: q }, { role: 'assistant', content: a.length > PAST_CHARS ? `${a.slice(0, PAST_CHARS)}…` : a }]);
  const now: Message[] = [{ role: 'user', content: o.q }];
  const looked: ToolReply[] = [];
  let tries = 0;
  let waited = 0;

  const next = async () => {
    for (;;) {
      try {
        // The brief and the tools come first and never change, so what Groq has read before does not count again.
        return await say(o, [{ role: 'system', content: o.system }, ...past, ...now]);
      } catch (e) {
        if (!(e instanceof GroqError) || ++tries > TRIES) throw e;
        o.onText?.('');
        if (e.status === 413 && past.length) {
          past = [];
          continue;
        }
        if (e.slip) continue;
        const s = e.wait;
        if (s === null || waited + s > PATIENCE) throw e;
        waited += s;
        if (e.status === 429) o.onWait?.(s);
        await (o.pause ?? sleep)(s, o.signal);
        o.signal?.throwIfAborted();
      }
    }
  };

  for (let round = 1; ; round++) {
    const { text, calls } = await next();
    if (!calls.length) {
      if (!text) throw new TalkError('long');
      return { text, looked };
    }
    if (round > ROUNDS) throw new TalkError('long');
    // What came before the answer is not part of it.
    if (text) o.onText?.('');
    o.onLook?.();
    const asked = calls.map((c) => ({ ...c, input: read(c.function.arguments) }));
    now.push({ role: 'assistant', content: text || null, tool_calls: asked.map(({ input, ...c }) => ({ ...c, function: { name: c.function.name, arguments: JSON.stringify(input ?? {}) } })) });
    for (const c of asked) {
      const r = await o.run(c.function.name, c.input ?? {});
      looked.push(r);
      now.push({ role: 'tool', tool_call_id: c.id, content: short(r.text) || '-' });
    }
    o.signal?.throwIfAborted();
    if (round === ROUNDS) now.push({ role: 'user', content: LAST_LOOK });
  }
}

/** One request: the words as they come, and the look-ups asked for. */
async function say(o: GroqTalk, messages: Message[]): Promise<{ text: string; calls: Call[] }> {
  o.signal?.throwIfAborted();
  const abort = new AbortController();
  const stop = () => abort.abort();
  o.signal?.addEventListener('abort', stop, { once: true });
  const slow = setTimeout(stop, SLOW_MS);
  try {
    const res = await (o.fetch ?? fetch)(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${o.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: o.model,
        messages,
        tools: TOOLS.map(({ name, description, input_schema }) => ({ type: 'function', function: { name, description, parameters: input_schema } })),
        max_completion_tokens: MAX_TOKENS,
        reasoning_effort: 'low',
        include_reasoning: false,
        temperature: 0.6,
        stream: true,
      }),
      signal: abort.signal,
    });
    if (!res.ok) throw await turnedDown(res);
    let raw = '';
    const calls: Call[] = [];
    for await (const data of events(res)) {
      o.signal?.throwIfAborted();
      const x = JSON.parse(data) as { error?: Fault; choices?: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[] };
      if (x.error) throw new GroqError(x.error.status_code ?? 500, x.error);
      const delta = x.choices?.[0]?.delta;
      for (const c of delta?.tool_calls ?? []) {
        const call = (calls[c.index ?? calls.length] ??= { id: '', type: 'function', function: { name: '', arguments: '' } });
        if (c.id) call.id = c.id;
        if (c.function?.name) call.function.name = c.function.name;
        call.function.arguments += c.function?.arguments ?? '';
      }
      if (delta?.content) {
        raw += delta.content;
        o.onText?.(tidy(raw));
      }
    }
    o.signal?.throwIfAborted();
    return { text: tidy(raw).trim(), calls: calls.filter(Boolean) };
  } catch (e) {
    o.signal?.throwIfAborted();
    throw e instanceof GroqError ? e : new GroqError(0, { message: (e as Error)?.message });
  } finally {
    clearTimeout(slow);
    o.signal?.removeEventListener('abort', stop);
  }
}

/** The data lines of a stream of server-sent events. */
async function* events(res: Response): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      const lines = (rest + (done ? '\n' : decoder.decode(value, { stream: true }))).split('\n');
      rest = lines.pop()!;
      for (const line of lines) {
        const data = line.startsWith('data:') ? line.slice(5).trim() : '';
        if (data === '[DONE]') return;
        if (data) yield data;
      }
      if (done) return;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function turnedDown(res: Response) {
  const body = (await res.json().catch(() => null)) as { error?: Fault } | null;
  return new GroqError(res.status, body?.error ?? {}, res.headers.get('retry-after'));
}

function read(json: string): unknown {
  try {
    return JSON.parse(json || '{}');
  } catch {
    return null;
  }
}

function short(text: string): string {
  if (text.length <= RESULT_CHARS) return text;
  const cut = text.lastIndexOf('\n', RESULT_CHARS);
  const kept = text.slice(0, cut > 0 ? cut : RESULT_CHARS);
  return `${kept}\n(cut here for length; ask for less at once to see the rest)`;
}

/** These models like tables and special spaces and hyphens, which the chat does not show well. */
function tidy(text: string): string {
  const rule = (s: string | undefined) => s !== undefined && /^\s*\|[\s|:-]+$/.test(s) && s.includes('-');
  return text
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/【[^】]*】/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .split('\n')
    .filter((line, i, all) => !rule(line) && !(line.trim().startsWith('|') && rule(all[i + 1])))
    .map((line) => (/^\s*\|.*\|\s*$/.test(line) ? `- ${line.trim().slice(1, -1).split('|').map((x) => x.trim()).filter(Boolean).join(', ')}` : line))
    .join('\n');
}

/** Asks for the list of models: says whether the key works, and which models it can use. */
export async function tryKey(key: string, ask: typeof globalThis.fetch = fetch): Promise<string[]> {
  let res: Response;
  try {
    res = await ask(`${BASE}/models`, { headers: { authorization: `Bearer ${key}` } });
  } catch (e) {
    throw new GroqError(0, { message: (e as Error)?.message });
  }
  if (!res.ok) throw await turnedDown(res);
  return ((await res.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? [];
}

/** What went wrong, and what to do about it, in the player's language. */
export function explain(e: GroqError | TalkError): string {
  if (e instanceof TalkError) return talkTrouble(e);
  if (e.status === 0) return t('Groq에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.', 'Could not reach Groq. Check your internet connection.');
  if (e.status === 401) return t('Groq API 키가 맞지 않아요. 설정에서 다시 넣어 주세요.', 'The Groq API key was not accepted. Enter it again in Settings.');
  if (e.status === 403) return t('Groq가 이 연결을 막았어요. VPN을 쓰고 있다면 끄고 다시 해 주세요.', 'Groq blocked this connection. If you use a VPN, turn it off and try again.');
  if (e.status === 404) return t('이 키로는 고른 모델을 쓸 수 없어요. 설정에서 다른 모델을 골라 주세요.', 'This key cannot use the chosen model. Pick another one in Settings.');
  if (e.daily) return t('이 모델의 오늘 무료 한도를 다 썼어요. 내일 다시 물어보거나 설정에서 다른 모델을 골라 주세요.', "Today's free limit of this model is used up. Ask again tomorrow or pick another model in Settings.");
  if (e.status === 429) return t('Groq 무료 한도에 닿았어요. 1분쯤 뒤에 다시 물어봐 주세요.', 'You reached the free limit of Groq. Ask again in about a minute.');
  if (e.status === 413) return t('한 번에 보내기에는 내용이 너무 많아요. 조금 더 짧게 물어봐 주세요.', 'That is too much to send at once. Try a shorter question.');
  if (e.wait !== null) return t('Groq가 지금 붐벼요. 잠시 뒤 다시 물어봐 주세요.', 'Groq is busy right now. Please ask again in a moment.');
  return t(`AI 대화에 문제가 생겼어요. (${e.status})`, `Something went wrong with the AI chat. (${e.status})`);
}
