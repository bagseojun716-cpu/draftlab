import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PhoneStatus, VisionResult } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { difference, fileToImage, signature, toDataUrl } from '../lib/capture.ts';
import type { LocalHit, Snapshot } from '../lib/board.ts';
import { FrameReader } from '../lib/frameReader.ts';
import { type MapRead, prepareMapNames } from '../lib/mapTitle.ts';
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

type Mode = 'local' | 'claude';
type Input = 'share' | 'phone';
/** Phone browsers cannot show another app's screen to a page. */
const CAN_SHARE = !!navigator.mediaDevices?.getDisplayMedia;
const INPUT_KEY = 'draftlab.input';
const MODE_KEY = 'draftlab.recMode';

const SCREEN_LABEL: Record<VisionResult['screen'], string> = {
  ban_phase: '밴 단계',
  pick_phase: '픽 단계',
  map_select: '맵 선택',
  result: '결과 화면',
  not_draft: '드래프트 화면 아님',
};

function snapshot(src: FrameSource): HTMLCanvasElement {
  const { w, h } = frameSize(src);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(src, 0, 0, w, h);
  return c;
}

type Shown = SlotResult & { thumb: string };

export function CapturePanel({
  visionEnabled,
  visible,
  onVision,
  onSnapshot,
  onScreen,
  onTeach,
}: {
  visionEnabled: boolean;
  /** false while another tab of the app is open. */
  visible: boolean;
  onVision: (r: VisionResult) => void;
  onSnapshot: (s: Snapshot) => void;
  /** Whether a live source shows the draft screen; null when nothing is being watched. */
  onScreen: (draft: boolean | null) => void;
  onTeach: (hit: LocalHit) => void;
}) {
  const { roster, maps, name } = useApp();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [mode, setModeState] = useState<Mode>(() => (!STANDALONE && localStorage.getItem(MODE_KEY) === 'claude' ? 'claude' : 'local'));
  const setMode = (m: Mode) => {
    setModeState(m);
    localStorage.setItem(MODE_KEY, m);
  };
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [still, setStill] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const onSnapRef = useRef(onSnapshot);
  onSnapRef.current = onSnapshot;
  const onScreenRef = useRef(onScreen);
  onScreenRef.current = onScreen;
  const onVisionRef = useRef(onVision);
  onVisionRef.current = onVision;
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
      s?.getTracks().forEach((t) => t.stop());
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
    Promise.all([prepareMapNames(maps.map((m) => m.name)), prepareDigits()])
      .then(() => on && setReady(true))
      .catch((e) => on && setError(`글꼴을 불러오지 못했어요: ${(e as Error).message}`));
    return () => {
      on = false;
    };
  }, [maps]);

  useEffect(() => {
    if (mode !== 'local' || recognizer || !roster.length) return;
    let cancelled = false;
    setLoading('초상화 불러오는 중…');
    api
      .templates()
      .then((t) => Recognizer.create(roster, t))
      .then((r) => {
        if (cancelled) return;
        setRecognizer(r);
        setLoading('');
      })
      .catch((e) => setLoading(`불러오기 실패: ${e.message}`));
    return () => {
      cancelled = true;
    };
  }, [mode, roster, recognizer]);

  const reader = useMemo(() => (recognizer ? new FrameReader(recognizer) : null), [recognizer]);
  const runLocal = useCallback(
    (raw: FrameSource, live: boolean) => {
      if (!reader || !ready) return;
      const r = reader.read(raw, { live, requireLock, draftOnly });
      if (!r) return;
      setNotDraft(!r.draft);
      setMapRes(r.map);
      setOrder(r.order);
      setResults(r.results.map((x) => ({ ...x, thumb: r.thumb(x.slot.id) })));
      if (live) onScreenRef.current(r.draft);
      if (!r.draft) return setTeach(null);
      if (reader.calib !== calib) setCalib(reader.calib);
      setTook(Math.round(r.ms));
      if (autoApply && r.snapshot) onSnapRef.current(r.snapshot);
    },
    [reader, ready, calib, autoApply, requireLock, draftOnly],
  );

  const runRef = useRef(runLocal);
  runRef.current = runLocal;
  useEffect(() => {
    if (mode !== 'local' || !stream) return;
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
  }, [mode, stream]);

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
          lost(`서버에 연결하는 중… (${(e as Error).message})`);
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
          else lost('영상이 끊겨서 다시 연결하는 중…');
        } catch (e) {
          lost(e instanceof TypeError ? '서버에 다시 연결하는 중…' : (e as Error).message);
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
      if (!s.available) return setError('adb를 찾지 못했어요. scrcpy가 설치돼 있는지 확인해 주세요.');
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
      setError('먼저 화면 공유나 폰 직접 읽기를 시작하거나 스크린샷을 붙여넣으세요.');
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
      setNotice(key === EMPTY_KEY ? `${r.slot.label}: 빈 칸으로 학습했어요.` : `${r.slot.label}: ${name(key)} 그림을 학습했어요.`);
      rerun();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // ---------------- Claude recognition ----------------
  const [busy, setBusy] = useState(false);
  const [autoClaude, setAutoClaude] = useState(true);
  const [sensitivity, setSensitivity] = useState(3);
  const [last, setLast] = useState<VisionResult | null>(null);
  const [calls, setCalls] = useState(0);
  const busyRef = useRef(false);
  const sentSig = useRef<Uint8Array | null>(null);
  const prevSig = useRef<Uint8Array | null>(null);
  const lastSent = useRef(0);

  const runClaude = useCallback(
    async (src: HTMLVideoElement | HTMLImageElement) => {
      if (busyRef.current || !visionEnabled) return;
      busyRef.current = true;
      setBusy(true);
      setError('');
      try {
        sentSig.current = signature(src);
        lastSent.current = Date.now();
        const res = await api.vision(toDataUrl(src));
        setCalls((c) => c + 1);
        setLast(res);
        onVisionRef.current(res);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [visionEnabled],
  );

  useEffect(() => {
    if (mode !== 'claude' || !stream || !autoClaude) return;
    const id = setInterval(() => {
      const v = videoRef.current;
      if (!v || busyRef.current || Date.now() - lastSent.current < 2500) return;
      const sig = signature(v);
      const settled = difference(sig, prevSig.current) < 1.5;
      prevSig.current = sig;
      if (settled && difference(sig, sentSig.current) > sensitivity) void runClaude(v);
    }, 1200);
    return () => clearInterval(id);
  }, [mode, stream, autoClaude, sensitivity, runClaude]);

  useEffect(() => {
    if (mode === 'claude') setPhoneOn(false);
  }, [mode]);

  // ---------------- sources ----------------
  useEffect(() => () => stop(), [stop]);

  const start = async () => {
    setError('');
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
      s.getVideoTracks()[0]?.addEventListener('ended', () => {
        stop();
        setError('화면 공유가 끊겼어요. 폰 미러 창이 닫혔다면 다시 켠 뒤 공유를 시작해 주세요.');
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
      if (mode === 'claude') return void runClaude(img);
      runLocal(img, false);
    },
    [mode, runClaude, runLocal],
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
    if (mode === 'local' && recognizer && ready && still && !live) runLocal(still, false);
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
    mode === 'claude'
      ? busy
        ? '분석 중…'
        : stream
          ? autoClaude
            ? '자동 감지 중'
            : '공유 중'
          : '대기'
      : loading ||
        (phoneOn && !phone?.connected
          ? '폰 찾는 중…'
          : notDraft && (live || still)
            ? '밴/픽 화면이 아님 · 기다리는 중'
            : live
              ? '자동 인식 중'
              : still
                ? '스크린샷 인식됨'
                : '대기');

  const cell = (r: Shown) => {
    const wish = r.key && r.locked === false;
    const cls = r.key ? (wish ? ' wish' : ' ok') : '';
    const title = `${r.slot.label}: ${r.best ? `${name(r.best)} ${(r.score * 100).toFixed(0)}점` : '-'}${wish ? (r.slot.kind === 'bans' ? ' (⊘ 전 · 고민 중인 밴)' : ' (확정 전 · 희망 픽)') : ''} — 눌러서 고치기/학습`;
    return (
      <div key={r.slot.id} className="strip-cell-wrap">
        <button className={`strip-cell${cls}${teach === r.slot.id ? ' sel' : ''}`} onClick={() => setTeach(teach === r.slot.id ? null : r.slot.id)} title={title}>
          <img src={r.thumb} alt="" />
          {r.key ? <Avatar k={r.key} size={26} /> : <span className="unknown">?</span>}
          <span className="score">{wish ? '희망' : (r.score * 100).toFixed(0)}</span>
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
        <h3>화면 인식</h3>
        <span className={`dot ${busy || loading || (phoneOn && !phone?.connected) ? 'busy' : live ? 'on' : 'off'}`} />
        <span className="muted small">{status}</span>
        {!STANDALONE && (
          <div className="seg push">
            <button className={mode === 'local' ? 'on' : ''} onClick={() => setMode('local')}>
              무료 로컬
            </button>
            <button className={mode === 'claude' ? 'on' : ''} onClick={() => setMode('claude')}>
              Claude
            </button>
          </div>
        )}
      </header>

      {mode === 'local' && !STANDALONE && (
        <div className="seg input-seg">
          <button className={input === 'share' ? 'on' : ''} onClick={() => setInput('share')}>
            화면 공유로 읽기
          </button>
          <button className={input === 'phone' ? 'on' : ''} onClick={() => setInput('phone')}>
            폰 직접 읽기 (공유 없이)
          </button>
        </div>
      )}
      <div className="capture-row">
        {mode === 'local' && input === 'phone' ? (
          phoneOn ? (
            <button className="btn" onClick={() => setPhoneOn(false)}>
              폰 읽기 중지
            </button>
          ) : (
            <button className="btn primary" onClick={startPhone}>
              폰 읽기 시작
            </button>
          )
        ) : stream ? (
          <button className="btn" onClick={stop}>
            공유 중지
          </button>
        ) : !CAN_SHARE ? null : (
          <button className="btn primary" onClick={start} disabled={mode === 'claude' && !visionEnabled}>
            화면 공유 시작
          </button>
        )}
        <label className="btn ghost file">
          스크린샷 열기
          <input type="file" accept="image/*" hidden onChange={(e) => onFiles(e.target.files)} />
        </label>
        {mode === 'local' ? (
          <button className="btn" onClick={openCalibration} disabled={!recognizer}>
            인식 영역 조정
          </button>
        ) : (
          <button className="btn" disabled={!stream || busy} onClick={() => videoRef.current && runClaude(videoRef.current)}>
            지금 분석
          </button>
        )}
      </div>

      {mode === 'local' ? (
        <>
          <div className="capture-opts small">
            <label>
              <input type="checkbox" checked={autoApply} onChange={(e) => setAutoApply(e.target.checked)} /> 보드에 자동 반영
            </label>
            <label title="우리 팀 카드는 확정 전에도 '하고 싶은 브롤러'가 보입니다. 초록 ✓가 뜬 픽과 빨간 ⊘가 뜬 밴만 반영합니다.">
              <input type="checkbox" checked={requireLock} onChange={(e) => setRequireLock(e.target.checked)} /> 확정(✓·⊘)만
            </label>
            <label title="로비·전투 등 다른 화면에서는 보드를 건드리지 않습니다. 화면이 어긋나 밴/픽 화면인데도 인식이 안 되면 꺼 보세요.">
              <input type="checkbox" checked={draftOnly} onChange={(e) => setDraftOnly(e.target.checked)} /> 밴/픽 화면에서만
            </label>
            {counts && (
              <span className="muted">
                픽 초상화 {counts.pick}장 · 밴 이모지 {counts.emoji}장 · 맵 이름 {maps.length}개
                {took > 0 && results.length > 0 && ` · 인식 ${took}ms`}
              </span>
            )}
          </div>
          <p className="muted small">
            {!CAN_SHARE
              ? '폰 브라우저는 다른 앱의 화면을 볼 수 없어요. 경쟁전 화면을 캡처해 ‘스크린샷 열기’로 넣거나, 위의 칸을 눌러 직접 채워 주세요. 자동으로 읽으려면 안드로이드 앱을 쓰세요. '
              : input === 'phone'
              ? '휴대폰의 무선 디버깅이 켜져 있고 같은 Wi-Fi이면 한 번 페어링한 폰을 자동으로 찾아 화면을 직접 읽어요. 폰 미러 창도 화면 공유도 필요 없고, 화면은 이 PC 메모리에만 잠깐 두고 저장하지 않아요.'
              : '폰 미러 창을 공유하면 브라우저 안에서 읽어요. '}
            <b>맵·픽 순서·밴·픽이 자동</b>으로 채워지고 새 판이 시작되면 보드도 자동으로 비워집니다. 스킨처럼 ‘?’로 나오는 칸만 눌러서
            알려주세요.
          </p>
          {phoneOn && (
            <p className={`small ${phone?.connected ? 'ok-note' : 'warn'}`}>
              {phone?.connected
                ? phone.format === 'video'
                  ? `폰 연결됨 · 영상 전송 · 초당 ${(1000 / phone.ms).toFixed(1)}장`
                  : `폰 연결됨 · 화면 한 장 ${(phone.ms / 1000).toFixed(1)}초 · ${phone.format.toUpperCase()}${phone.reconnects ? ` · 재연결 ${phone.reconnects}회` : ''}`
                : (phone?.error ?? '폰을 찾는 중이에요…')}
            </p>
          )}
        </>
      ) : !visionEnabled ? (
        <p className="muted small">
          Claude 인식은 <code>.env</code>에 <code>ANTHROPIC_API_KEY</code>가 있어야 합니다(유료). 무료로 쓰려면 ‘무료 로컬’을 고르세요.
        </p>
      ) : (
        <div className="capture-opts small">
          <label>
            <input type="checkbox" checked={autoClaude} onChange={(e) => setAutoClaude(e.target.checked)} /> 화면이 바뀌면 자동 분석
          </label>
          <label title="낮을수록 작은 변화에도 분석합니다 (호출 수 증가)">
            민감도
            <input type="range" min={1} max={10} step={0.5} value={11 - sensitivity} onChange={(e) => setSensitivity(11 - Number(e.target.value))} />
          </label>
          {calls > 0 && <span className="muted">분석 {calls}회</span>}
        </div>
      )}

      <canvas ref={phoneCanvas} width={2} height={2} className={phoneOn && phone?.connected ? 'preview' : 'hidden'} />
      <video ref={videoRef} className={stream ? 'preview' : 'hidden'} muted playsInline />
      {error && <p className="error small">{error}</p>}
      {notice && <p className="ok-note small">{notice}</p>}

      {mode === 'local' && results.length > 0 && (
        <div className="slot-strip">
          <div className="strip-group ally">
            <span className="label">우리</span>
            {byKind.ally.map(cell)}
            <span className="strip-sep">밴</span>
            {byKind.allyBans.map(cell)}
          </div>
          <div className="strip-group enemy">
            <span className="label">상대</span>
            {byKind.enemy.map(cell)}
            <span className="strip-sep">밴</span>
            {byKind.enemyBans.map(cell)}
          </div>
          <div className="strip-group read small">
            <span className="label">화면</span>
            <span className={mapRes?.map ? '' : 'muted'}>맵 {mapRes?.map ?? '읽는 중…'}</span>
            <span className={order?.firstPick ? '' : 'muted'}>
              순서 {order ? `우리 ${order.ally.map((n) => n ?? '·').join(' ')} / 상대 ${order.enemy.map((n) => n ?? '·').join(' ')}` : '읽는 중…'}
            </span>
            {order?.mySeat != null && <span>내 자리 {order.mySeat + 1}번째 카드</span>}
          </div>
        </div>
      )}

      {mode === 'claude' && last && (
        <div className="vision-result small">
          <div>
            <b>{SCREEN_LABEL[last.screen]}</b>
            {last.map && <> · {last.map}</>} <span className="muted">· {(last.ms / 1000).toFixed(1)}초</span>
          </div>
          {(last.ally.length > 0 || last.enemy.length > 0) && (
            <div className="muted">
              우리 {last.ally.map(name).join(', ') || '-'} / 상대 {last.enemy.map(name).join(', ') || '-'}
              {last.bans.length > 0 && <> / 밴 {last.bans.map(name).join(', ')}</>}
            </div>
          )}
          {last.unmatched.length > 0 && <div className="warn">인식했지만 목록에 없는 이름: {last.unmatched.join(', ')}</div>}
          {last.notes && <div className="muted">{last.notes}</div>}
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
          {isBan ? '이 밴 아이콘은 어떤 브롤러인가요?' : '이 칸은 어떤 브롤러인가요?'}
          <div className="muted">{guess && guess !== EMPTY_KEY ? `지금 추측: ${name(guess)}` : '추측 없음'}</div>
        </div>
        <button className="x" onClick={onClose}>
          ×
        </button>
      </div>
      <input
        autoFocus
        className="search"
        placeholder="이름·초성 검색 후 Enter"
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
            <span>{b.ko}</span>
          </button>
        ))}
      </div>
      <button className="btn ghost small-btn" onClick={onEmpty}>
        빈 칸이에요 (아무도 없음)
      </button>
    </div>
  );
}
