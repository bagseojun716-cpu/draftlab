/**
 * The advice over the game. At rest it is a small bar in the empty gap between the map title and the
 * filter buttons, so no brawler is ever covered; the list opens only when the player taps the bar and
 * closes by itself. It appears on the draft screen and disappears when the battle starts.
 * It always says what it is doing at this moment, and the opened window lists what it has done.
 */
import { gameName, getLang, t } from '../../../shared/i18n.ts';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { LoadoutAdvice, LoadoutOption, Recommendation } from '../../../shared/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { useLoadout } from '../components/LoadoutPanel.tsx';
import { Parts, type RecKind, Ready } from '../components/RecList.tsx';
import { type Done, noticed, since } from '../lib/activity.ts';
import { api } from '../lib/api.ts';
import { type Board, compact, EMPTY, type Kind, slotId, steps } from '../lib/board.ts';
import { FrameReader } from '../lib/frameReader.ts';
import { teachTitle } from '../lib/mapTitle.ts';
import { useFlip } from '../lib/motion.ts';
import { native, nativeStatus } from '../lib/native.ts';
import { prepareDigits } from '../lib/pickOrder.ts';
import { EMPTY_KEY, Recognizer, type SlotResult } from '../lib/recognizer.ts';
import type { Friend } from '../lib/party.ts';
import { matchesQuery, pct, useApp } from '../lib/store.tsx';
import { prepareTitles, titleUnread } from '../lib/titleNames.ts';
import { type Slot, useDraft } from '../lib/useDraft.ts';
import { barPlace, panelPlace } from './place.ts';

/** The advice stays this long after the draft screen is gone, for the 15-second preparation screen. */
const PREP_SHOW_MS = 32_000;
/** The list never stays over the brawlers for longer than this without being touched. */
const OPEN_MS = 12_000;
/** Frames in a row without the draft screen before the window goes (about 1.5 s at the app's pace). */
const MISSES_TO_LEAVE = 4;
/** No frame for this long while the window shows: it says that it is trying again. */
const STALL_MS = 4000;
/** After this long without one the draft screen is taken to be gone: the advice of an old match must never stay. */
const LOST_MS = 10_000;
/** The map title has been unreadable for this long: the player is asked for the map. */
const NO_MAP_MS = 7000;
/** After this many frames without a readable map name the journal says what it looked like. */
const UNNAMED_TELL = 8;
/** What was just read stays in the bar for this long. */
const FLASH_MS = 1700;
/** Loading the pictures failed (no internet for a moment): tried again after this. */
const RETRY_MS = 5000;
const CONSONANTS = [...'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ'];
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

type View = { at: 'list' } | { at: 'log' } | { at: 'maps' } | { at: 'rec'; key: string } | { at: 'slots' } | { at: 'pick'; slot: Slot };

export function Overlay() {
  const { roster, maps, name, mapName, modeName } = useApp();
  const d = useDraft(true);
  const { board, analysis, prep } = d;
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(0);
  const [tab, setTab] = useState<RecKind | null>(null);
  const [view, setView] = useState<View>({ at: 'list' });
  const [leftAt, setLeftAt] = useState(0);
  const [closed, setClosed] = useState(false);
  const [results, setResults] = useState<(SlotResult & { thumb: string })[]>([]);
  const [problem, setProblem] = useState(t('준비 중', 'Getting ready'));

  const [lastRead, setLastRead] = useState(0);
  const [attempt, setAttempt] = useState(0);
  /** The draft screen is there, but the brawler pictures are still loading (the page has just been started again). */
  const [waking, setWaking] = useState(false);

  // ---------- reading ----------
  const recognizer = useRef<Recognizer | null>(null);
  const reader = useRef<FrameReader | null>(null);
  useEffect(() => {
    if (!roster.length || !maps.length) return;
    let on = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const retry = () => (again = setTimeout(() => on && setAttempt((n) => n + 1), RETRY_MS));
    Promise.all([api.templates().then((taught) => Recognizer.create(roster, taught)), prepareTitles(maps), prepareDigits()])
      .then(([r]) => {
        if (!on) return;
        recognizer.current?.stop();
        recognizer.current = r;
        reader.current = new FrameReader(r);
        setProblem(r.counts.pick < 60 ? t('브롤러 그림을 못 받았어요. 인터넷을 확인해 주세요.', 'Could not get the brawler pictures. Please check the internet.') : '');
        if (r.counts.pick < 60) retry();
      })
      .catch((e) => {
        if (!on) return;
        setProblem((e as Error).message);
        retry();
      });
    return () => {
      on = false;
      clearTimeout(again);
    };
  }, [roster, maps, attempt]);

  const snap = useRef(d.onSnapshot);
  snap.current = d.onSnapshot;
  const { setScreen } = d;
  useEffect(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let wasDraft = false;
    // Frames in a row the page did not see the draft in: a single one (a popup, a transition) must not hide the window.
    let misses = 0;
    // Frames of this visit whose map name could not be read.
    let unnamed = 0;
    // Counts the times the draft screen went. A frame still being read when it went must not bring the window back.
    let gone = 0;
    let lost: ReturnType<typeof setTimeout> | undefined;
    // One line each in the app's journal per visit to the draft screen.
    let told = '';
    const tell = (kind: string, text: string) => {
      if (told.includes(kind)) return;
      told += kind;
      native()?.note?.(text);
    };
    const leave = () => {
      clearTimeout(lost);
      setWaking(false);
      if (wasDraft) setLeftAt(Date.now());
      wasDraft = false;
      setScreen(false);
      setResults([]);
    };
    window.__onFrame = async (seq) => {
      const visit = gone;
      try {
        const res = await fetch(`/__frame?seq=${seq}`);
        if (!res.ok) return; // the draft screen has just gone
        const bmp = await createImageBitmap(await res.blob());
        if (visit !== gone) return bmp.close();
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        if (!reader.current) {
          tell('w', 'pictures still loading');
          setWaking(true);
          clearTimeout(lost);
          lost = setTimeout(leave, LOST_MS);
          return;
        }
        const r = reader.current.read(canvas, { live: true });
        if (r?.draft) {
          misses = 0;
          setWaking(false);
          tell('d', 'draft read');
          if (r.snapshot?.map) tell('m', `map ${r.snapshot.map} (${r.map?.lang ?? '-'})`);
          if (r.map && !r.map.map && ++unnamed === UNNAMED_TELL) {
            void titleUnread(maps);
            tell('u', `map unread: mode ${r.map.mode}, best ${r.map.best} ${r.map.score.toFixed(2)}, then ${r.map.second} ${r.map.secondScore.toFixed(2)}, ${canvas.width}x${canvas.height}`);
          }
          setLastRead(Date.now());
          clearTimeout(lost);
          lost = setTimeout(leave, LOST_MS);
          if (!wasDraft) {
            setClosed(false);
            setOpen(false);
          }
          wasDraft = true;
          setScreen(true);
          setResults(r.results.map((x) => ({ ...x, thumb: r.thumb(x.slot.id) })));
          if (r.snapshot) snap.current(r.snapshot);
        } else if (r && ++misses >= MISSES_TO_LEAVE) {
          tell('n', `not a draft: blue ${r.look.blue}/5 red ${r.look.red}/7 vs ${r.look.vsWhite.toFixed(2)}/${r.look.vsBlack.toFixed(2)}`);
          leave();
        }
      } catch (e) {
        tell('e', `error ${(e as Error).message}`);
        setProblem((e as Error).message);
      } finally {
        native()?.frameDone();
      }
    };
    window.__onGone = () => {
      gone++;
      misses = 0;
      unnamed = 0;
      told = '';
      reader.current?.clear();
      leave();
    };
    return () => {
      clearTimeout(lost);
      delete window.__onFrame;
      delete window.__onGone;
    };
  }, [setScreen, maps]);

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
  const shown = waking || (!closed && (d.screen === true || late));
  const screen = useMemo(() => nativeStatus()?.screen ?? { w: Math.max(window.screen.width, window.screen.height), h: Math.min(window.screen.width, window.screen.height) }, []);
  const bar = barPlace(screen);
  useEffect(() => {
    const n = native();
    if (!n) return;
    if (!shown) return void n.place('bar', 0, 0, 0, 0);
    const p = open ? panelPlace(screen) : bar;
    n.place(open ? 'panel' : 'bar', p.w, p.h, p.x, p.y);
  }, [shown, open, screen, bar.x, bar.y, bar.w, bar.h]);

  // ---------- what it is doing ----------
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!shown) return;
    setClock(Date.now());
    const id = setInterval(() => setClock(Date.now()), 500);
    return () => clearInterval(id);
  }, [shown]);
  const [log, setLog] = useState<(Done & { id: number; at: number })[]>([]);
  const last = useRef<{ board: Board; undo: Board | null }>({ board, undo: d.undo });
  useEffect(() => {
    const was = last.current;
    last.current = { board, undo: d.undo };
    const fresh = d.undo !== was.undo && !!d.undo;
    const news = noticed(fresh ? EMPTY : was.board, board, name, mapName);
    if (fresh) news.unshift({ text: t('새 판을 찾아서 처음부터 다시 읽었어요', 'New match found, read from the start'), short: t('새 판 시작', 'New match') });
    if (!news.length) return;
    const at = Date.now();
    setLog((l) => [...news.map((x, i) => ({ ...x, id: at + i / 100, at })).reverse(), ...(fresh ? [] : l)].slice(0, 24));
  }, [board, d.undo, name, mapName]);

  const top1 = d.thinking || prep || d.doubt || waking ? undefined : (d.banPhase ? analysis?.banRecs : analysis?.pickRecs)?.[0];
  const said = useRef('');
  useEffect(() => {
    if (!top1 || !shown || said.current === top1.brawler) return;
    said.current = top1.brawler;
    const at = Date.now();
    const who = name(top1.brawler);
    const text = d.banPhase ? t(`밴 추천 1순위: ${who}`, `First ban choice: ${who}`) : t(`픽 추천 1순위: ${who} ${top1.score.toFixed(0)}점`, `First pick choice: ${who}, ${top1.score.toFixed(0)} pts`);
    setLog((l) => [{ id: at + 0.5, at, text, short: t(`1순위 ${who}`, `Best: ${who}`) }, ...l].slice(0, 24));
  }, [top1?.brawler, shown, d.banPhase]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const head = prep
    ? t('추천 세팅', 'Loadout')
    : d.banPhase
      ? t(`밴 ${compact(board.bans).length}/6`, `Bans ${compact(board.bans).length}/6`)
      : myTurn
        ? t('내 차례', 'My turn')
        : list.find((s) => s.n === now[0])?.side === 'ally' && d.turnOwner?.who === 'friend'
          ? t(`${d.turnOwner.friend.name || '친구'} 차례`, `${d.turnOwner.friend.name || t('친구', 'Friend')}’s turn`)
        : before
          ? t(`${before}픽 뒤 내 차례`, `Me in ${before} picks`)
          : list.find((s) => s.n === now[0])?.side === 'ally'
            ? t('우리 팀 차례', 'Our turn')
            : t('상대 차례', 'Enemy turn');
  const unread = results.filter((r) => r.locked && !r.key).length;
  const noMapSince = useRef(0);
  if (board.map || d.screen !== true) noMapSince.current = 0;
  else noMapSince.current ||= Date.now(); // the clock may have stood still while the window was hidden
  const askMap = noMapSince.current > 0 && clock - noMapSince.current > NO_MAP_MS;
  // While the screen is being compared with the board, the advice for the old match is not shown.
  const checking = d.doubt === 'back' || waking;
  const count = roster.length - compact([...board.bans, ...board.ally, ...board.enemy]).length;
  const turnSide = list.find((s) => s.n === now[0])?.side;
  const doing: Doing = problem
    ? { text: problem, short: t('준비 중', 'Getting ready'), busy: true }
    : d.screen === true && lastRead > 0 && clock - lastRead > STALL_MS
      ? { text: t('화면이 멈춰서 다시 읽는 중', 'The screen stopped, reading it again'), short: t('다시 읽는 중', 'Reading again'), busy: true }
      : d.doubt
        ? { text: t('새 판인지 화면을 확인하는 중', 'Checking whether this is a new match'), short: t('새 판 확인 중', 'New match?'), busy: true }
        : askMap
          ? { text: t('맵 이름을 못 읽었어요. 눌러서 골라 주세요', 'Could not read the map name. Tap to choose it'), short: t('맵 고르기', 'Choose map'), busy: false, ask: true }
          : !board.map && d.screen
            ? { text: t('맵 이름을 읽는 중', 'Reading the map name'), short: t('맵 읽는 중', 'Reading map'), busy: true }
            : d.thinking
              ? { text: t(`브롤러 ${count}명의 점수를 계산하는 중`, `Scoring ${count} brawlers`), short: t('점수 계산 중', 'Scoring'), busy: true }
              : unread
                ? { text: t(`그림 ${unread}칸을 알아보는 중`, `Working out ${unread} pictures`), short: t('그림 확인 중', 'Checking'), busy: true }
                : prep
                  ? { text: t('이 맵과 상대에 맞춘 세팅이에요', 'The loadout for this map and enemy'), short: t('세팅 완료', 'Loadout ready'), busy: false }
                  : d.banPhase
                    ? { text: t(`밴을 지켜보는 중 (${compact(board.bans).length}/6)`, `Watching the bans (${compact(board.bans).length}/6)`), short: t(`밴 ${compact(board.bans).length}/6 확인`, `Bans ${compact(board.bans).length}/6`), busy: true }
                    : myTurn
                      ? { text: t('내 차례예요. 1순위를 확인하세요', 'My turn. See the first choice'), short: t('내 차례', 'My turn'), busy: false }
                      : turnSide === 'ally'
                        ? { text: t('우리 팀 픽을 기다리는 중', 'Waiting for our pick'), short: t('우리 픽 대기', 'Our pick'), busy: true }
                        : { text: t('상대 픽을 기다리는 중', 'Waiting for the enemy pick'), short: t('상대 픽 대기', 'Enemy pick'), busy: true };
  const doingSince = useRef({ text: '', at: 0 });
  if (doingSince.current.text !== doing.text) doingSince.current = { text: doing.text, at: clock };
  const spent = Math.round((clock - doingSince.current.at) / 1000);
  const flash = log[0] && clock - log[0].at < FLASH_MS && !doing.ask ? log[0] : null;

  const kit = useLoadout(board.map, board.mode, prep ? board.ally : [], d.state.enemy, board.mySeat, d.owned);
  const rows = useFlip<HTMLOListElement>(recs.map((r) => r.brawler).join() + open);

  const correct = async (slot: Slot, key: string) => {
    const r = results.find((x) => x.slot.kind === slot.kind && x.slot.i === slot.i);
    d.place(key, slot);
    setView({ at: 'list' });
    if (!r?.thumb || !recognizer.current || r.key === key) return;
    const kind = slot.kind === 'bans' ? 'ban' : 'pick';
    const taught = { brawler: key, image: r.thumb, note: r.slot.label, kind } as const;
    const { id } = await api.addTemplate(taught);
    await recognizer.current.addTaught({ ...taught, id });
  };

  if (!shown) return null;
  if (!open) {
    const mineKit = kit.data.find((a) => a.brawler === (kit.mine ?? kit.keys[0]));
    const showKit = prep && !!mineKit && !checking;
    const top = checking || showKit || problem ? [] : best.slice(0, bar.slim && bar.w < 250 ? 1 : 3);
    const now_ = (
      <span className={`bar-now${doing.ask ? ' ask' : ''}`}>
        <Spin busy={doing.busy && !flash} />
        <span>{flash ? flash.short : doing.short}</span>
      </span>
    );
    return (
      <button
        className={`bar${bar.slim ? ' slim' : ''}${myTurn && !checking ? ' go' : ''}${doing.busy ? ' busy' : ''}`}
        onClick={() => {
          setOpen(true);
          setView(doing.ask ? { at: 'maps' } : { at: 'list' });
          setTouched((n) => n + 1);
        }}
        aria-label={t('추천 자세히 보기', 'Open the advice')}
      >
        <Rings busy={doing.busy} size={bar.h - 4}>
          {showKit ? <Avatar k={mineKit.brawler} size={Math.round(bar.h * 0.68)} /> : top[0] ? <Avatar key={top[0].brawler} k={top[0].brawler} size={Math.round(bar.h * 0.68)} struck={d.banPhase} /> : null}
          {top[0] && !bar.slim && <span className="bar-score">{top[0].score.toFixed(0)}</span>}
        </Rings>
        <span className="bar-side">
          {showKit ? (
            <KitLine a={mineKit} name={name} slim={bar.slim} />
          ) : bar.slim ? (
            top.length > 0 && (
              <span className="bar-names">
                {top.map((r) => (
                  <span key={r.brawler}>
                    {name(r.brawler)} <b>{r.score.toFixed(0)}</b>
                  </span>
                ))}
              </span>
            )
          ) : top.length > 1 ? (
            <span className="bar-next">
              {top.slice(1).map((r) => (
                <span key={r.brawler}>
                  <Avatar k={r.brawler} size={20} struck={d.banPhase} />
                  <b>{r.score.toFixed(0)}</b>
                </span>
              ))}
            </span>
          ) : (
            <span className="bar-brand">DraftLab</span>
          )}
          {!(showKit && !doing.busy && !flash) && now_}
        </span>
        {unread > 0 && <span className="bar-ask">?</span>}
      </button>
    );
  }

  const busyNow = (
    <button className={`ov-now${doing.ask ? ' ask' : ''}`} onClick={() => setView(doing.ask ? { at: 'maps' } : view.at === 'log' ? { at: 'list' } : { at: 'log' })} aria-label={t('지금까지 한 일 보기', 'See what was done')}>
      <Spin busy={doing.busy} />
      <span>{doing.text}</span>
      {spent > 1 && doing.busy && <i>{t(`${spent}초`, `${spent} s`)}</i>}
    </button>
  );
  return (
    <section className="ov" onPointerDown={() => setTouched((n) => n + 1)}>
      <header className="ov-head">
        {view.at !== 'list' && (
          <button className="ov-x" aria-label={t('뒤로', 'Back')} onClick={() => setView({ at: 'list' })}>
            ‹
          </button>
        )}
        <span className="ov-title">
          {checking ? t('화면 확인', 'Checking') : head}
          <small>{board.map && !checking ? mapName(board.map) : ''}</small>
        </span>
        {view.at === 'list' && (
          <button className="ov-hide" onClick={() => setClosed(true)}>
            {t('이번 판 숨기기', 'Hide this game')}
          </button>
        )}
        <button className="ov-x" aria-label={t('접기', 'Fold')} onClick={() => setOpen(false)}>
          ×
        </button>
      </header>
      {busyNow}
      {view.at === 'log' ? (
        <ol className="ov-log">
          {log.map((x) => (
            <li key={x.id}>
              <Spin busy={false} />
              <span>{x.text}</span>
              <i>{since(clock - x.at)}</i>
            </li>
          ))}
          {!log.length && <li className="ov-note">{t('아직 읽은 것이 없어요.', 'Nothing read yet.')}</li>}
        </ol>
      ) : view.at === 'maps' ? (
        <div className="ov-body ov-maps">
          {!board.read.map && <p className="ov-note">{t('한 번 골라 두면 다음부터는 이 맵 이름을 알아봐요.', 'Choose it once and this map name is recognised from then on.')}</p>}
          {[...maps].sort((a, b) => Number(b.mode === board.read.mode) - Number(a.mode === board.read.mode) || (a.mode ?? '').localeCompare(b.mode ?? '') || mapName(a.name).localeCompare(mapName(b.name))).map((m) => (
            <button
              key={m.name}
              className={board.map === m.name ? 'on' : ''}
              onClick={() => {
                teachTitle(m.name, m.mode);
                d.edit((x) => ({ ...x, map: m.name, mode: m.mode }));
                setView({ at: 'list' });
              }}
            >
              {mapName(m.name)}
              <small>{modeName(m.mode)}</small>
            </button>
          ))}
        </div>
      ) : checking ? (
        <div className="ov-wait">
          <Rings busy size={96} />
        </div>
      ) : view.at === 'rec' ? (
        <Detail rec={recs.find((r) => r.brawler === view.key)} kind={curTab} />
      ) : view.at === 'slots' ? (
        <Slots board={board} results={results} onSlot={(slot) => setView({ at: 'pick', slot })} onMap={() => setView({ at: 'maps' })} />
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
          friends={view.slot.kind === 'ally' && view.slot.i !== board.mySeat ? d.partyOn.filter((f) => (board.owners ?? [])[(view.slot as Slot).i] !== f.tag) : []}
          onFriend={(tag) => {
            d.setOwner((view.slot as Slot).i, tag);
            setView({ at: 'list' });
          }}
        />
      ) : prep ? (
        <Kit all={kit.data} keys={kit.keys} mine={kit.mine} onMine={d.play} />
      ) : (
        <ol className="ov-list" ref={rows}>
          {recs.slice(0, 8).map((r, i) => (
            <li key={r.brawler} data-flip={r.brawler} className={i === 0 ? 'first' : ''}>
              <button onClick={() => setView({ at: 'rec', key: r.brawler })}>
                {i === 0 ? (
                  <Rings busy={d.thinking} size={64}>
                    <Avatar k={r.brawler} size={44} struck={curTab === 'ban'} />
                  </Rings>
                ) : (
                  <Avatar k={r.brawler} size={36} struck={curTab === 'ban'} />
                )}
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
                ['pick', t('픽', 'Pick')],
                ['ban', t('밴', 'Ban')],
                ['threat', t('상대', 'Enemy')],
              ] as [RecKind, string][]
            ).map(([k, label]) => (
              <button key={k} className={curTab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          <button className={unread ? 'ask' : ''} onClick={() => setView({ at: 'slots' })}>
            {unread ? t(`모르는 칸 ${unread}`, `${unread} unknown`) : t('고치기', 'Fix')}
          </button>
        </footer>
      )}
    </section>
  );
}

interface Doing {
  text: string;
  short: string;
  /** Still working or waiting; false: done, or the player's move. */
  busy: boolean;
  /** The player has to help. */
  ask?: boolean;
}

/** Turning while it works, a tick when it is done. */
const Spin = ({ busy }: { busy: boolean }) => <span className={`spin${busy ? ' on' : ''}`} aria-hidden />;

/** The scanner's rings around a brawler: they turn slowly, and fast while something is being worked out. */
function Rings({ busy, size, children }: { busy: boolean; size: number; children?: ReactNode }) {
  return (
    <span className={`core rings${busy ? ' busy' : ''}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 200 200" aria-hidden>
        <circle className="core-ticks" cx="100" cy="100" r="94" pathLength="72" />
      </svg>
      <svg className="core-in" viewBox="0 0 200 200" aria-hidden>
        <circle className="core-arc" cx="100" cy="100" r="80" pathLength="100" />
      </svg>
      {children}
    </span>
  );
}

/** "1번 가젯, 2번 스타파워 / 보호막 + 시야": enough to set the brawler without opening anything. */
function KitLine({ a, name, slim }: { a: LoadoutAdvice; name: (k: string) => string; slim: boolean }) {
  const has = (o?: LoadoutOption) => o && o.owned !== false;
  const parts = [has(a.sp[0]) && a.sp[0].label, has(a.gadget[0]) && a.gadget[0].label].filter((x): x is string => !!x);
  const top = parts.join(' ');
  // Longer words, as in Spanish, get a line each.
  const long = !slim && top.length > 11;
  const gears = a.gears.slice(0, 2).filter(has).map((g) => g.label).join(' + ');
  return (
    <span className={`bar-kit${long ? ' long' : ''}`}>
      {(long ? parts : [top || t(`${name(a.brawler)} 세팅`, `${name(a.brawler)} loadout`)]).map((x) => (
        <b key={x}>{x}</b>
      ))}
      <span>{gears || t('기어 없음', 'No gears')}</span>
    </span>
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
        {kind === 'pick' && rec.expectedWin !== undefined && <li>{t(`예상 승률 ${pct(rec.expectedWin, 0)}`, `Expected win ${pct(rec.expectedWin, 0)}`)}</li>}
        {rec.reasons.map((x) => (
          <li key={x.text} className={x.value > 0.005 ? 'pos' : x.value < -0.005 ? 'neg' : ''}>
            {x.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Slots({ board, results, onSlot, onMap }: { board: Board; results: SlotResult[]; onSlot: (s: Slot) => void; onMap: () => void }) {
  const { name, mapName } = useApp();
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
      <p className="ov-note">{t('틀린 칸을 눌러 고쳐 주세요. 그 그림을 기억해 둘게요.', 'Tap a wrong slot to fix it. The picture is remembered.')}</p>
      <button className="ov-map" onClick={onMap}>
        <span>{t('맵', 'Map')}</span>
        <b>{board.map ? mapName(board.map) : t('직접 고르기', 'Choose it')}</b>
      </button>
      {row('ally', 0, t('우리', 'Ours'))}
      {row('enemy', 0, t('상대', 'Enemy'))}
      {row('bans', 0, t('우리 밴', 'Our bans'))}
      {row('bans', 3, t('상대 밴', 'Enemy bans'))}
    </div>
  );
}

function Pick({
  slot,
  mySeat,
  onSeat,
  onPick,
  friends,
  onFriend,
}: {
  slot: Slot;
  mySeat: number | null;
  onSeat: () => void;
  onPick: (k: string) => void;
  friends: Friend[];
  onFriend: (tag: string) => void;
}) {
  const { roster, name } = useApp();
  const [q, setQ] = useState('');
  const en = getLang() !== 'ko';
  const list = useMemo(
    () => roster.filter((b) => b.key !== EMPTY_KEY && (!q || (en ? b.name.toUpperCase().startsWith(q) : matchesQuery(b, q) && startsWith(b.ko, q)))),
    [roster, q, en],
  );
  // The first letters that some brawler's name starts with, in the chosen language.
  const firsts = en ? LETTERS.filter((c) => roster.some((b) => b.name.toUpperCase().startsWith(c))) : CONSONANTS;
  return (
    <div className="ov-body">
      <div className="ov-cho">
        {firsts.map((c) => (
          <button key={c} className={q === c ? 'on' : ''} onClick={() => setQ(q === c ? '' : c)}>
            {c}
          </button>
        ))}
        {slot.kind === 'ally' && mySeat !== slot.i && (
          <button className="wide" onClick={onSeat}>
            {t('여기가 내 자리', 'This is my seat')}
          </button>
        )}
        {friends.map((f) => (
          <button key={f.tag} className="wide" onClick={() => onFriend(f.tag)}>
            {t(`여기는 ${f.name || `#${f.tag}`}`, `This is ${f.name || `#${f.tag}`}`)}
          </button>
        ))}
      </div>
      <div className="ov-grid">
        {list.map((b) => (
          <button key={b.key} onClick={() => onPick(b.key)}>
            <Avatar k={b.key} size={46} />
            <span>{name(b.key)}</span>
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

function Kit({ all, keys, mine, onMine }: { all: LoadoutAdvice[]; keys: string[]; mine: string | null; onMine: (k: string) => void }) {
  const { name } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  const key = sel && keys.includes(sel) ? sel : (mine ?? keys[0]);
  const a = all.find((x) => x.brawler === key);
  const item = (title: string, o?: LoadoutOption, gear = false) => {
    const none = !o || o.owned === false;
    return (
      <div className="ov-item">
        <span>{gear || !o ? title : o.label}</span>
        <b>{none ? t('없음', 'None') : gear ? o.label : gameName(o.name)}</b>
        <i>{none ? (o ? t(`얻는다면 ${gear ? o.label : gameName(o.name)}`, `Get ${gear ? o.label : gameName(o.name)} first`) : '') : (o.why[0] ?? '')}</i>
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
        <span className="ov-big">
          {key ? name(key) : ''}
          {key && key === mine && <small>{t('내 브롤러', 'My brawler')}</small>}
        </span>
      </div>
      {key && key !== mine && (
        <button
          className="ov-swap"
          onClick={() => {
            onMine(key);
            setSel(null);
          }}
        >
          {mine ? t('이 브롤러로 교환했어요', 'I swapped to this one') : t('이게 내 브롤러예요', 'This one is mine')}
        </button>
      )}
      {!mine && keys.length > 1 && key === keys[0] && !sel && <p className="ov-note">{t('위에서 내 브롤러를 골라 주세요.', 'Choose your brawler above.')}</p>}
      {a && (
        <>
          {item(t('스타파워', 'Star power'), a.sp[0])}
          {item(t('가젯', 'Gadget'), a.gadget[0])}
          {item(t('기어', 'Gear'), a.gears[0], true)}
          {item(t('기어', 'Gear'), a.gears[1], true)}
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
