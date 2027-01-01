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
  /** The mode in the title; read apart from the map name, so it may be there without one. */
  mode?: string | null;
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
  /** What the screen last said, per field: "ally-0", "map", "mode", "first", "seat"… */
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

/** Is this brawler on another card of ours than before? Then two teammates have swapped: it is still the same match. */
const swapped = (b: Board, h: LocalHit) => h.kind === 'ally' && b.ally.some((_, j) => j !== h.i && b.read[slotId('ally', j)] === h.key);

/** Teammates swapped their brawlers: what was read and corrected goes along with the brawler. */
function followSwaps(b: Board, hits: LocalHit[]): Board {
  let n = b;
  for (const h of hits) {
    if (h.kind !== 'ally' || n.ally[h.i] === h.key) continue;
    const here = slotId('ally', h.i);
    const j = n.ally.findIndex((_, x) => x !== h.i && n.read[slotId('ally', x)] === h.key);
    // Still read on its old card as well: one of the two is misread.
    if (j < 0 || !n.read[here] || n.read[here] === h.key || hits.some((x) => x.kind === 'ally' && x.i === j && x.key === h.key)) continue;
    const there = slotId('ally', j);
    const turn = (r: Record<string, string>) => {
      const { [here]: a, [there]: c, ...rest } = r;
      return { ...rest, ...(c ? { [here]: c } : {}), ...(a ? { [there]: a } : {}) };
    };
    n = { ...n, ally: n.ally.map((x, i) => (i === h.i ? n.ally[j] : i === j ? n.ally[h.i] : x)), read: turn(n.read), rejected: turn(n.rejected) };
  }
  return n;
}

/** The player now plays this brawler of ours: a swap with the teammate who had it, or simply the player's seat when that was unknown. */
export function playAs(b: Board, key: string): Board {
  const j = b.ally.indexOf(key);
  const me = b.mySeat;
  if (j < 0 || j === me) return b;
  if (me === null) return { ...b, mySeat: j };
  return { ...b, ally: b.ally.map((x, i) => (i === me ? key : i === j ? b.ally[me] : x)) };
}

/** The title names another map or another mode than it did for this board. */
const otherTitle = (b: Board, s: { map?: string | null; mode?: string | null }) =>
  (!!s.map && !!b.read.map && s.map !== b.read.map) || (!!s.mode && !!b.read.mode && s.mode !== b.read.mode);

/** The board of the previous match is on screen while a new draft shows: empty slots, another map, other picks. */
export function looksNew(b: Board, s: Snapshot): boolean {
  const picks = readPicks(b);
  const bans = readBans(b);
  if (picks + bans === 0) return false;
  if (otherTitle(b, s)) return true;
  if (s.map && s.lockedPicks === 0 && (picks > 0 || s.lockedBans < bans)) return true;
  const clash = s.hits.filter((h) => h.kind !== 'bans' && b.read[slotId(h.kind, h.i)] && b.read[slotId(h.kind, h.i)] !== h.key && !swapped(b, h));
  return clash.length >= 2;
}

export function applySnapshot(was: Board, s: Snapshot, maps: MapInfo[]): Board {
  const b = followSwaps(was, s.hits);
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
  // The mode alone already narrows the advice while the map name cannot be read.
  put('mode', s.mode ?? null, (mode) => {
    if (!n.map) n.mode = mode;
  });
  put('first', s.firstPick, (v) => (n.firstPick = v as Side));
  put('seat', s.mySeat === null ? null : String(s.mySeat), (v) => (n.mySeat = Number(v)));
  const a = compact(n.ally).length;
  const e = compact(n.enemy).length;
  if (!n.read.first) n.firstPick = inferFirstPick(a, e) ?? n.firstPick;
  n.phase = a + e > 0 || s.lockedPicks > 0 || s.bansOver ? 'pick' : 'ban';
  return JSON.stringify(n) === JSON.stringify(was) ? was : n;
}

// ---------- one match after another ----------
/** Gone for less than this, the draft screen was only covered (a popup, an emote). */
const AWAY_MS = 3000;
/** Back within this time and in the same mode, a map chosen by hand is still the right one. */
const HAND_MAP_MS = 20_000;
/** Gone for this long, whatever is on the board is an old match, also what was put in by hand. */
const LONG_MS = 45_000;
/** How long the screen must keep saying "another match" before the board is given up. */
const HOLD_MS = 1500;
/** The same when the map title cannot be read, or right after the last pick, when the preparation screen comes. */
const HOLD_LONG_MS = 3500;
const PREP_MS = 25_000;

/** Which match the screen shows. The board of the last one never stays because a new one is hard to read. */
export interface Track {
  board: Board;
  /** The board being read anew while it is open whether this is still the same match. */
  draft: Board;
  /** back: the draft screen was away and has come back. clash: it says something else than the board. */
  doubt: 'back' | 'clash' | null;
  since: number;
  /** When the draft screen went away; null while it shows, 0 = never seen since the start. */
  goneAt: number | null;
  /** How long it was away before it came back last. */
  away?: number;
  /** When the sixth pick came in, for the preparation screen after it. */
  fullAt: number;
  /** The window over the game: nothing on its board is older than the screen, so what was put in by hand goes too. */
  overGame: boolean;
}
export const startTrack = (board: Board, overGame = false): Track => ({ board, draft: EMPTY, doubt: null, since: 0, goneAt: 0, fullAt: 0, overGame });

/** The draft screen is not showing. */
export const screenGone = (t: Track, now: number): Track => (t.goneAt === null ? { ...t, goneAt: now } : t);

/** One frame of the draft screen. `old` is the board that was given up for a new match. */
export function follow(track: Track, s: Snapshot, maps: MapInfo[], now: number): { track: Track; old: Board | null } {
  const t = { ...track };
  const b = t.board;
  const full = pickCount(b) === 6;
  if (!full) t.fullAt = 0;
  // A board that was already full when the reading began, or came back full, is not a preparation screen.
  else if (!t.fullAt && !t.doubt && t.goneAt === null) t.fullAt = now;
  const keep = () => ({ track: { ...t, board: applySnapshot(b, s, maps), draft: EMPTY, doubt: null }, old: null });
  if (s.still) {
    t.goneAt = null;
    return looksNew(b, s) ? { track: { ...t, board: applySnapshot(EMPTY, s, maps), draft: EMPTY, doubt: null, fullAt: 0 }, old: b } : keep();
  }

  const picks = readPicks(b);
  const said = picks + readBans(b) + Number(!!b.read.map);
  const byHand = !!b.map || pickCount(b) > 0 || compact(b.bans).length > 0;
  const prep = t.fullAt > 0 && now - t.fullAt < PREP_MS;
  if (t.goneAt !== null) {
    const away = now - t.goneAt;
    t.away = t.goneAt > 0 ? away : Infinity;
    if (away >= AWAY_MS && (said > 0 || (byHand && (t.overGame || (t.goneAt > 0 && away >= LONG_MS))))) {
      t.doubt = 'back';
      t.since = now;
      t.draft = EMPTY;
    }
    t.goneAt = null;
  }
  if (!t.doubt) {
    const other = otherTitle(b, s);
    if (!(prep ? other : looksNew(b, s) || (picks > 0 && s.lockedPicks === 0))) return keep();
    t.doubt = 'clash';
    t.since = now;
    t.draft = EMPTY;
  }

  t.draft = applySnapshot(t.draft, s, maps);
  const held = now - t.since;
  const d = t.draft;
  const other = otherTitle(b, d.read);
  const both = Object.keys(d.read).filter((k) => /^(ally|enemy|bans)-/.test(k) && b.read[k]);
  const ours = [0, 1, 2].map((i) => b.read[slotId('ally', i)]);
  const agree = both.filter((k) => d.read[k] === b.read[k] || (k.startsWith('ally-') && ours.includes(d.read[k]))).length;
  const wrong = both.length - agree;
  const slots = picks + readBans(b);
  // A covered ✓ may hide one pick, but not all of them.
  const allThere = s.lockedPicks >= picks - 1 && (picks === 0 || s.lockedPicks > 0) && s.lockedBans >= readBans(b) - 1;
  // Only the map to go by: brawlers put in by hand may be from the match before.
  const onlyMap = d.read.map === b.read.map && !(t.doubt === 'back' && t.overGame && pickCount(b) + compact(b.bans).length > 0);
  const same = !other && wrong === 0 && said > 0 && allThere && agree >= Math.min(2, slots) && (slots > 0 || onlyMap);
  if (same) return keep();
  if (t.doubt === 'clash' && !other && !looksNew(b, s) && (picks === 0 || s.lockedPicks > 0)) return keep();
  const need = other ? (t.doubt === 'back' ? 0 : HOLD_MS / 2) : prep || !d.read.map ? HOLD_LONG_MS : HOLD_MS;
  if (held < need) return { track: t, old: null };
  // The player chose the map because its name cannot be read: a short look elsewhere must not take it away.
  const handMap = t.doubt === 'back' && (t.away ?? Infinity) < HAND_MAP_MS && !d.map && !!b.map && b.map !== b.read.map && !!d.read.mode && b.mode === d.read.mode && !other;
  return { track: { ...t, board: handMap ? { ...d, map: b.map, mode: b.mode } : d, draft: EMPTY, doubt: null, fullAt: 0 }, old: b };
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
