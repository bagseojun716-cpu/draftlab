/**
 * The advice over the game. At rest it is a small bar in the empty gap between the map title and the
 * filter buttons, so no brawler is ever covered; the list opens only when the player taps the bar and
 * closes by itself. It appears on the draft screen and disappears when the battle starts.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LoadoutAdvice, LoadoutOption, Recommendation } from '../../../shared/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { useLoadout } from '../components/LoadoutPanel.tsx';
import { Parts, type RecKind, Ready } from '../components/RecList.tsx';
import { api } from '../lib/api.ts';
import { compact, type Kind, slotId, steps } from '../lib/board.ts';
import { FrameReader } from '../lib/frameReader.ts';
import { prepareMapNames } from '../lib/mapTitle.ts';
import { useFlip } from '../lib/motion.ts';
import { native, nativeStatus } from '../lib/native.ts';
import { prepareDigits } from '../lib/pickOrder.ts';
import { EMPTY_KEY, Recognizer, type SlotResult } from '../lib/recognizer.ts';
import { matchesQuery, pct, useApp } from '../lib/store.tsx';
import { type Slot, useDraft } from '../lib/useDraft.ts';
import { barPlace, panelPlace } from './place.ts';

/** The advice stays this long after the draft screen is gone, for the 15-second preparation screen. */
const PREP_SHOW_MS = 32_000;
/** A draft screen that was away this long is the next match's. */
const NEW_DRAFT_MS = 45_000;
/** The list never stays over the brawlers for longer than this without being touched. */
const OPEN_MS = 12_000;
const CONSONANTS = [...'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ'];

type View = { at: 'list' } | { at: 'rec'; key: string } | { at: 'slots' } | { at: 'pick'; slot: Slot };

export function Overlay() {
  const { roster, maps, name } = useApp();
  const d = useDraft();
  const { board, analysis, prep } = d;
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(0);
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
            setOpen(false);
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

  // ---------- when and where to show ----------
  const [, tick] = useState(0);
  const late = leftAt > 0 && Date.now() - leftAt < PREP_SHOW_MS && prep;
  useEffect(() => {
    if (!late) return;
    const id = setTimeout(() => tick((n) => n + 1), PREP_SHOW_MS - (Date.now() - leftAt) + 50);
    return () => clearTimeout(id);
  }, [late, leftAt]);
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => setOpen(false), OPEN_MS);
    return () => clearTimeout(id);
  }, [open, touched]);
  const shown = !closed && (d.screen === true || late);
  const screen = useMemo(() => nativeStatus()?.screen ?? { w: Math.max(window.screen.width, window.screen.height), h: Math.min(window.screen.width, window.screen.height) }, []);
  const bar = barPlace(screen);
  useEffect(() => {
    const n = native();
    if (!n) return;
    if (!shown) return n.place('bar', 0, 0, 0, 0);
    const p = open ? panelPlace(screen) : bar;
    n.place(open ? 'panel' : 'bar', p.w, p.h, p.x, p.y);
  }, [shown, open, screen, bar.x, bar.y, bar.w, bar.h]);

  // ---------- what to show ----------
  const autoTab: RecKind = d.banPhase ? 'ban' : 'pick';
  const { now, list } = steps(board);
  const mine = list.find((s) => s.side === 'ally' && s.i === board.mySeat);
  const myTurn = !d.banPhase && !!mine && now.includes(mine.n);
  useEffect(() => {
    setTab(null);
    setView({ at: 'list' });
  }, [autoTab, prep]);
  const curTab = tab ?? autoTab;
  const all = (k: RecKind) => (k === 'pick' ? analysis?.pickRecs : k === 'ban' ? analysis?.banRecs : analysis?.enemyThreats) ?? [];
  const recs = all(curTab);
  const best = all(autoTab);
  const before = mine && !mine.key ? list.filter((s) => s.n < mine.n && !s.key).length : 0;
  const head = prep ? '추천 세팅' : d.banPhase ? `밴 ${compact(board.bans).length}/6` : myTurn ? '내 차례' : before ? `${before}픽 뒤 내 차례` : list.find((s) => s.n === now[0])?.side === 'ally' ? '우리 팀 차례' : '상대 차례';
  const unread = results.filter((r) => r.locked && !r.key).length;
  const kit = useLoadout(board.map, board.mode, prep ? board.ally : [], d.state.enemy, board.mySeat);
  const rows = useFlip<HTMLOListElement>(recs.map((r) => r.brawler).join() + open);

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
  if (!open) {
    const mineKit = kit.data.find((a) => a.brawler === (kit.mine ?? kit.keys[0]));
    return (
      <button
        className={`bar${bar.slim ? ' slim' : ''}${myTurn ? ' turn' : ''}`}
        onClick={() => {
          setOpen(true);
          setTouched((n) => n + 1);
        }}
        aria-label="추천 자세히 보기"
      >
        {problem ? (
          <span className="bar-text">{problem}</span>
        ) : prep && mineKit ? (
          <KitLine a={mineKit} name={name} slim={bar.slim} />
        ) : (
          best.slice(0, 3).map((r, i) => (
            <span key={r.brawler} className={`bar-cell${i === 0 ? ' first' : ''}`}>
              {bar.slim ? (
                <span className="bar-text">
                  {i + 1} {name(r.brawler)} {r.score.toFixed(0)}
                </span>
              ) : (
                <>
                  <Avatar k={r.brawler} size={bar.h - 6} struck={d.banPhase} />
                  <span className="bar-score">{r.score.toFixed(0)}</span>
                </>
              )}
            </span>
          ))
        )}
        {unread > 0 && <span className="bar-ask">?</span>}
      </button>
    );
  }

  return (
    <section className={`ov${myTurn ? ' turn' : ''}`} onPointerDown={() => setTouched((n) => n + 1)}>
      <header className="ov-head">
        {view.at !== 'list' && (
          <button className="ov-x" aria-label="뒤로" onClick={() => setView({ at: 'list' })}>
            ‹
          </button>
        )}
        <span className="ov-title">{head}</span>
        <button className="ov-hide" onClick={() => setClosed(true)}>
          이번 판 숨기기
        </button>
        <button className="ov-x" aria-label="접기" onClick={() => setOpen(false)}>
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
        <Kit all={kit.data} keys={kit.keys} mine={kit.mine} />
      ) : (
        <ol className="ov-list" ref={rows}>
          {recs.slice(0, 8).map((r, i) => (
            <li key={r.brawler} data-flip={r.brawler}>
              <button onClick={() => setView({ at: 'rec', key: r.brawler })}>
                <Avatar k={r.brawler} size={40} />
                <span>
                  <span className="ov-name">{name(r.brawler)}</span>
                  <span className="ov-sub">{r.ready?.missing[0] ?? r.reasons[0]?.text ?? ''}</span>
                </span>
                <span className={`ov-score${i === 0 ? ' first' : ''}`}>{r.score.toFixed(0)}</span>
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
            {unread ? `모르는 칸 ${unread}` : '고치기'}
          </button>
        </footer>
      )}
    </section>
  );
}

/** "1번 가젯, 2번 스타파워 / 보호막 + 시야": enough to set the brawler without opening anything. */
function KitLine({ a, name, slim }: { a: LoadoutAdvice; name: (k: string) => string; slim: boolean }) {
  const has = (o?: LoadoutOption) => o && o.owned !== false;
  const top = [has(a.sp[0]) && a.sp[0].label, has(a.gadget[0]) && a.gadget[0].label].filter(Boolean).join(' ');
  const gears = a.gears.slice(0, 2).filter(has).map((g) => g.label).join(' + ');
  return (
    <>
      {!slim && <Avatar k={a.brawler} size={36} />}
      <span className="bar-kit">
        <b>{top || `${name(a.brawler)} 세팅`}</b>
        <span>{gears || '기어 없음'}</span>
      </span>
    </>
  );
}

function Detail({ rec, kind }: { rec?: Recommendation; kind: RecKind }) {
  const { name } = useApp();
  if (!rec) return null;
  return (
    <div className="ov-body">
      <div className="ov-who">
        <Avatar k={rec.brawler} size={48} />
        <span className="ov-big">{name(rec.brawler)}</span>
        <span className="ov-score first">{rec.score.toFixed(0)}</span>
      </div>
      {kind !== 'ban' && <Parts rec={rec} />}
      <Ready rec={rec} />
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
          <button key={i} onClick={() => onSlot({ kind, i })} aria-label={k ? name(k) : `${title} ${x + 1}`} className={kind === 'ally' && board.mySeat === i ? 'seat-mine' : ''}>
            {k ? <Avatar k={k} size={44} struck={kind === 'bans'} /> : <span className={`ov-empty${r?.locked ? ' ask' : ''}`}>{r?.locked ? '?' : ''}</span>}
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
  const list = useMemo(() => roster.filter((b) => b.key !== EMPTY_KEY && (!q || (matchesQuery(b, q) && startsWith(b.ko, q)))), [roster, q]);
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
            여기가 내 자리
          </button>
        )}
      </div>
      <div className="ov-grid">
        {list.map((b) => (
          <button key={b.key} onClick={() => onPick(b.key)}>
            <Avatar k={b.key} size={46} />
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

function Kit({ all, keys, mine }: { all: LoadoutAdvice[]; keys: string[]; mine: string | null }) {
  const { name } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  const key = sel && keys.includes(sel) ? sel : (mine ?? keys[0]);
  const a = all.find((x) => x.brawler === key);
  const item = (title: string, o?: LoadoutOption, gear = false) => {
    const none = !o || o.owned === false;
    return (
      <div className="ov-item">
        <span>{gear || !o ? title : o.label}</span>
        <b>{none ? '없음' : gear ? o.label : o.name}</b>
        <i>{none ? (o ? `얻는다면 ${gear ? o.label : o.name}` : '') : (o.why[0] ?? '')}</i>
      </div>
    );
  };
  return (
    <div className="ov-body">
      <div className="ov-who">
        {keys.map((k) => (
          <button key={k} className={k === key ? 'on' : ''} onClick={() => setSel(k)} aria-label={name(k)}>
            <Avatar k={k} size={k === key ? 44 : 34} dim={k !== key} />
          </button>
        ))}
        <span className="ov-big">{key ? name(key) : ''}</span>
      </div>
      {a && (
        <>
          {item('스타파워', a.sp[0])}
          {item('가젯', a.gadget[0])}
          {item('기어', a.gears[0], true)}
          {item('기어', a.gears[1], true)}
          {a.notes.slice(0, 2).map((n) => (
            <p key={n} className="ov-note">
              {n}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
