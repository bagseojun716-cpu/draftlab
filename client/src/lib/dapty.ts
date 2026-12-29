/** The talk with Dapty, kept on this device only: one per account and language, the last messages of it. */
import type { DaptyReply } from '../../../shared/dapty/types.ts';
import { getLang, LANGS } from '../../../shared/i18n.ts';

export interface Turn {
  /** What the player asked; empty for Dapty's opening words. */
  q: string;
  reply: DaptyReply;
}
const KEEP = 20;
const key = (tag: string, lang: string = getLang()) => `draftlab.dapty.${tag || 'me'}.${lang}`;

export function loadTalk(tag: string): Turn[] {
  try {
    const x = JSON.parse(localStorage.getItem(key(tag)) ?? '[]') as Turn[];
    return Array.isArray(x) ? x.filter((m) => typeof m?.q === 'string' && Array.isArray(m.reply?.blocks) && Array.isArray(m.reply?.next)) : [];
  } catch {
    return [];
  }
}
export function saveTalk(tag: string, turns: Turn[]) {
  try {
    localStorage.setItem(key(tag), JSON.stringify(turns.slice(-KEEP)));
  } catch {
    /* storage full: the talk is only on screen then */
  }
}
export function forgetTalk(tag: string) {
  for (const { id } of LANGS) localStorage.removeItem(key(tag, id));
}

/** The address that opens the chat with a question already asked; `typed` when it is in the player's own words. */
export const askHref = (q: string, typed = false) => `#dapty?q=${encodeURIComponent(q)}${typed ? '&me' : ''}`;
