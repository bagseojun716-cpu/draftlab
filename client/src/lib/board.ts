/** The draft board and the rules for filling it from what the screen shows. No React in here. */
import { inferFirstPick, slotNumbers } from '../../../shared/draftOrder.ts';
import type { MapInfo, Side } from '../../../shared/types.ts';

export type Kind = 'bans' | 'ally' | 'enemy';
export interface LocalHit {
  kind: Kind;
  i: number;
  key: string;
}

/** Everything one draft frame says. Slots are only listed once they are final and stable. */
export interface Snapshot {
  hits: LocalHit[];
  /** Teammates' "wants to play" picks, by card. */
  wishes: (string | null)[];
  map: string | null;
  firstPick: Side | null;
  mySeat: number | null;
  /** Number of picks showing ✓ and bans showing ⊘ in this frame, recognised or not. */
  lockedPicks: number;
  lockedBans: number;
  /** Enemy bans are only revealed once the ban phase is over. */
  bansOver: boolean;
  /** Pasted or opened screenshots are taken as they are, live frames need to agree twice. */
  still: boolean;
}

export interface Board {
  mode: string | null;
  map: string | null;
  phase: 'ban' | 'pick';
  firstPick: Side;
  bans: (string | null)[];
  ally: (string | null)[];
  enemy: (string | null)[];
  mySeat: number | null;
  /** Which friend sits in each of our seats, when the player said so (tags; null = not said). */
  owners: (string | null)[];
  /** What the screen last said, per field: "ally-0", "map", "first", "seat"… */
  read: Record<string, string>;
  /** Screen readings the user has corrected by hand; they are not written again. */
  rejected: Record<string, string>;
}

export const EMPTY: Board = {
  mode: null,
  map: null,
  phase: 'ban',
  firstPick: 'ally',
  bans: Array(6).fill(null),
  ally: Array(3).fill(null),
  enemy: Array(3).fill(null),
  mySeat: null,
  owners: [null, null, null],
  read: {},
  rejected: {},
};
export const KINDS: Kind[] = ['bans', 'ally', 'enemy'];
export const slotId = (kind: Kind, i: number) => `${kind}-${i}`;
export const compact = (xs: (string | null)[]) => xs.filter((x): x is string => !!x);
export const pickCount = (b: Board) => compact(b.ally).length + compact(b.enemy).length;
const readPicks = (b: Board) => Object.keys(b.read).filter((k) => k.startsWith('ally-') || k.startsWith('enemy-')).length;
const readBans = (b: Board) => Object.keys(b.read).filter((k) => k.startsWith('bans-')).length;

/** The board of the previous match is on screen while a new draft shows: empty slots, another map, other picks. */
export function looksNew(b: Board, s: Snapshot): boolean {
  const picks = readPicks(b);
  const bans = readBans(b);
  if (picks + bans === 0) return false;
  if (s.map && b.read.map && s.map !== b.read.map) return true;
  if (s.map && s.lockedPicks === 0 && (picks > 0 || s.lockedBans < bans)) return true;
  const clash = s.hits.filter((h) => h.kind !== 'bans' && b.read[slotId(h.kind, h.i)] && b.read[slotId(h.kind, h.i)] !== h.key);
  return clash.length >= 2;
}

export function applySnapshot(b: Board, s: Snapshot, maps: MapInfo[]): Board {
  const n: Board = { ...b, bans: [...b.bans], ally: [...b.ally], enemy: [...b.enemy], read: { ...b.read } };
  const put = (id: string, value: string | null, set: (v: string) => void) => {
    if (!value) return;
    n.read[id] = value;
    if (n.rejected[id] !== value) set(value);
  };
  const seen = new Map<string, number>();
  for (const h of s.hits) if (h.kind !== 'bans') seen.set(h.key, (seen.get(h.key) ?? 0) + 1);
  for (const h of s.hits) {
    // The same brawler cannot be on two cards: one of them is misread, so neither may move it.
    if (h.kind !== 'bans' && seen.get(h.key)! > 1 && b[h.kind][h.i] !== h.key) continue;
    put(slotId(h.kind, h.i), h.key, (key) => {
      if (n[h.kind][h.i] === key) return;
      if (h.kind !== 'bans') {
        n.ally = n.ally.map((x) => (x === key ? null : x));
        n.enemy = n.enemy.map((x) => (x === key ? null : x));
      }
      n[h.kind][h.i] = key;
    });
  }
  put('map', s.map, (name) => {
    n.map = name;
    n.mode = maps.find((m) => m.name === name)?.mode ?? n.mode;
  });
  put('first', s.firstPick, (v) => (n.firstPick = v as Side));
  put('seat', s.mySeat === null ? null : String(s.mySeat), (v) => (n.mySeat = Number(v)));
  const a = compact(n.ally).length;
  const e = compact(n.enemy).length;
  if (!n.read.first) n.firstPick = inferFirstPick(a, e) ?? n.firstPick;
  n.phase = a + e > 0 || s.lockedPicks > 0 || s.bansOver ? 'pick' : 'ban';
  return JSON.stringify(n) === JSON.stringify(b) ? b : n;
}

/** A change made by hand: remember which screen readings it overrules. */
export function byHand(b: Board, change: (b: Board) => Board): Board {
  const n = { ...change(b) };
  const rejected = { ...n.rejected };
  const overrule = (id: string, before: string | null, after: string | null) => {
    if (before === after) return;
    const said = n.read[id];
    if (said && said !== after) rejected[id] = said;
    else delete rejected[id];
  };
  for (const k of KINDS) n[k].forEach((v, i) => overrule(slotId(k, i), b[k][i], v));
  overrule('map', b.map, n.map);
  overrule('first', b.firstPick, n.firstPick);
  overrule('seat', b.mySeat === null ? null : String(b.mySeat), n.mySeat === null ? null : String(n.mySeat));
  return { ...n, rejected };
}

export interface Step {
  n: number;
  side: Side;
  i: number;
  key: string | null;
}
/** Picks 2-3 and 4-5 are made in the same turn. */
export const TURN_OF = [1, 2, 2, 3, 3, 4];

/** The six picks in order, and the pick numbers whose turn it is now. */
export function steps(b: Board): { list: Step[]; now: number[] } {
  const nums = slotNumbers(b.firstPick);
  const list = [1, 2, 3, 4, 5, 6].map((n): Step => {
    const a = nums.ally.indexOf(n);
    const side: Side = a >= 0 ? 'ally' : 'enemy';
    const i = a >= 0 ? a : nums.enemy.indexOf(n);
    return { n, side, i, key: b[side][i] };
  });
  const open = list.filter((s) => !s.key);
  const turn = open.length ? TURN_OF[open[0].n - 1] : null;
  return { list, now: turn === null || b.phase === 'ban' ? [] : open.filter((s) => TURN_OF[s.n - 1] === turn).map((s) => s.n) };
}
