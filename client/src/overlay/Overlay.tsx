/**
 * The small window over the game. It stays out of the part of the screen that is read (left panel
 * and map title), appears by itself on the draft screen and disappears when the battle starts.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LoadoutAdvice, LoadoutOption, Recommendation } from '../../../shared/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { PARTS, type RecKind } from '../components/RecList.tsx';
import { api } from '../lib/api.ts';
import { compact, type Kind, slotId, steps } from '../lib/board.ts';
import { FrameReader } from '../lib/frameReader.ts';
import { prepareMapNames } from '../lib/mapTitle.ts';
import { native } from '../lib/native.ts';
import { prepareDigits } from '../lib/pickOrder.ts';
import { EMPTY_KEY, Recognizer, type SlotResult } from '../lib/recognizer.ts';
import { matchesQuery, pct, useApp } from '../lib/store.tsx';
import { type Slot, useDraft } from '../lib/useDraft.ts';

/** The advice stays this long after the draft screen is gone, for the 15-second preparation screen. */
const PREP_SHOW_MS = 32_000;
/** A draft screen that was away this long is the next match's. */
const NEW_DRAFT_MS = 45_000;
const CONSONANTS = [...'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ'];
const RAIL = { w: 176, h: 306 };
const WIDE = { w: 244, h: 306 };
const DOT = { w: 52, h: 52 };

type View = { at: 'list' } | { at: 'rec'; key: string } | { at: 'slots' } | { at: 'pick'; slot: Slot };

export function Overlay() {
  const { roster, maps, name } = useApp();
  const d = useDraft();
  const { board, analysis, prep } = d;
  const [small, setSmall] = useState(false);
  const [tab, setTab] = useState<RecKind | null>(null);
  const [view, setView] = useState<View>({ at: 'list' });
  const [leftAt, setLeftAt] = useState(0);
  const [closed, setClosed] = useState(false);
  const [results, setResults] = useState<(SlotResult & { thumb: string })[]>([]);
  const [problem, setProblem] = useState('준비 중');

  // ---------- reading ----------
  const recognizer = useRef<Recognizer | null>(null);
  const reader = useRef<FrameReader | null>(null);
  useEffect(() => {
    if (!roster.length || !maps.length) return;
    let on = true;
    Promise.all([api.templates().then((t) => Recognizer.create(roster, t)), prepareMapNames(maps.map((m) => m.name)), prepareDigits()])
      .then(([r]) => {
        if (!on) return;
        recognizer.current = r;
        reader.current = new FrameReader(r);
        setProblem(r.counts.pick < 60 ? '브롤러 그림을 못 받았어요. 인터넷을 확인해 주세요.' : '');
      })
      .catch((e) => on && setProblem((e as Error).message));
    return () => {
      on = false;
    };
  }, [roster, maps]);

  const snap = useRef(d.onSnapshot);
  snap.current = d.onSnapshot;
  const reset = useRef(d.reset);
  reset.current = d.reset;
  const { setScreen } = d;
  useEffect(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let wasDraft = false;
    let left = 0;
    const leave = () => {
      if (wasDraft) setLeftAt((left = Date.now()));
      wasDraft = false;
      setScreen(false);
      setResults([]);
    };
    window.__onFrame = async (seq) => {
      try {
        const res = await fetch(`/__frame?seq=${seq}`);
        if (!res.ok) return; // the draft screen has just gone
        const bmp = await createImageBitmap(await res.blob());
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        const r = reader.current?.read(canvas, { live: true });
        if (r?.draft) {
          if (!wasDraft) {
            setClosed(false);
            // A draft after a battle, or the first one since the app was started, begins on an empty board.
            if (Date.now() - left > NEW_DRAFT_MS) reset.current();
          }
          wasDraft = true;
          setScreen(true);
          setResults(r.results.map((x) => ({ ...x, thumb: r.thumb(x.slot.id) })));
          if (r.snapshot) snap.current(r.snapshot);
        } else if (r) leave();
      } catch (e) {
        setProblem((e as Error).message);
      } finally {
        native()?.frameDone();
      }
    };
    window.__onGone = () => {
      reader.current?.clear();
      leave();
    };
    return () => {
      delete window.__onFrame;
      delete window.__onGone;
    };
  }, [setScreen]);

  // ---------- when to show ----------
  const [, tick] = useState(0);
  const late = leftAt > 0 && Date.now() - leftAt < PREP_SHOW_MS && prep;
  useEffect(() => {
    if (!late) return;
    const id = setTimeout(() => tick((n) => n + 1), PREP_SHOW_MS - (Date.now() - leftAt) + 50);
    return () => clearTimeout(id);
  }, [late, leftAt]);
  const shown = !closed && (d.screen === true || late);
  const size = !shown ? { w: 0, h: 0 } : small ? DOT : prep || view.at !== 'list' ? WIDE : RAIL;
  useEffect(() => {
    const h = Math.min(size.h, Math.max(200, window.screen.height - 70));
    native()?.setSize(size.w, size.w ? h : 0);
  }, [size.w, size.h]);

  // ---------- what to show ----------
  const autoTab: RecKind = d.banPhase ? 'ban' : 'pick';
  const { now, list } = steps(board);
  const mine = list.find((s) => s.side === 'ally' && s.i === board.mySeat);
  const myTurn = !d.banPhase && !!mine && now.includes(mine.n);
  useEffect(() => {
    setTab(null);
    setView({ at: 'list' });
  }, [autoTab, myTurn, prep]);
  useEffect(() => {
    if (myTurn || prep) setSmall(false);
  }, [myTurn, prep]);
  const curTab = tab ?? autoTab;
  const recs = (curTab === 'pick' ? analysis?.pickRecs : curTab === 'ban' ? analysis?.banRecs : analysis?.enemyThreats) ?? [];
  const before = mine && !mine.key ? list.filter((s) => s.n < mine.n && !s.key).length : 0;
  const head = prep ? '추천 세팅' : d.banPhase ? `밴 ${compact(board.bans).length}/6` : myTurn ? '내 차례!' : before ? `${before}픽 뒤 내 차례` : list.find((s) => s.n === now[0])?.side === 'ally' ? '우리 팀 차례' : '상대 차례';
  const unread = results.filter((r) => r.locked && !r.key).length;

  const correct = async (slot: Slot, key: string) => {
    const r = results.find((x) => x.slot.kind === slot.kind && x.slot.i === slot.i);
    d.place(key, slot);
    setView({ at: 'list' });
    if (!r?.thumb || !recognizer.current || r.key === key) return;
    const kind = slot.kind === 'bans' ? 'ban' : 'pick';
    const t = { brawler: key, image: r.thumb, note: r.slot.label, kind } as const;
    const { id } = await api.addTemplate(t);
    await recognizer.current.addTaught({ ...t, id });
  };

  if (!shown) return null;
  if (small)
    return (
      <button className="dot-button" onClick={() => setSmall(false)} aria-label="추천 열기">
        {recs[0] ? <Avatar k={recs[0].brawler} size={44} /> : 'D'}
      </button>
    );

  return (
    <section className={`ov${myTurn ? ' turn' : ''}`}>
      <header className="ov-head">
        {view.at !== 'list' && (
          <button className="ov-x" aria-label="뒤로" onClick={() => setView({ at: 'list' })}>
            ‹
          </button>
        )}
        <span className="ov-title">{head}</span>
        <button className="ov-x" aria-label="작게" onClick={() => setSmall(true)}>
          –
        </button>
        <button className="ov-x" aria-label="이번 판은 닫기" onClick={() => setClosed(true)}>
          ×
        </button>
      </header>
      {problem && <p className="ov-note">{problem}</p>}
      {view.at === 'rec' ? (
        <Detail rec={recs.find((r) => r.brawler === view.key)} kind={curTab} />
      ) : view.at === 'slots' ? (
        <Slots board={board} results={results} onSlot={(slot) => setView({ at: 'pick', slot })} />
      ) : view.at === 'pick' ? (
        <Pick
          slot={view.slot}
          mySeat={board.mySeat}
          onSeat={() => {
            const i = (view.slot as Slot).i;
            d.edit((b) => ({ ...b, mySeat: i }));
            setView({ at: 'list' });
          }}
          onPick={(k) => void correct(view.slot, k)}
        />
      ) : prep ? (
        <Loadout ally={board.ally} enemy={d.state.enemy} map={board.map} mode={board.mode} mySeat={board.mySeat} />
      ) : (
        <ol className="ov-list">
          {recs.slice(0, 8).map((r) => (
            <li key={r.brawler}>
              <button onClick={() => setView({ at: 'rec', key: r.brawler })}>
                <Avatar k={r.brawler} size={36} />
                <span className="ov-name">{name(r.brawler)}</span>
                <span className="ov-score">{r.score.toFixed(0)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {view.at === 'list' && (
        <footer className="ov-foot">
          {!prep &&
            (
              [
                ['pick', '픽'],
                ['ban', '밴'],
                ['threat', '상대'],
              ] as [RecKind, string][]
            ).map(([k, label]) => (
              <button key={k} className={curTab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          <button className={unread ? 'ask' : ''} onClick={() => setView({ at: 'slots' })}>
            {unread ? `?${unread}` : '고치기'}
          </button>
        </footer>
      )}
    </section>
  );
}

function Detail({ rec, kind }: { rec?: Recommendation; kind: RecKind }) {
  const { name } = useApp();
  if (!rec) return null;
  return (
    <div className="ov-body">
      <div className="ov-who">
        <Avatar k={rec.brawler} size={44} />
        <span className="ov-big">{name(rec.brawler)}</span>
        <span className="ov-score">{rec.score.toFixed(0)}</span>
      </div>
      {kind !== 'ban' && (
        <div className="ov-parts">
          {PARTS.filter(([p]) => rec.weights[p] > 0).map(([p, label]) => {
            const v = Math.max(-2.5, Math.min(2.5, rec.parts[p]));
            return (
              <span key={p} className="ov-part">
                {label}
                <span className="part-bar">
                  <i className={v >= 0 ? 'up' : 'down'} style={v >= 0 ? { left: '50%', width: `${v * 20}%` } : { right: '50%', width: `${-v * 20}%` }} />
                </span>
              </span>
            );
          })}
        </div>
      )}
      <ul className="ov-why">
        {kind === 'pick' && rec.expectedWin !== undefined && <li>예상 승률 {pct(rec.expectedWin, 0)}</li>}
        {rec.reasons.map((x) => (
          <li key={x.text} className={x.value > 0.005 ? 'pos' : x.value < -0.005 ? 'neg' : ''}>
            {x.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Slots({ board, results, onSlot }: { board: ReturnType<typeof useDraft>['board']; results: SlotResult[]; onSlot: (s: Slot) => void }) {
  const { name } = useApp();
  const row = (kind: Kind, from: number, title: string) => (
    <div className="ov-slots" key={title}>
      <span>{title}</span>
      {[0, 1, 2].map((x) => {
        const i = from + x;
        const k = board[kind][i];
        const r = results.find((q) => q.slot.id === slotId(kind, i));
        return (
          <button key={i} onClick={() => onSlot({ kind, i })} aria-label={k ? name(k) : `${title} ${x + 1}`} className={kind === 'ally' && board.mySeat === i ? 'seat' : ''}>
            {k ? <Avatar k={k} size={40} struck={kind === 'bans'} /> : <span className={`ov-empty${r?.locked ? ' ask' : ''}`}>{r?.locked ? '?' : ''}</span>}
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="ov-body">
      <p className="ov-note">틀린 칸을 눌러 고쳐 주세요. 그 그림을 기억해 둘게요.</p>
      {row('ally', 0, '우리')}
      {row('enemy', 0, '상대')}
      {row('bans', 0, '우리 밴')}
      {row('bans', 3, '상대 밴')}
    </div>
  );
}

function Pick({ slot, mySeat, onSeat, onPick }: { slot: Slot; mySeat: number | null; onSeat: () => void; onPick: (k: string) => void }) {
  const { roster } = useApp();
  const [q, setQ] = useState('');
  const list = useMemo(() => roster.filter((b) => b.key !== EMPTY_KEY && (!q || matchesQuery(b, q))).filter((b) => !q || startsWith(b.ko, q)), [roster, q]);
  return (
    <div className="ov-body">
      <div className="ov-cho">
        {CONSONANTS.map((c) => (
          <button key={c} className={q === c ? 'on' : ''} onClick={() => setQ(q === c ? '' : c)}>
            {c}
          </button>
        ))}
        {slot.kind === 'ally' && mySeat !== slot.i && (
          <button className="wide" onClick={onSeat}>
            내 자리
          </button>
        )}
      </div>
      <div className="ov-grid">
        {list.map((b) => (
          <button key={b.key} onClick={() => onPick(b.key)}>
            <Avatar k={b.key} size={42} />
            <span>{b.ko}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
/** Does the Korean name begin with this consonant? (ㄱ also finds ㄲ.) */
function startsWith(ko: string, c: string): boolean {
  const n = ko.charCodeAt(0) - 0xac00;
  const first = n >= 0 && n < 11172 ? 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[Math.floor(n / 588)] : '';
  return first === c || (({ ㄱ: 'ㄲ', ㄷ: 'ㄸ', ㅂ: 'ㅃ', ㅅ: 'ㅆ', ㅈ: 'ㅉ' }) as Record<string, string>)[c] === first;
}

function Loadout({ ally, enemy, map, mode, mySeat }: { ally: (string | null)[]; enemy: string[]; map: string | null; mode: string | null; mySeat: number | null }) {
  const { name } = useApp();
  const keys = compact(ally);
  const [all, setAll] = useState<LoadoutAdvice[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const id = [map, mode, ...keys, '|', ...enemy].join();
  const load = useCallback(() => api.loadout({ brawlers: keys, map, mode, ally: keys, enemy }).then(setAll), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (keys.length) void load().catch(() => setAll([]));
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = sel && keys.includes(sel) ? sel : ((mySeat !== null ? ally[mySeat] : null) ?? keys[0]);
  const a = all.find((x) => x.brawler === key);
  const item = (label: string, o?: LoadoutOption, gear = false) =>
    o && (
      <div className="ov-item">
        <span>{gear ? label : o.label}</span>
        <b>{gear ? o.label : o.name}</b>
        <i>{o.why[0] ?? ''}</i>
      </div>
    );
  return (
    <div className="ov-body">
      <div className="ov-who">
        {keys.map((k) => (
          <button key={k} className={`ov-pick${k === key ? ' on' : ''}`} onClick={() => setSel(k)}>
            <Avatar k={k} size={k === key ? 42 : 32} dim={k !== key} />
          </button>
        ))}
        <span className="ov-big">{key ? name(key) : ''}</span>
      </div>
      {a && (
        <>
          {item('스타파워', a.sp[0])}
          {item('가젯', a.gadget[0])}
          {item('기어 1', a.gears[0], true)}
          {item('기어 2', a.gears[1], true)}
        </>
      )}
    </div>
  );
}
