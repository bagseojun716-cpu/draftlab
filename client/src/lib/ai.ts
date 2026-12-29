/**
 * Free conversation with Dapty on the player's own Groq key. The key is kept in this browser (or inside the phone app)
 * and sent to Groq only; without one Dapty's built-in answers do all the work.
 */
import { useSyncExternalStore } from 'react';
import { greeting } from '../../../shared/dapty/answer.ts';
import type { PlayedGame } from '../../../shared/dapty/record.ts';
import { converse, explain, GroqError, tryKey } from '../../../shared/dapty/groq.ts';
import { GROQ_MODELS, type GroqModel } from '../../../shared/dapty/models.ts';
import { type Talk, TalkError, talkTrouble } from '../../../shared/dapty/talk.ts';
import { plain, replyOf } from '../../../shared/dapty/tools.ts';
import type { DaptyReply, Topic } from '../../../shared/dapty/types.ts';
import type { Inventory } from '../../../shared/engine/inventory.ts';
import { t } from '../../../shared/i18n.ts';
import type { Brawler } from '../../../shared/types.ts';
import { api } from './api.ts';
import type { Turn } from '../../../shared/dapty/chats.ts';
import { native } from './native.ts';

export const KEY_PAGE = 'https://console.groq.com/keys';

export interface Ai {
  on: boolean;
  key: string;
  /** The player has said that they are 18 or older, which Groq asks of whoever holds a key. */
  adult: boolean;
  model: GroqModel;
  /** Answers today; the free plan counts by the day. */
  today: { day: string; answers: number };
}
const STORE = 'draftlab.ai';
const thisDay = () => new Date().toLocaleDateString('sv');
const none = (): Ai => ({ on: false, key: '', adult: false, model: GROQ_MODELS[0].id, today: { day: thisDay(), answers: 0 } });

function read(): Ai {
  const empty = none();
  try {
    const x = JSON.parse(localStorage.getItem(STORE) ?? 'null') as (Partial<Ai> & { keys?: { groq?: string }; models?: { groq?: string } }) | null;
    if (!x) return empty;
    // `keys` and `models` are from the days with a choice of services; only what belongs to Groq is taken over.
    const key = String(x.key ?? x.keys?.groq ?? '');
    const model = x.model ?? x.models?.groq;
    const mine: Ai = { key, adult: !!x.adult, on: !!x.on && !!x.adult && !!key, model: GROQ_MODELS.find((m) => m.id === model)?.id ?? empty.model, today: x.today?.day === thisDay() ? x.today : empty.today };
    if (x.keys) localStorage.setItem(STORE, JSON.stringify(mine));
    return mine;
  } catch {
    return empty;
  }
}
let now = read();
const listeners = new Set<() => void>();
export const getAi = () => now;
export function setAi(patch: Partial<Ai>) {
  now = { ...now, ...patch };
  localStorage.setItem(STORE, JSON.stringify(now));
  listeners.forEach((f) => f());
}
export const forgetKey = () => setAi({ key: '', on: false });
export const useAi = () =>
  useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, getAi);

/** Whatever went wrong, as a sentence; `stopped` when the player pressed stop. */
export function troubleOf(e: unknown): { text: string; stopped: boolean } {
  if (e instanceof GroqError) return { text: explain(e), stopped: false };
  if (e instanceof TalkError) return { text: talkTrouble(e), stopped: false };
  if (e instanceof Error && e.name === 'AbortError') return { text: '', stopped: true };
  return { text: t('AI 대화에 문제가 생겼어요.', 'Something went wrong with the AI chat.'), stopped: false };
}

/** The key inside whatever was copied: people copy a space, a quote or a whole line along with it. */
export const findKey = (text: string): string | null => /gsk_[A-Za-z0-9]{20,}/.exec(text)?.[0] ?? null;

/** What was last copied, or null when this browser does not hand it over and the player has to paste by hand. */
export async function copied(): Promise<string | null> {
  try {
    const n = native();
    if (n) return n.clipboard ? n.clipboard() : null;
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

/** Keeps the key once Groq has accepted it, and turns the chat on. */
export async function saveKey(key: string) {
  const usable = await tryKey(key);
  const model = GROQ_MODELS.find((m) => m.id === now.model && usable.includes(m.id)) ?? GROQ_MODELS.find((m) => usable.includes(m.id));
  if (!model) throw new GroqError(404);
  setAi({ key, model: model.id, adult: true, on: true });
}

export interface Question extends Pick<Talk, 'q' | 'onText' | 'onLook' | 'onWait' | 'signal'> {
  turns: Turn[];
  topic: Topic | null;
  inventory: Inventory | null;
  mains: string[];
  record: PlayedGame[];
  roster: Brawler[];
  name: (k: string) => string;
}

export async function askAi(o: Question): Promise<DaptyReply> {
  const { inventory, mains, record } = o;
  const { key, model } = now;
  const { text: system } = await api.daptyBrief({ inventory, mains });
  // The player's name is on their screen only: it is taken out of the greeting before the talk is sent.
  const nameless = (s: string) => (inventory?.name ? s.replace(greeting(inventory.name), greeting()) : s);
  const said = await converse({
    key,
    model,
    system,
    past: o.turns.map((x) => ({ q: x.q, a: nameless(plain(x.reply.blocks, o.name)) })),
    q: o.q,
    run: (tool, input) => api.daptyTool({ tool, input, inventory, mains, record }),
    onText: o.onText,
    onLook: o.onLook,
    onWait: o.onWait,
    signal: o.signal,
  });
  setAi({ today: { day: thisDay(), answers: (now.today.day === thisDay() ? now.today.answers : 0) + 1 } });
  return replyOf(said.text, o, said.looked);
}
