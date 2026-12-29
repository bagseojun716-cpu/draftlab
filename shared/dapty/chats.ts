/** The player's talks with Dapty: several of them, each with a name, kept on the device. Pure, so it can be tested. */
import type { DaptyReply } from './types.ts';

export interface Turn {
  /** What the player asked; empty for Dapty's opening words. */
  q: string;
  reply: DaptyReply;
  /** In the player's own words, not one of the ready questions. */
  typed?: boolean;
  at?: number;
}
export interface Chat {
  id: string;
  /** The name the player gave it; without one the first question stands for it. */
  title?: string;
  /** Last written in. */
  at: number;
  pin?: boolean;
  turns: Turn[];
}
export interface Book {
  /** The talk that is open. */
  now: string;
  chats: Chat[];
}

export const KEEP_CHATS = 40;
export const KEEP_TURNS = 40;
const TITLE = 60;

export const asked = (c: Chat) => c.turns.some((x) => x.q);
export const titleOf = (c: Chat): string => c.title || (c.turns.find((x) => x.q)?.q.replace(/\s+/g, ' ').trim().slice(0, TITLE) ?? '');
export const open = (b: Book): Chat => b.chats.find((c) => c.id === b.now) ?? b.chats[0];

const good = (x: unknown): x is Turn => {
  const m = x as Turn | null;
  return typeof m?.q === 'string' && Array.isArray(m.reply?.blocks) && Array.isArray(m.reply?.next);
};

/** What was stored, made safe. A bare list of turns is the one talk there was before there could be several. */
export function readBook(stored: unknown, id: string, at: number): Book {
  if (Array.isArray(stored)) {
    const turns = stored.filter(good);
    return { now: id, chats: [{ id, at, turns }] };
  }
  const b = stored as Partial<Book> | null;
  const chats = (Array.isArray(b?.chats) ? b.chats : [])
    .filter((c) => typeof c?.id === 'string' && Array.isArray(c.turns))
    .map((c): Chat => ({ id: c.id, at: Number(c.at) || at, turns: c.turns.filter(good), ...(typeof c.title === 'string' && c.title && { title: c.title }), ...(c.pin && { pin: true }) }));
  if (!chats.length) return { now: id, chats: [{ id, at, turns: [] }] };
  return { now: chats.some((c) => c.id === b?.now) ? b!.now! : chats[0].id, chats };
}

/** Opens an empty talk. One that is empty already is used again, so pressing twice does not pile them up. */
export function newChat(b: Book, id: string, at: number): Book {
  const empty = b.chats.find((c) => !asked(c) && !c.title);
  if (empty) return { ...b, now: empty.id };
  return trim({ now: id, chats: [{ id, at, turns: [] }, ...b.chats] });
}

const change = (b: Book, id: string, f: (c: Chat) => Chat): Book => ({ ...b, chats: b.chats.map((c) => (c.id === id ? f(c) : c)) });

export const addTurn = (b: Book, id: string, turn: Turn, at: number): Book => trim(change(b, id, (c) => ({ ...c, at, turns: [...c.turns, { ...turn, at }].slice(-KEEP_TURNS) })));
/** Takes back everything from this turn on: it is asked again, or in other words. */
export const cutAt = (b: Book, id: string, i: number): Book => change(b, id, (c) => ({ ...c, turns: c.turns.slice(0, i) }));
export const rename = (b: Book, id: string, title: string): Book => change(b, id, ({ title: _, ...c }) => (title.trim() ? { ...c, title: title.trim().slice(0, TITLE) } : c));
export const pin = (b: Book, id: string): Book => change(b, id, ({ pin: was, ...c }) => (was ? c : { ...c, pin: true }));

export function drop(b: Book, id: string, fresh: string, at: number): Book {
  const chats = b.chats.filter((c) => c.id !== id);
  if (!chats.some(asked) && b.now === id) return { now: fresh, chats: [{ id: fresh, at, turns: [] }, ...chats.filter(asked)] };
  return { now: b.now === id ? listed(chats)[0].id : b.now, chats };
}

/** The oldest talks go first when there are too many; pinned ones and the open one stay. */
export function trim(b: Book, keep = KEEP_CHATS): Book {
  if (b.chats.length <= keep) return b;
  const out = new Set(
    b.chats
      .filter((c) => !c.pin && c.id !== b.now)
      .sort((x, y) => x.at - y.at)
      .slice(0, b.chats.length - keep)
      .map((c) => c.id),
  );
  return { ...b, chats: b.chats.filter((c) => !out.has(c.id)) };
}

/** The talks for the list: pinned ones first, then the latest; only those with a question in them. */
export const listed = (chats: Chat[]): Chat[] => chats.filter(asked).sort((x, y) => Number(!!y.pin) - Number(!!x.pin) || y.at - x.at);

/** Finds talks by their name or by what was said in them. `plain` gives a reply as text. */
export function search(chats: Chat[], q: string, plain: (r: DaptyReply) => string): Chat[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return chats;
  return chats.filter((c) => {
    const text = [titleOf(c), ...c.turns.flatMap((x) => [x.q, plain(x.reply)])].join('\n').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** A whole talk as text, to paste elsewhere. */
export const asText = (c: Chat, me: string, dapty: string, plain: (r: DaptyReply) => string): string =>
  c.turns
    .filter((x) => x.q)
    .map((x) => `${me}: ${x.q}\n${dapty}: ${plain(x.reply)}`)
    .join('\n\n');
