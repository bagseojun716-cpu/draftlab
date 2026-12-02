import { t } from '../../../shared/i18n.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type Box,
  type Calibration,
  DEFAULT_MIN_MARGIN,
  DEFAULT_MIN_SCORE,
  frameSize,
  interpolateGroups,
  type Recognizer,
  SLOTS,
} from '../lib/recognizer.ts';
import { useApp } from '../lib/store.tsx';
import { Avatar } from './Avatar.tsx';

/**
 * One-time setup: the user drags a box over each portrait slot on a captured frame.
 * Results are shown live so they can see right away whether recognition works.
 */
export function CalibrateModal({
  frame,
  initial,
  recognizer,
  onSave,
  onReset,
  onClose,
}: {
  frame: HTMLCanvasElement;
  initial: Calibration | null;
  recognizer: Recognizer | null;
  onSave: (c: Calibration) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const { name } = useApp();
  const { w, h } = frameSize(frame);
  const aspect = w / h;
  const [boxes, setBoxes] = useState<Record<string, Box>>(initial?.boxes ?? {});
  const [sel, setSel] = useState<string>(() => SLOTS.find((s) => !initial?.boxes[s.id])?.id ?? SLOTS[0].id);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [minScore, setMinScore] = useState(initial?.minScore ?? DEFAULT_MIN_SCORE);
  const overlay = useRef<HTMLDivElement>(null);
  const imgUrl = useMemo(() => frame.toDataURL('image/jpeg', 0.92), [frame]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const calib: Calibration = { ...initial, aspect, boxes, minScore, minMargin: DEFAULT_MIN_MARGIN };
  const results = useMemo(
    () => new Map((recognizer?.recognize(frame, calib, SLOTS, false) ?? []).map((r) => [r.slot.id, r])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recognizer, frame, boxes, minScore],
  );

  const pos = (e: React.MouseEvent) => {
    const r = overlay.current!.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  const finish = () => {
    if (!drag) return;
    const box = {
      x: Math.min(drag.x0, drag.x1),
      y: Math.min(drag.y0, drag.y1),
      w: Math.abs(drag.x1 - drag.x0),
      h: Math.abs(drag.y1 - drag.y0),
    };
    setDrag(null);
    if (box.w * w < 6 || box.h * h < 6) return;
    const next = { ...boxes, [sel]: box };
    setBoxes(next);
    const following = SLOTS.slice(SLOTS.findIndex((s) => s.id === sel) + 1).find((s) => !next[s.id]);
    if (following) setSel(following.id);
  };

  const done = SLOTS.filter((s) => boxes[s.id]).length;
  const groups: [string, string[]][] = [
    [t('우리 팀 픽 (카드 위→아래)', 'Our picks (cards, top to bottom)'), ['ally-0', 'ally-1', 'ally-2']],
    [t('우리 팀 밴 (카드 오른쪽 작은 아이콘)', 'Our bans (small icons right of the cards)'), ['bans-0', 'bans-1', 'bans-2']],
    [t('상대 팀 픽 (왼→오)', 'Enemy picks (left to right)'), ['enemy-0', 'enemy-1', 'enemy-2']],
    [t('상대 팀 밴 (픽 칸 아래)', 'Enemy bans (under the pick slots)'), ['bans-3', 'bans-4', 'bans-5']],
  ];
  const lockRects = SLOTS.flatMap((s) => {
    const b = boxes[s.id];
    const l = calib.locks?.[s.id];
    return b && l ? [{ id: s.id, x: b.x + l.x * b.w, y: b.y + l.y * b.h, w: l.w * b.w, h: l.h * b.h }] : [];
  });

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal calib">
        <div className="calib-stage">
          <div className="calib-frame" style={{ aspectRatio: `${w} / ${h}` }}>
            <img src={imgUrl} alt="" draggable={false} />
            <div
              ref={overlay}
              className="calib-overlay"
              onMouseDown={(e) => {
                const p = pos(e);
                setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
              }}
              onMouseMove={(e) => drag && setDrag({ ...drag, ...((p) => ({ x1: p.x, y1: p.y }))(pos(e)) })}
              onMouseUp={finish}
              onMouseLeave={finish}
            >
              {SLOTS.map((s) => {
                const b = boxes[s.id];
                if (!b) return null;
                const r = results.get(s.id);
                return (
                  <div
                    key={s.id}
                    className={`calib-box ${s.kind}${sel === s.id ? ' sel' : ''}`}
                    style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
                  >
                    <span>
                      {s.label}
                      {r?.key ? ` · ${name(r.key)}` : ''}
                    </span>
                  </div>
                );
              })}
              {lockRects.map((l) => (
                <div
                  key={'lock-' + l.id}
                  className="calib-box lock"
                  style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%`, width: `${l.w * 100}%`, height: `${l.h * 100}%` }}
                  title={t('확정 ✓ 확인 영역', 'Where the lock ✓ is checked')}
                />
              ))}
              {drag && (
                <div
                  className="calib-box drawing"
                  style={{
                    left: `${Math.min(drag.x0, drag.x1) * 100}%`,
                    top: `${Math.min(drag.y0, drag.y1) * 100}%`,
                    width: `${Math.abs(drag.x1 - drag.x0) * 100}%`,
                    height: `${Math.abs(drag.y1 - drag.y0) * 100}%`,
                  }}
                />
              )}
            </div>
          </div>
        </div>

        <aside className="calib-side">
          <h3>{t('인식 영역 설정', 'Reading areas')}</h3>
          <p className="muted small">
            {t(
              '휴대폰 20:9 화면 기준 배치가 기본으로 잡혀 있어요. 칸이 어긋나 있으면 목록에서 칸을 고르고 화면에서 그 칸의 브롤러 얼굴 부분만 다시 드래그하세요. 점선 초록 칸은 확정 ✓를 확인하는 곳이라 픽 칸을 옮기면 같이 따라갑니다.',
              'The layout for a 20:9 phone screen is set by default. If a slot is off, choose it in the list and drag over only the brawler’s face on the screen. The dashed green box is where the lock ✓ is checked; it follows the pick slot.',
            )}
          </p>
          {groups.map(([title, ids]) => (
            <div key={title} className="calib-group">
              <div className="label">{title}</div>
              {SLOTS.filter((s) => ids.includes(s.id)).map((s) => {
                const r = results.get(s.id);
                return (
                  <div key={s.id} className={`calib-row${sel === s.id ? ' sel' : ''}`} onClick={() => setSel(s.id)}>
                    <span className={`calib-dot ${boxes[s.id] ? 'set' : ''}`} />
                    <span className="calib-label">{s.label}</span>
                    {r?.best && (
                      <span className={`calib-hit ${r.key ? '' : 'weak'}`}>
                        <Avatar k={r.best} size={22} /> {name(r.best)} {(r.score * 100).toFixed(0)}
                      </span>
                    )}
                    {boxes[s.id] && (
                      <button
                        className="x"
                        title={t('지우기', 'Delete')}
                        onClick={(e) => {
                          e.stopPropagation();
                          const n = { ...boxes };
                          delete n[s.id];
                          setBoxes(n);
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          <button className="btn ghost small-btn" onClick={() => setBoxes(interpolateGroups(boxes))}>
            {t('첫 칸·마지막 칸 사이 자동 채우기', 'Fill in between the first and last slot')}
          </button>

          <label className="calib-threshold small">
            {t(`인식 기준 ${(minScore * 100).toFixed(0)}점`, `Threshold ${(minScore * 100).toFixed(0)}`)}
            <input type="range" min={0.3} max={0.9} step={0.01} value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} />
            <span className="muted">{t('점수가 이보다 낮으면 ‘모름’으로 두고 반영하지 않습니다.', 'Below this a slot stays “unknown” and is not used.')}</span>
          </label>

          <div className="row calib-actions">
            <span className="muted small">{t(`${done}/12칸`, `${done}/12 slots`)}</span>
            <button className="btn ghost push" onClick={onReset} title={t('저장한 조정을 지우고 기본 배치로 돌아갑니다', 'Forget the saved changes and go back to the default layout')}>
              {t('기본 배치로', 'Default layout')}
            </button>
            <button className="btn" onClick={onClose}>
              {t('취소', 'Cancel')}
            </button>
            <button className="btn primary" disabled={done === 0} onClick={() => onSave(calib)}>
              {t('저장', 'Save')}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
