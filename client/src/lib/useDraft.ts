/** The state of one draft: the board, what the screen says, and the advice for it. */
import { t } from '../../../shared/i18n.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { turnInfo } from '../../../shared/draftOrder.ts';
import type { DraftAnalysis, DraftState } from '../../../shared/types.ts';
import type { Inventory } from '../../../shared/engine/inventory.ts';
import { api } from './api.ts';
import { applySnapshot, type Board, byHand, compact, EMPTY, type Kind, looksNew, pickCount, type Snapshot, steps } from './board.ts';
import { type Friend, friendsOn } from './party.ts';
import { useApp } from './store.tsx';
import { sleep } from './ticker.ts';

export interface Slot {
  kind: Kind;
  i: number;
}
/** Who plays one of our seats: the player, a friend from the party (perhaps only guessed), or nobody known. */
export type Owner = { who: 'me' } | { who: 'friend'; friend: Friend; guessed: boolean } | null;
const BOARD_KEY = 'draftlab.board';
/** How long live frames must agree before the board is cleared for a new match. */
const NEW_FRAMES = 3;
const NEW_MS = 2000;
/** After the last pick comes the preparation screen; nothing read there may clear the board. */
const PREP_MS = 25_000;

export function useDraft() {
  const { maps, mains, inventory, party } = useApp();
  const [board, setBoardRaw] = useState<Board>(() => {
    try {
      return { ...EMPTY, ...JSON.parse(localStorage.getItem(BOARD_KEY) ?? '{}') } as Board;
    } catch {
      return EMPTY;
    }
  });
  const setBoard = useCallback((f: (b: Board) => Board) => {
    setBoardRaw((b) => {
      const n = f(b);
      localStorage.setItem(BOARD_KEY, JSON.stringify(n));
      return n;
    });
  }, []);
  const [analysis, setAnalysis] = useState<DraftAnalysis | null>(null);
  const [err, setErr] = useState('');
  const [retry, setRetry] = useState(0);
  /** true: the draft screen is showing, false: another screen, null: nothing is being watched. */
  const [screen, setScreen] = useState<boolean | null>(null);
  const [wishes, setWishes] = useState<(string | null)[]>([null, null, null]);
  /** The board that was cleared for a new match, so the user can take it back. */
  const [undo, setUndo] = useState<Board | null>(null);
  const [recorded, setRecorded] = useState('');
  const boardRef = useRef(board);
  boardRef.current = board;
  const newFrames = useRef(0);
  const newSince = useRef(0);
  const fullAt = useRef(0);
  /** A change the user made by hand: recognition must not write its old answer back over it. */
  const edit = useCallback((f: (b: Board) => Board) => setBoard((b) => byHand(b, f)), [setBoard]);

  const state: DraftState = useMemo(
    () => ({
      mode: board.mode,
      map: board.map,
      phase: board.phase,
      firstPick: board.firstPick,
      bans: compact(board.bans),
      ally: compact(board.ally),
      enemy: compact(board.enemy),
    }),
    [board],
  );

  // Our seats: the player's, the friends' the player named, and a guess when only one friend is left to place.
  const on = friendsOn(party);
  const ownerOf = (i: number): Owner => {
    if (i === board.mySeat) return { who: 'me' };
    const owners = board.owners ?? [null, null, null];
    const named = owners[i] && party.friends.find((f) => f.tag === owners[i]);
    if (named) return { who: 'friend', friend: named, guessed: false };
    if (board.mySeat === null) return on.length ? null : { who: 'me' };
    const free = [0, 1, 2].filter((s) => s !== board.mySeat && !owners[s]);
    const left = on.filter((f) => !owners.includes(f.tag));
    if (left.length === 1 && free.includes(i)) return { who: 'friend', friend: left[0], guessed: free.length > 1 };
    return null;
  };
  // The seat the pick advice is for: the player's when it is among the seats picking now, else the next of ours.
  const nowSteps = steps(board);
  const pickingNow = nowSteps.list.filter((s) => s.side === 'ally' && !s.key && nowSteps.now.includes(s.n)).map((s) => s.i);
  const nextAlly =
    board.mySeat !== null && pickingNow.includes(board.mySeat) ? board.mySeat : (pickingNow[0] ?? nowSteps.list.find((s) => s.side === 'ally' && !s.key)?.i ?? -1);
  const turnOwner: Owner = nextAlly >= 0 ? ownerOf(nextAlly) : null;
  const mine = turnOwner?.who === 'me' ? inventory : turnOwner?.who === 'friend' ? turnOwner.friend.inv : null;
  const owner = turnOwner?.who === 'friend' ? turnOwner.friend.name || `#${turnOwner.friend.tag}` : undefined;
  // The player's favourite brawlers only count on the player's own turn.
  const mainsNow = turnOwner?.who === 'friend' ? [] : mains;
  /** The collection of whoever plays each picked brawler of ours, for the loadout. */
  const owned = useMemo(() => {
    const m: Record<string, Inventory> = {};
    board.ally.forEach((k, i) => {
      const o = ownerOf(i);
      // A guess is not enough for a brawler already picked: it may be a stranger's.
      const inv = o?.who === 'me' ? inventory : o?.who === 'friend' && !o.guessed ? o.friend.inv : null;
      if (k && inv) m[k] = inv;
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.ally, board.owners, board.mySeat, party, inventory]);
  const setOwner = (i: number, tag: string | null) =>
    edit((b) => ({ ...b, owners: (b.owners ?? [null, null, null]).map((x, s) => (s === i ? tag : x === tag && tag ? null : x)) }));

  // Re-analyse whenever the draft changes.
  useEffect(() => {
    const ac = new AbortController();
    const wait = setTimeout(() => {
      api
        .analyze(state, mainsNow, mine, ac.signal, owner)
        .then((a) => {
          if (ac.signal.aborted) return;
          setAnalysis(a);
          setErr('');
        })
        .catch((e) => {
          if (e?.name === 'AbortError' || ac.signal.aborted) return;
          setErr(t(`추천을 다시 불러오는 중… (${e.message})`, `Loading the advice again… (${e.message})`));
          // The server may be restarting: ask again until it answers.
          void sleep(2000).then(() => !ac.signal.aborted && setRetry((r) => r + 1));
        });
    }, 120);
    return () => {
      clearTimeout(wait);
      ac.abort();
    };
  }, [state, mainsNow, mine, owner, retry]);

  const picks = pickCount(board);
  const opened = useRef(true);
  useEffect(() => {
    // A board that was already full when the page opened is an old match, not a preparation screen.
    fullAt.current = picks === 6 && !opened.current ? Date.now() : 0;
    opened.current = false;
  }, [picks === 6]); // eslint-disable-line react-hooks/exhaustive-deps

  const ti = turnInfo(board.firstPick, state.ally.length, state.enemy.length);
  const banPhase = board.phase === 'ban' && picks === 0;
  const done = ti.turn === null;
  const order = steps(board);

  const taken = useMemo(() => {
    const m = new Map<string, 'ban' | 'ally' | 'enemy'>();
    state.bans.forEach((k) => m.set(k, 'ban'));
    state.ally.forEach((k) => m.set(k, 'ally'));
    state.enemy.forEach((k) => m.set(k, 'enemy'));
    return m;
  }, [state]);

  /** The slot a brawler goes to when no slot was chosen. */
  const nextSlot = (kind?: Kind): Slot | null => {
    const k: Kind = kind ?? (banPhase && board.bans.includes(null) ? 'bans' : (ti.turn ?? 'ally'));
    const i = board[k].indexOf(null);
    return i >= 0 ? { kind: k, i } : null;
  };

  const place = (key: string, slot: Slot) =>
    edit((b) => {
      const without = (xs: (string | null)[]) => xs.map((x) => (x === key ? null : x));
      const n: Board = { ...b, bans: without(b.bans), ally: without(b.ally), enemy: without(b.enemy) };
      n[slot.kind] = n[slot.kind].map((x, i) => (i === slot.i ? key : x));
      if (slot.kind !== 'bans' || !n.bans.includes(null)) n.phase = 'pick';
      return n;
    });
  const remove = (key: string) =>
    edit((b) => {
      const without = (xs: (string | null)[]) => xs.map((x) => (x === key ? null : x));
      return { ...b, bans: without(b.bans), ally: without(b.ally), enemy: without(b.enemy) };
    });

  /** One recognised frame: clear the board if it is a new match, then fill in what is final. */
  const onSnapshot = useCallback(
    (s: Snapshot) => {
      const b = boardRef.current;
      const inPrep = fullAt.current > 0 && Date.now() - fullAt.current < PREP_MS;
      newFrames.current = looksNew(b, s) && (s.still || !inPrep) ? newFrames.current + 1 : 0;
      // Another map's name has already been read twice, so it needs fewer frames.
      const otherMap = !!s.map && !!b.read.map && s.map !== b.read.map;
      if (newFrames.current === 1) newSince.current = performance.now();
      const held = performance.now() - newSince.current;
      const fresh = s.still ? newFrames.current > 0 : newFrames.current >= (otherMap ? NEW_FRAMES - 1 : NEW_FRAMES) && held >= (otherMap ? NEW_MS / 3 : NEW_MS * 0.75);
      // Half-way through deciding, do not mix two matches on one board.
      if (newFrames.current > 0 && !fresh) return;
      if (fresh) {
        newFrames.current = 0;
        setUndo(b);
        setRecorded('');
      }
      setBoard((x) => applySnapshot(fresh ? { ...EMPTY } : x, s, maps));
      setWishes((w) => (w.join() === s.wishes.join() ? w : s.wishes));
    },
    [maps, setBoard],
  );

  const reset = () => {
    setBoard(() => EMPTY);
    setRecorded('');
    setWishes([null, null, null]);
    setUndo(null);
  };
  const takeBack = () => {
    if (!undo) return;
    // Everything the screen says right now is overruled, so it does not clear the board again.
    setBoard((b) => ({ ...undo, read: b.read, rejected: { ...undo.rejected, ...b.read } }));
    setUndo(null);
  };

  const record = async (won: boolean) => {
    if (!board.map || !board.mode) return setRecorded(t('맵을 먼저 골라 주세요.', 'Please choose the map first.'));
    try {
      await api.recordMatch({ mode: board.mode, map: board.map, ally: state.ally, enemy: state.enemy, won });
      setRecorded(won ? t('승리로 기록했어요.', 'Recorded as a win.') : t('패배로 기록했어요.', 'Recorded as a loss.'));
    } catch (e) {
      setRecorded((e as Error).message);
    }
  };

  return {
    board, setBoard, edit, state, analysis, err, screen, setScreen, wishes, undo, setUndo, takeBack, recorded, record,
    picks, banPhase, done, order, taken, turn: ti.turn, nextSlot, place, remove, onSnapshot, reset,
    ownerOf, turnOwner, turnSeat: nextAlly, owned, setOwner, partyOn: on,
    /** The preparation screen has no draft layout: all picks are in, or the draft screen left with one unread. */
    prep: picks === 6 || (picks >= 5 && screen === false),
  };
}
export type Draft = ReturnType<typeof useDraft>;
