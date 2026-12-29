/** The talks with Dapty, kept on this device only: a list of them per account and language. */
import { useCallback, useSyncExternalStore } from 'react';
import { addTurn, type Book, cutAt, drop, newChat, pin, readBook, rename, trim, type Turn } from '../../../shared/dapty/chats.ts';
import { getLang, LANGS } from '../../../shared/i18n.ts';

export type { Chat, Turn } from '../../../shared/dapty/chats.ts';

const key = (tag: string) => `draftlab.dapty.${tag || 'me'}.${getLang()}`;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const books = new Map<string, Book>();
const listeners = new Set<() => void>();

export function getBook(tag: string): Book {
  const k = key(tag);
  let b = books.get(k);
  if (!b) {
    let stored: unknown = null;
    try {
      stored = JSON.parse(localStorage.getItem(k) ?? 'null');
    } catch {
      /* unreadable: starts empty */
    }
    books.set(k, (b = readBook(stored, newId(), Date.now())));
  }
  return b;
}

function put(tag: string, b: Book) {
  books.set(key(tag), b);
  // With the storage full the oldest talks make room; when even that is not enough, the talk is only on screen.
  for (let keep = b.chats.length; keep > 0; keep = Math.floor(keep / 2)) {
    try {
      localStorage.setItem(key(tag), JSON.stringify(trim(b, keep)));
      break;
    } catch {
      /* try with fewer */
    }
  }
  listeners.forEach((f) => f());
}

export const chats = {
  /** Opens an empty talk and gives its id. */
  fresh(tag: string): string {
    const b = newChat(getBook(tag), newId(), Date.now());
    put(tag, b);
    return b.now;
  },
  show: (tag: string, id: string) => put(tag, { ...getBook(tag), now: id }),
  add: (tag: string, id: string, turn: Turn) => put(tag, addTurn(getBook(tag), id, turn, Date.now())),
  cut: (tag: string, id: string, i: number) => put(tag, cutAt(getBook(tag), id, i)),
  rename: (tag: string, id: string, title: string) => put(tag, rename(getBook(tag), id, title)),
  pin: (tag: string, id: string) => put(tag, pin(getBook(tag), id)),
  /** Deletes a talk and gives back the way to undo it. */
  drop(tag: string, id: string): () => void {
    const chat = getBook(tag).chats.find((c) => c.id === id);
    put(tag, drop(getBook(tag), id, newId(), Date.now()));
    return () => {
      const b = getBook(tag);
      if (chat && !b.chats.some((c) => c.id === id)) put(tag, { now: id, chats: [chat, ...b.chats] });
    };
  },
  dropAll: (tag: string) => put(tag, readBook(null, newId(), Date.now())),
};

export function useBook(tag: string): Book {
  return useSyncExternalStore(
    useCallback((f: () => void) => {
      listeners.add(f);
      // Another tab of the browser wrote: what is in memory here is old.
      const other = (e: StorageEvent) => {
        if (!e.key?.startsWith('draftlab.dapty.')) return;
        books.clear();
        f();
      };
      window.addEventListener('storage', other);
      return () => {
        listeners.delete(f);
        window.removeEventListener('storage', other);
      };
    }, []),
    () => getBook(tag),
  );
}
/** Every talk of an account that is taken off this device. */
export function forgetTalk(tag: string) {
  for (const { id } of LANGS) {
    const k = `draftlab.dapty.${tag || 'me'}.${id}`;
    localStorage.removeItem(k);
    books.delete(k);
  }
  listeners.forEach((f) => f());
}

/** The address that opens the chat with a question already asked; `typed` when it is in the player's own words. */
export const askHref = (q: string, typed = false) => `#dapty?q=${encodeURIComponent(q)}${typed ? '&me' : ''}`;

/** Copies text, also where the page may not write to the clipboard directly (inside the phone app). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const back = document.activeElement as HTMLElement | null;
    const box = document.createElement('textarea');
    box.value = text;
    box.style.cssText = 'position:fixed;opacity:0';
    document.body.append(box);
    box.readOnly = true;
    box.focus();
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    back?.focus();
    return done;
  }
}
