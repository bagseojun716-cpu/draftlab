import { t } from '../../../shared/i18n.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PhoneStatus } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fileToImage } from '../lib/capture.ts';
import type { LocalHit, Snapshot } from '../lib/board.ts';
import { FrameReader } from '../lib/frameReader.ts';
import type { MapRead } from '../lib/mapTitle.ts';
import { prepareTitles, titleUnread } from '../lib/titleNames.ts';
import { type OrderRead, prepareDigits } from '../lib/pickOrder.ts';
import {
  type Calibration,
  clearCalibration,
  EMPTY_KEY,
  type FrameSource,
  frameSize,
  loadCalibration,
  Recognizer,
  saveCalibration,
  type SlotResult,
} from '../lib/recognizer.ts';
import { STANDALONE } from '../lib/mode.ts';
import { matchesQuery, useApp } from '../lib/store.tsx';
import { playPhone, videoSupported } from '../lib/phoneVideo.ts';
import { sleep } from '../lib/ticker.ts';
import { Avatar } from './Avatar.tsx';
import { CalibrateModal } from './CalibrateModal.tsx';

type Input = 'share' | 'phone';
/** Phone browsers cannot show another app's screen to a page. */
const CAN_SHARE = !!navigator.mediaDevices?.getDisplayMedia;
const INPUT_KEY = 'draftlab.input';

function snapshot(src: FrameSource): HTMLCanvasElement {
  const { w, h } = frameSize(src);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(src, 0, 0, w, h);
  return c;
}

type Shown = SlotResult & { thumb: string };

/** What the round start button of the page needs to know and to do. */
export interface Launch {
  /** Starts reading the shared screen or the phone; null where this browser can do neither. */
  start: (() => void) | null;
  live: boolean;
  status: string;
}

export function CapturePanel({
  visible,
  onSnapshot,
  onScreen,
  onTeach,
  onLaunch,
}: {
  /** false while another tab of the app is open. */
  visible: boolean;
  onSnapshot: (s: Snapshot) => void;
  /** Whether a live source shows the draft screen; null when nothing is being watched. */
  onScreen: (draft: boolean | null) => void;
  onTeach: (hit: LocalHit) => void;
  onLaunch: (l: Launch) => void;
}) {
  const { roster, maps, name, mapName } = useApp();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [still, setStill] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const onSnapRef = useRef(onSnapshot);
  onSnapRef.current = onSnapshot;
  const onScreenRef = useRef(onScreen);
  onScreenRef.current = onScreen;
  const [input, setInputState] = useState<Input>(() => (!STANDALONE && localStorage.getItem(INPUT_KEY) === 'phone' ? 'phone' : 'share'));
  const [phoneOn, setPhoneOn] = useState(false);
  const [phone, setPhone] = useState<PhoneStatus | null>(null);
  const phoneCanvas = useRef<HTMLCanvasElement>(null);

  const source = useCallback((): FrameSource | null => {
    const v = videoRef.current;
    if (stream && v && v.videoWidth) return v;
    const p = phoneCanvas.current;
    if (phoneOn && p && p.width > 2) return p;
    return still;
  }, [stream, still, phoneOn]);
  const live = !!stream || phoneOn;
  useEffect(() => {
    if (!live) onScreenRef.current(null);
  }, [live]);

  const stop = useCallback(() => {
    setStream((s) => {
      s?.getTracks().forEach((track) => track.stop());
      return null;
    });
  }, []);

  // ---------------- local recognition ----------------
  const [recognizer, setRecognizer] = useState<Recognizer | null>(null);
  const [loading, setLoading] = useState('');
  const [calib, setCalib] = useState<Calibration | null>(null);
  const [calibFrame, setCalibFrame] = useState<HTMLCanvasElement | null>(null);
  const [results, setResults] = useState<Shown[]>([]);
  const [mapRes, setMapRes] = useState<MapRead | null>(null);
  const unnamed = useRef(0);
  const [order, setOrder] = useState<OrderRead | null>(null);
  const [took, setTook] = useState(0);
  const [ready, setReady] = useState(false);
  const [autoApply, setAutoApply] = useState(true);
  const [requireLock, setRequireLock] = useState(true);
  const [draftOnly, setDraftOnly] = useState(true);
  const [notDraft, setNotDraft] = useState(false);
  const [teach, setTeach] = useState<string | null>(null);

  // Fonts for reading the map name and the pick numbers.
  useEffect(() => {
    if (!maps.length) return;
    let on = true;
    Promise.all([prepareTitles(maps), prepareDigits()])
      .then(() => on && setReady(true))
      .catch((e) => on && setError(t(`글꼴을 불러오지 못했어요: ${(e as Error).message}`, `Could not load the font: ${(e as Error).message}`)));
    return () => {
      on = false;
    };
  }, [maps]);

  useEffect(() => {
    if (recognizer || !roster.length) return;
    let cancelled = false;
    setLoading(t('초상화 불러오는 중…', 'Loading portraits…'));
    api
      .templates()
      .then((taught) => Recognizer.create(roster, taught))
      .then((r) => {
        if (cancelled) return;
        setRecognizer(r);
        setLoading('');
      })
      .catch((e) => setLoading(t(`불러오기 실패: ${e.message}`, `Loading failed: ${e.message}`)));
    return () => {
      cancelled = true;
    };
  }, [roster, recognizer]);

  const reader = useMemo(() => (recognizer ? new FrameReader(recognizer) : null), [recognizer]);
  const runLocal = useCallback(
    (raw: FrameSource, live: boolean) => {
      if (!reader || !ready) return;
      const r = reader.read(raw, { live, requireLock, draftOnly });
      if (!r) return;
      setNotDraft(!r.draft);
      setMapRes(r.map);
      if (r.map && !r.map.map && ++unnamed.current === 8) void titleUnread(maps);
      setOrder(r.order);
      setResults(r.results.map((x) => ({ ...x, thumb: r.thumb(x.slot.id) })));
      if (live) onScreenRef.current(r.draft);
      if (!r.draft) return setTeach(null);
      if (reader.calib !== calib) setCalib(reader.calib);
      setTook(Math.round(r.ms));
      if (autoApply && r.snapshot) onSnapRef.current(r.snapshot);
    },
    [reader, ready, calib, autoApply, requireLock, draftOnly, maps],
  );

  const runRef = useRef(runLocal);
  runRef.current = runLocal;
  useEffect(() => {
    if (!stream) return;
    let on = true;
    void (async () => {
      while (on) {
        const t = performance.now();
        const v = videoRef.current;
        if (v?.videoWidth) runRef.current(v, true);
        await sleep(Math.max(150, 800 - (performance.now() - t)));
      }
    })();
    return () => {
      on = false;
    };
  }, [stream]);

  // ---------------- phone screen without screen sharing ----------------
  useEffect(() => {
    if (!phoneOn) return;
    let on = true;
    let fresh = false;
    let pictures = 0;
    let since = Date.now();
    const ac = new AbortController();
    const lost = (error: string | null) => {
      if (!on) return;
      reader?.clear();
      setResults([]);
      onScreenRef.current(null);
      setPhone((p) => (p ? { ...p, connected: false, error } : p));
    };

    /** Recognises the newest picture, at a pace that leaves the PC room to breathe. */
    const recognise = async () => {
      while (on) {
        const c = phoneCanvas.current;
        if (fresh && c && c.width > 2) {
          fresh = false;
          runRef.current(c, true);
        }
        await sleep(400);
      }
    };

    /** Screenshots one by one: the fallback when the video cannot be used. */
    const screenshots = async () => {
      let seq = 0;
      let checked = 0;
      while (on) {
        try {
          if (Date.now() - checked > 1500) {
            let s = await api.phoneStatus();
            // The server restarted or another tab stopped it: start over.
            if (!s.running && on) {
              s = await api.phoneStart();
              seq = 0;
            }
            if (s.seq < seq) seq = 0;
            checked = Date.now();
            if (on) s.connected ? setPhone(s) : lost(s.error);
          }
          const f = await api.phoneFrame(seq);
          if (f && on) {
            seq = f.seq;
            const bmp = await createImageBitmap(f.blob);
            const c = phoneCanvas.current;
            if (c) {
              const k = Math.min(1, 900 / bmp.height);
              c.width = Math.round(bmp.width * k);
              c.height = Math.round(bmp.height * k);
              c.getContext('2d', { willReadFrequently: true })!.drawImage(bmp, 0, 0, c.width, c.height);
              fresh = true;
            }
            bmp.close();
          }
        } catch (e) {
          lost(t(`서버에 연결하는 중… (${(e as Error).message})`, `Connecting to the server… (${(e as Error).message})`));
          await sleep(1500);
        }
        await sleep(200);
      }
    };

    const watch = async () => {
      let video = videoSupported();
      while (on && video) {
        try {
          const c = phoneCanvas.current;
          if (!c) break;
          const how = await playPhone(c, ac.signal, () => {
            fresh = true;
            pictures++;
          });
          if (how === 'unsupported') video = false;
          else lost(t('영상이 끊겨서 다시 연결하는 중…', 'The video stopped, connecting again…'));
        } catch (e) {
          lost(e instanceof TypeError ? t('서버에 다시 연결하는 중…', 'Connecting to the server again…') : (e as Error).message);
        }
        if (on && video) await sleep(1500);
      }
      if (on) await screenshots();
    };

    /** Tells the server someone is watching, and shows how fast pictures arrive. */
    const report = async () => {
      while (on) {
        await sleep(1500);
        if (!on || !pictures) continue;
        const fps = (pictures * 1000) / (Date.now() - since);
        pictures = 0;
        since = Date.now();
        try {
          const s = await api.phoneStatus();
          if (on) setPhone({ ...s, connected: true, error: null, format: 'video', ms: 1000 / fps });
        } catch {
          /* the stream itself reports a lost server */
        }
      }
    };
    void recognise();
    void watch();
    void report();
    return () => {
      on = false;
      ac.abort();
      void api.phoneStop().catch(() => {});
    };
  }, [phoneOn]);

  const startPhone = async () => {
    setError('');
    try {
      const s = await api.phoneStatus();
      setPhone(s);
      if (!s.available) return setError(t('adb를 찾지 못했어요. scrcpy가 설치돼 있는지 확인해 주세요.', 'adb was not found. Please check that scrcpy is installed.'));
      reader?.clear();
      setPhoneOn(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const setInput = (i: Input) => {
    setInputState(i);
    localStorage.setItem(INPUT_KEY, i);
    setError('');
    if (i === 'share') setPhoneOn(false);
    else stop();
  };

  const rerun = () => {
    const src = source();
    if (src) runLocal(src, false);
  };

  const openCalibration = () => {
    const src = source();
    if (!src) {
      setError(t('먼저 화면 공유나 폰 직접 읽기를 시작하거나 스크린샷을 붙여넣으세요.', 'First start sharing the screen or reading the phone, or paste a screenshot.'));
      return;
    }
    setError('');
    setCalibFrame(snapshot(src));
  };

  const saveCalib = (c: Calibration) => {
    saveCalibration(c);
    if (reader) reader.calib = c;
    setCalib(c);
    setCalibFrame(null);
    reader?.clear();
    setTimeout(rerun, 0);
  };

  const resetCalib = () => {
    const src = source();
    if (!src) return;
    const { w, h } = frameSize(src);
    clearCalibration(w / h);
    if (reader) reader.calib = null;
    setCalib(null);
    setCalibFrame(null);
    reader?.clear();
    setTimeout(rerun, 0);
  };

  const teachAs = async (r: Shown, key: string) => {
    if (!recognizer) return;
    const kind = r.slot.kind === 'bans' ? 'ban' : 'pick';
    try {
      const { id } = await api.addTemplate({ brawler: key, image: r.thumb, note: r.slot.label, kind });
      await recognizer.addTaught({ id, brawler: key, image: r.thumb, note: r.slot.label, kind });
      if (key !== EMPTY_KEY) onTeach({ kind: r.slot.kind, i: r.slot.i, key });
      setTeach(null);
      setNotice(key === EMPTY_KEY ? t(`${r.slot.label}: 빈 칸으로 학습했어요.`, `${r.slot.label}: learned as empty.`) : t(`${r.slot.label}: ${name(key)} 그림을 학습했어요.`, `${r.slot.label}: learned the picture of ${name(key)}.`));
      rerun();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // ---------------- sources ----------------
  useEffect(() => () => stop(), [stop]);

  const start = async () => {
    setError('');
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
      s.getVideoTracks()[0]?.addEventListener('ended', () => {
        stop();
        setError(t('화면 공유가 끊겼어요. 폰 미러 창이 닫혔다면 다시 켠 뒤 공유를 시작해 주세요.', 'Screen sharing stopped. If the phone mirror window was closed, open it again and share again.'));
      });
      const v = videoRef.current!;
      v.srcObject = s;
      await v.play();
      reader?.clear();
      setStream(s);
    } catch (e) {
      if ((e as DOMException)?.name !== 'NotAllowedError') setError(e instanceof Error ? e.message : String(e));
    }
  };

  const useStill = useCallback(
    async (file: Blob) => {
      const img = await fileToImage(file);
      setStill(img);
      setNotice('');
      runLocal(img, false);
    },
    [runLocal],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!visible) return;
      const file = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile();
      if (!file) return;
      e.preventDefault();
      void useStill(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [useStill, visible]);

  // Re-run on a pasted screenshot once the recognizer is ready.
  useEffect(() => {
    if (recognizer && ready && still && !live) runLocal(still, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recognizer, ready, draftOnly, requireLock]);

  const onFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (f?.type.startsWith('image/')) void useStill(f);
  };

  const byKind = useMemo(() => {
    const g = { allyBans: [] as Shown[], enemyBans: [] as Shown[], ally: [] as Shown[], enemy: [] as Shown[] };
    for (const r of results) {
      if (r.slot.kind === 'bans') (r.slot.i < 3 ? g.allyBans : g.enemyBans).push(r);
      else g[r.slot.kind].push(r);
    }
    return g;
  }, [results]);

  const counts = recognizer?.counts;
  const status =
    loading ||
    (phoneOn && !phone?.connected
      ? t('폰 찾는 중…', 'Looking for the phone…')
      : notDraft && (live || still)
        ? t('밴/픽 화면이 아님 · 기다리는 중', 'Not the ban/pick screen · waiting')
        : live
          ? t('자동 인식 중', 'Reading')
          : still
            ? t('스크린샷 인식됨', 'Screenshot read')
            : t('대기', 'Idle'));

  const begin = useRef<() => void>(() => {});
  begin.current = () => void (input === 'phone' ? startPhone() : start());
  const canStart = input === 'phone' || CAN_SHARE;
  useEffect(() => onLaunch({ start: canStart ? () => begin.current() : null, live, status }), [canStart, live, status, onLaunch]);

  const cell = (r: Shown) => {
    const wish = r.key && r.locked === false;
    const cls = r.key ? (wish ? ' wish' : ' ok') : '';
    const title = `${r.slot.label}: ${r.best ? `${name(r.best)} ${(r.score * 100).toFixed(0)}` : '-'}${wish ? (r.slot.kind === 'bans' ? t(' (⊘ 전 · 고민 중인 밴)', ' (no ⊘ yet · ban being considered)') : t(' (확정 전 · 희망 픽)', ' (not locked · wished pick)')) : ''}${t(' — 눌러서 고치기/학습', ' · tap to fix or teach')}`;
    return (
      <div key={r.slot.id} className="strip-cell-wrap">
        <button className={`strip-cell${cls}${teach === r.slot.id ? ' sel' : ''}`} onClick={() => setTeach(teach === r.slot.id ? null : r.slot.id)} title={title}>
          <img src={r.thumb} alt="" />
          {r.key ? <Avatar k={r.key} size={26} /> : <span className="unknown">?</span>}
          <span className="score">{wish ? t('희망', 'wish') : (r.score * 100).toFixed(0)}</span>
        </button>
        {teach === r.slot.id && (
          <TeachPicker
            thumb={r.thumb}
            guess={r.best}
            isBan={r.slot.kind === 'bans'}
            onPick={(k) => teachAs(r, k)}
            onEmpty={() => teachAs(r, EMPTY_KEY)}
            onClose={() => setTeach(null)}
          />
        )}
      </div>
    );
  };

  return (
    <section
      className={`panel capture${dragOver ? ' drag' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        onFiles(e.dataTransfer.files);
      }}
    >
      <header className="panel-head">
        <h3>{t('화면 인식', 'Screen reading')}</h3>
        <span className={`dot ${loading || (phoneOn && !phone?.connected) ? 'busy' : live ? 'on' : 'off'}`} />
        <span className="muted small">{status}</span>
      </header>

      {!STANDALONE && (
        <div className="seg input-seg">
          <button className={input === 'share' ? 'on' : ''} onClick={() => setInput('share')}>
            {t('화면 공유로 읽기', 'Read a shared screen')}
          </button>
          <button className={input === 'phone' ? 'on' : ''} onClick={() => setInput('phone')}>
            {t('폰 직접 읽기 (공유 없이)', 'Read the phone directly (no sharing)')}
          </button>
        </div>
      )}
      <div className="capture-row">
        {input === 'phone' ? (
          phoneOn ? (
            <button className="btn" onClick={() => setPhoneOn(false)}>
              {t('폰 읽기 중지', 'Stop reading the phone')}
            </button>
          ) : (
            <button className="btn primary" onClick={startPhone}>
              {t('폰 읽기 시작', 'Start reading the phone')}
            </button>
          )
        ) : stream ? (
          <button className="btn" onClick={stop}>
            {t('공유 중지', 'Stop sharing')}
          </button>
        ) : !CAN_SHARE ? null : (
          <button className="btn primary" onClick={start}>
            {t('화면 공유 시작', 'Start sharing the screen')}
          </button>
        )}
        <label className="btn ghost file">
          {t('스크린샷 열기', 'Open a screenshot')}
          <input type="file" accept="image/*" hidden onChange={(e) => onFiles(e.target.files)} />
        </label>
        <button className="btn" onClick={openCalibration} disabled={!recognizer}>
          {t('인식 영역 조정', 'Adjust the reading areas')}
        </button>
      </div>

      <div className="capture-opts small">
        <label>
          <input type="checkbox" checked={autoApply} onChange={(e) => setAutoApply(e.target.checked)} /> {t('보드에 자동 반영', 'Fill the board by itself')}
        </label>
        <label title={t("우리 팀 카드는 확정 전에도 '하고 싶은 브롤러'가 보입니다. 초록 ✓가 뜬 픽과 빨간 ⊘가 뜬 밴만 반영합니다.", 'Our team’s cards show wished brawlers before they lock in. Only picks with a green ✓ and bans with a red ⊘ count.')}>
          <input type="checkbox" checked={requireLock} onChange={(e) => setRequireLock(e.target.checked)} /> {t('확정(✓·⊘)만', 'Locked only (✓·⊘)')}
        </label>
        <label title={t('로비·전투 등 다른 화면에서는 보드를 건드리지 않습니다. 화면이 어긋나 밴/픽 화면인데도 인식이 안 되면 꺼 보세요.', 'Other screens such as the lobby or a battle leave the board alone. Turn this off if the ban/pick screen is not recognised.')}>
          <input type="checkbox" checked={draftOnly} onChange={(e) => setDraftOnly(e.target.checked)} /> {t('밴/픽 화면에서만', 'Ban/pick screen only')}
        </label>
        {counts && (
          <span className="muted">
            {t(`픽 초상화 ${counts.pick}장 · 밴 이모지 ${counts.emoji}장 · 맵 이름 ${maps.length}개`, `${counts.pick} portraits · ${counts.emoji} ban emoji · ${maps.length} map names`)}
            {took > 0 && results.length > 0 && t(` · 인식 ${took}ms`, ` · read in ${took} ms`)}
          </span>
        )}
      </div>
      <p className="muted small">
        {!CAN_SHARE
          ? t(
              '폰 브라우저는 다른 앱의 화면을 볼 수 없어요. 경쟁전 화면을 캡처해 ‘스크린샷 열기’로 넣거나, 위의 칸을 눌러 직접 채워 주세요. 자동으로 읽으려면 안드로이드 앱을 쓰세요. ',
              'A phone browser cannot see other apps. Capture the ranked screen and add it with “Open a screenshot”, or tap the slots above to fill them in. To read it by itself, use the Android app. ',
            )
          : input === 'phone'
            ? t(
                '휴대폰의 무선 디버깅이 켜져 있고 같은 Wi-Fi이면 한 번 페어링한 폰을 자동으로 찾아 화면을 직접 읽어요. 폰 미러 창도 화면 공유도 필요 없고, 화면은 이 PC 메모리에만 잠깐 두고 저장하지 않아요.',
                'With wireless debugging on and the same Wi-Fi, a phone paired once is found and read directly. No mirror window or sharing is needed, and the screen only passes through this PC’s memory, never saved. ',
              )
            : t('폰 미러 창을 공유하면 브라우저 안에서 읽어요. ', 'Share the phone mirror window and it is read inside the browser. ')}
        <b>{t('맵·픽 순서·밴·픽이 자동', 'Map, pick order, bans and picks')}</b>
        {t(
          '으로 채워지고 새 판이 시작되면 보드도 자동으로 비워집니다. 스킨처럼 ‘?’로 나오는 칸만 눌러서 알려주세요.',
          ' fill in by themselves, and the board clears when a new game starts. Only tap the slots that show “?”, such as skins.',
        )}
      </p>
      {phoneOn && (
        <p className={`small ${phone?.connected ? 'ok-note' : 'warn'}`}>
          {phone?.connected
            ? phone.format === 'video'
              ? t(`폰 연결됨 · 영상 전송 · 초당 ${(1000 / phone.ms).toFixed(1)}장`, `Phone connected · video · ${(1000 / phone.ms).toFixed(1)} frames a second`)
              : t(`폰 연결됨 · 화면 한 장 ${(phone.ms / 1000).toFixed(1)}초 · ${phone.format.toUpperCase()}`, `Phone connected · ${(phone.ms / 1000).toFixed(1)} s a screen · ${phone.format.toUpperCase()}`) +
                (phone.reconnects ? ` · ${t(`재연결 ${phone.reconnects}회`, `reconnected ${phone.reconnects} times`)}` : '')
            : (phone?.error ?? t('폰을 찾는 중이에요…', 'Looking for the phone…'))}
        </p>
      )}

      <canvas ref={phoneCanvas} width={2} height={2} className={phoneOn && phone?.connected ? 'preview' : 'hidden'} />
      <video ref={videoRef} className={stream ? 'preview' : 'hidden'} muted playsInline />
      {error && <p className="error small">{error}</p>}
      {notice && <p className="ok-note small">{notice}</p>}

      {results.length > 0 && (
        <div className="slot-strip">
          <div className="strip-group ally">
            <span className="label">{t('우리', 'Ours')}</span>
            {byKind.ally.map(cell)}
            <span className="strip-sep">{t('밴', 'Bans')}</span>
            {byKind.allyBans.map(cell)}
          </div>
          <div className="strip-group enemy">
            <span className="label">{t('상대', 'Enemy')}</span>
            {byKind.enemy.map(cell)}
            <span className="strip-sep">{t('밴', 'Bans')}</span>
            {byKind.enemyBans.map(cell)}
          </div>
          <div className="strip-group read small">
            <span className="label">{t('화면', 'Screen')}</span>
            <span className={mapRes?.map ? '' : 'muted'}>{t('맵', 'Map')} {mapRes?.map ? mapName(mapRes.map) : t('읽는 중…', 'reading…')}</span>
            <span className={order?.firstPick ? '' : 'muted'}>
              {t('순서', 'Order')}{' '}
              {order
                ? t(`우리 ${order.ally.map((n) => n ?? '·').join(' ')} / 상대 ${order.enemy.map((n) => n ?? '·').join(' ')}`, `ours ${order.ally.map((n) => n ?? '·').join(' ')} / enemy ${order.enemy.map((n) => n ?? '·').join(' ')}`)
                : t('읽는 중…', 'reading…')}
            </span>
            {order?.mySeat != null && <span>{t(`내 자리 ${order.mySeat + 1}번째 카드`, `My seat: card ${order.mySeat + 1}`)}</span>}
          </div>
        </div>
      )}

      {calibFrame && (
        <CalibrateModal
          frame={calibFrame}
          initial={calib && Math.abs(calib.aspect - calibFrame.width / calibFrame.height) < 0.03 ? calib : loadCalibration(calibFrame.width / calibFrame.height, calibFrame.width, calibFrame.height)}
          recognizer={recognizer}
          onSave={saveCalib}
          onReset={resetCalib}
          onClose={() => setCalibFrame(null)}
        />
      )}
    </section>
  );
}

function TeachPicker({
  thumb,
  guess,
  isBan,
  onPick,
  onEmpty,
  onClose,
}: {
  thumb: string;
  guess: string | null;
  isBan: boolean;
  onPick: (key: string) => void;
  onEmpty: () => void;
  onClose: () => void;
}) {
  const { roster, name } = useApp();
  const [q, setQ] = useState('');
  const list = roster.filter((b) => matchesQuery(b, q)).slice(0, 24);
  return (
    <div className="teach" onMouseDown={(e) => e.stopPropagation()}>
      <div className="teach-head">
        <img src={thumb} alt="" />
        <div className="small">
          {isBan ? t('이 밴 아이콘은 어떤 브롤러인가요?', 'Which brawler is this ban icon?') : t('이 칸은 어떤 브롤러인가요?', 'Which brawler is in this slot?')}
          <div className="muted">{guess && guess !== EMPTY_KEY ? t(`지금 추측: ${name(guess)}`, `Current guess: ${name(guess)}`) : t('추측 없음', 'No guess')}</div>
        </div>
        <button className="x" onClick={onClose}>
          ×
        </button>
      </div>
      <input
        autoFocus
        className="search"
        placeholder={t('이름·초성 검색 후 Enter', 'Search a name, then Enter')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && list[0]) onPick(list[0].key);
          if (e.key === 'Escape') onClose();
        }}
      />
      <div className="teach-grid">
        {list.map((b) => (
          <button key={b.key} onClick={() => onPick(b.key)} title={b.name}>
            <Avatar k={b.key} size={34} />
            <span>{name(b.key)}</span>
          </button>
        ))}
      </div>
      <button className="btn ghost small-btn" onClick={onEmpty}>
        {t('빈 칸이에요 (아무도 없음)', 'It is empty (nobody)')}
      </button>
    </div>
  );
}
