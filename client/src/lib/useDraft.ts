/** The state of one draft: the board, what the screen says, and the advice for it. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { turnInfo } from '../../../shared/draftOrder.ts';
import type { DraftAnalysis, DraftState } from '../../../shared/types.ts';
import { api } from './api.ts';
import { applySnapshot, type Board, byHand, compact, EMPTY, type Kind, looksNew, pickCount, type Snapshot, steps } from './board.ts';
import { useApp } from './store.tsx';
import { sleep } from './ticker.ts';

export interface Slot {
  kind: Kind;
  i: number;
}
const BOARD_KEY = 'draftlab.board';
/** How long live frames must agree before the board is cleared for a new match. */
const NEW_FRAMES = 3;
const NEW_MS = 2000;
/** After the last pick comes the preparation screen; nothing read there may clear the board. */
const PREP_MS = 25_000;

export function useDraft() {
  const { maps, mains, inventory } = useApp();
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

  // Once the player has picked, the remaining advice is for teammates, whose collections are unknown.
  const mine = board.mySeat !== null && board.ally[board.mySeat] ? null : inventory;

  // Re-analyse whenever the draft changes.
  useEffect(() => {
    const ac = new AbortController();
    const t = setTimeout(() => {
      api
        .analyze(state, mains, mine, ac.signal)
        .then((a) => {
          if (ac.signal.aborted) return;
          setAnalysis(a);
          setErr('');
        })
        .catch((e) => {
          if (e?.name === 'AbortError' || ac.signal.aborted) return;
          setErr(`추천을 다시 불러오는 중… (${e.message})`);
          // The server may be restarting: ask again until it answers.
          void sleep(2000).then(() => !ac.signal.aborted && setRetry((r) => r + 1));
        });
    }, 120);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [state, mains, mine, retry]);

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
    if (!board.map || !board.mode) return setRecorded('맵을 먼저 골라 주세요.');
    try {
      await api.recordMatch({ mode: board.mode, map: board.map, ally: state.ally, enemy: state.enemy, won });
      setRecorded(won ? '승리로 기록했어요.' : '패배로 기록했어요.');
    } catch (e) {
      setRecorded((e as Error).message);
    }
  };

  return {
    board, setBoard, edit, state, analysis, err, screen, setScreen, wishes, undo, setUndo, takeBack, recorded, record,
    picks, banPhase, done, order, taken, turn: ti.turn, nextSlot, place, remove, onSnapshot, reset,
    /** The preparation screen has no draft layout: all picks are in, or the draft screen left with one unread. */
    prep: picks === 6 || (picks >= 5 && screen === false),
  };
}
export type Draft = ReturnType<typeof useDraft>;
