/** The player's own collection, kept on this device only. */
import type { Inventory, OwnedBrawler } from '../../../shared/engine/inventory.ts';
import { forgetTalk } from './dapty.ts';
import type { Party } from './party.ts';
import { mergeGames, type PlayedGame } from '../../../shared/dapty/record.ts';

const KEY = 'draftlab.inventory';
const TAG_KEY = 'draftlab.tag';

export function loadInventory(): Inventory | null {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Inventory | null;
    return x && typeof x.brawlers === 'object' ? x : null;
  } catch {
    return null;
  }
}
export function saveInventory(inv: Inventory | null) {
  if (inv) localStorage.setItem(KEY, JSON.stringify(inv));
  else localStorage.removeItem(KEY);
}
export const loadTag = () => localStorage.getItem(TAG_KEY) ?? '';
export const saveTag = (tag: string) => localStorage.setItem(TAG_KEY, tag);

/**
 * Every account loaded from its tag on this device, with its friends, so switching back is one tap and works
 * offline. Newest use first; nothing leaves the device.
 */
export interface SavedAccount {
  inv: Inventory;
  party: Party | null;
  used: number;
}
const ACCOUNTS_KEY = 'draftlab.accounts';
const MAX_ACCOUNTS = 8;
export function loadAccounts(): SavedAccount[] {
  try {
    const x = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) ?? '[]') as SavedAccount[];
    return Array.isArray(x) ? x.filter((a) => a?.inv?.tag && typeof a.inv.brawlers === 'object') : [];
  } catch {
    return [];
  }
}
function saveAccounts(xs: SavedAccount[]) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(xs.slice(0, MAX_ACCOUNTS)));
  } catch {
    /* storage full: the list is only a shortcut */
  }
}
/** Keeps the account in use, with its friends, at the top of the list. */
export function rememberAccount(inv: Inventory, party: Party | null) {
  if (!inv.tag) return;
  saveAccounts([{ inv, party, used: Date.now() }, ...loadAccounts().filter((a) => a.inv.tag !== inv.tag)]);
}
export function forgetAccount(tag: string) {
  saveAccounts(loadAccounts().filter((a) => a.inv.tag !== tag));
  localStorage.removeItem(GAMES_KEY + tag);
  forgetTalk(tag);
}

/** An account's own recent games, added to each time its battle log is read. Kept on this device only. */
const GAMES_KEY = 'draftlab.games.';
export function loadGames(tag: string): PlayedGame[] {
  if (!tag) return [];
  try {
    const x = JSON.parse(localStorage.getItem(GAMES_KEY + tag) ?? '[]') as PlayedGame[];
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
}
export function addGames(tag: string, fresh: PlayedGame[]) {
  if (!tag || !fresh.length) return;
  try {
    localStorage.setItem(GAMES_KEY + tag, JSON.stringify(mergeGames(loadGames(tag), fresh)));
  } catch {
    /* storage full: the games already kept stay */
  }
}

/** A brawler with everything, for people who mark their collection by hand. */
export const complete = (ab: { sp: string[]; gadget: string[]; gear: string[]; hyper: string[] }): OwnedBrawler => ({
  power: 11,
  sp: [...ab.sp],
  gadget: [...ab.gadget],
  gear: [...ab.gear],
  hyper: ab.hyper.length > 0,
  buffies: { gadget: true, sp: true, hyper: true },
  trophies: 0,
});
