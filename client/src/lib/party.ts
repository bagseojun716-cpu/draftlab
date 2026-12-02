/**
 * Friends the player plays team ranked with, kept on this device. They are found in the player's battle
 * log (the official API has no friends list); their own collections are read like the player's, so a
 * friend's turn gets advice for what that friend owns.
 */
import type { Inventory } from '../../../shared/engine/inventory.ts';
import { cleanTag } from '../../../shared/engine/inventory.ts';
import type { Mates } from '../../../shared/engine/party.ts';

export interface Friend {
  tag: string;
  name: string;
  /** Games on the player's team in the recent battle log, and how many were team ranked. */
  games: number;
  teamRanked: number;
  last: number;
  /** In the party right now: their collection counts on their turns. */
  on: boolean;
  /** Added by hand rather than found in the battle log. */
  byHand?: boolean;
  inv: Inventory | null;
}
export interface Party {
  friends: Friend[];
  /** When the battle log was last read. */
  t: number;
  /** The latest team ranked game, which decides who is in the party right now. */
  partyAt: number | null;
}

const KEY = 'draftlab.party';
export const EMPTY_PARTY: Party = { friends: [], t: 0, partyAt: null };

export function loadParty(): Party {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Party | null;
    return x && Array.isArray(x.friends) ? { ...EMPTY_PARTY, ...x } : EMPTY_PARTY;
  } catch {
    return EMPTY_PARTY;
  }
}
export const saveParty = (p: Party) => localStorage.setItem(KEY, JSON.stringify(p));

/** At most three are in a party with the player. */
const MAX_ON = 2;

/** New battle-log results on top of what is kept: hand-made choices stay, a fresh team ranked game decides who is on. */
export function mergeMates(p: Party, m: Mates, now = Date.now()): Party {
  const old = new Map(p.friends.map((f) => [f.tag, f]));
  const fresh = m.partyAt !== null && m.partyAt !== p.partyAt && m.party.length > 0;
  const found: Friend[] = m.mates.map((x) => {
    const o = old.get(x.tag);
    return { tag: x.tag, name: x.name || o?.name || '', games: x.games, teamRanked: x.teamRanked, last: x.last, on: fresh ? m.party.includes(x.tag) : (o?.on ?? false), byHand: o?.byHand, inv: o?.inv ?? null };
  });
  const kept = p.friends.filter((f) => !found.some((x) => x.tag === f.tag) && f.byHand).map((f) => (fresh ? { ...f, on: false } : f));
  const friends = [...found, ...kept].slice(0, 20);
  return { friends: limitOn(friends), t: now, partyAt: m.partyAt ?? p.partyAt };
}

const limitOn = (fs: Friend[]) => {
  let n = 0;
  return fs.map((f) => (f.on && n++ >= MAX_ON ? { ...f, on: false } : f));
};

export function toggleFriend(p: Party, tag: string): Party {
  const friends = p.friends.map((f) => (f.tag === tag ? { ...f, on: !f.on } : f));
  const on = friends.filter((f) => f.on);
  // Turning on a third switches off the one turned on longest ago (the first in the list).
  if (on.length > MAX_ON) {
    const drop = on.find((f) => f.tag !== tag)!;
    return { ...p, friends: friends.map((f) => (f.tag === drop.tag ? { ...f, on: false } : f)) };
  }
  return { ...p, friends };
}

export function addFriend(p: Party, raw: string): Party | null {
  const tag = cleanTag(raw);
  if (!tag) return null;
  if (p.friends.some((f) => f.tag === tag)) return p;
  return { ...p, friends: limitOn([{ tag, name: '', games: 0, teamRanked: 0, last: 0, on: true, byHand: true, inv: null }, ...p.friends]) };
}

export const removeFriend = (p: Party, tag: string): Party => ({ ...p, friends: p.friends.filter((f) => f.tag !== tag) });

export const setFriendInv = (p: Party, tag: string, inv: Inventory): Party => ({
  ...p,
  friends: p.friends.map((f) => (f.tag === tag ? { ...f, inv, name: inv.name || f.name } : f)),
});

export const friendsOn = (p: Party) => p.friends.filter((f) => f.on);
