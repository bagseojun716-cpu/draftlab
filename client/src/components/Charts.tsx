/**
 * The few chart pieces the app uses, flat and in its palette: purple carries the data, cyan the one thing in focus,
 * gray the rest. Every value a mark shows is also in its text or its accessible name.
 */
import { useEffect, useRef, useState } from 'react';

/**
 * A bar from a centre line: right of it in our favour, left of it against. The position carries the sign;
 * the colour only marks which way (purple for, gray against).
 */
export function Diverge({ value, max, label, name }: { value: number; max: number; label: string; name: string }) {
  const w = Math.min(50, (Math.abs(value) / (max || 1)) * 50);
  return (
    <span className="dv" role="img" aria-label={`${name} ${label}`} title={`${name} ${label}`}>
      <span className="dv-track">
        <i className={value >= 0 ? 'pos' : 'neg'} style={value >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
      </span>
      <b className="dv-value">{label}</b>
    </span>
  );
}

/** One ratio against its whole. */
export function Meter({ value, name, focus = false }: { value: number; name: string; focus?: boolean }) {
  const p = Math.max(0, Math.min(1, value));
  return (
    <span className={`meter2${focus ? ' focus' : ''}`} role="img" aria-label={name} title={name}>
      <i style={{ width: `${p * 100}%` }} />
    </span>
  );
}

/** One whole split into a few parts, each block with its share printed where it fits, and a legend of names. */
export function SplitBar({ parts, name }: { parts: { label: string; value: number }[]; name: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <figure className="split" aria-label={name}>
      <div className="split-bar">
        {parts.map((p, i) =>
          p.value > 0 ? (
            <span key={p.label} className={`split-part s${i}`} style={{ flexGrow: p.value }} title={`${p.label} ${Math.round((p.value / total) * 100)}%`}>
              {p.value / total >= 0.12 && <b>{Math.round((p.value / total) * 100)}%</b>}
            </span>
          ) : null,
        )}
      </div>
      <figcaption className="split-legend">
        {parts.map((p, i) => (
          <span key={p.label}>
            <i className={`s${i}`} />
            {p.label}
            {p.value / total < 0.12 && p.value > 0 && ` ${Math.round((p.value / total) * 100)}%`}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** A labelled number. */
export function Stat({ label, value, note, focus = false }: { label: string; value: string; note?: string; focus?: boolean }) {
  return (
    <div className={`stat${focus ? ' focus' : ''}`}>
      <span className="stat-label">{label}</span>
      <b className="stat-value" style={{ '--n': value.length } as React.CSSProperties}>{value}</b>
      {note && <span className="stat-note">{note}</span>}
    </div>
  );
}

export interface Dot {
  key: string;
  name: string;
  x: number;
  y: number;
  /** Shown beside the dot without hovering. */
  labelled?: boolean;
}

/**
 * Win rate against pick rate: every brawler a dot. Above the 50% line it wins more than it loses; to the right
 * it is played more. The chosen brawler is cyan and named; hover or focus names any other.
 * Drawn at the width it is shown at, so its text keeps its size on a phone. Pick rates bunch up near zero, so the
 * pick axis is a square-root scale (its ticks say where each value really is).
 */
export function Scatter({
  dots,
  focus,
  onPick,
  xLabel,
  yLabel,
  fmtX,
  fmtY,
  corners,
}: {
  dots: Dot[];
  focus: string | null;
  onPick: (key: string) => void;
  xLabel: string;
  yLabel: string;
  fmtX: (v: number) => string;
  fmtY: (v: number) => string;
  /** Short names of the four corners: top left, top right, bottom left, bottom right. */
  corners: [string, string, string, string];
}) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  const [tip, setTip] = useState<{ d: Dot; x: number; y: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = Math.round(Math.min(420, Math.max(300, W * 0.78)));
  const pad = { l: 42, r: 12, t: 22, b: 40 };
  if (!dots.length) return <div className="scatter" ref={box} />;
  const xs = dots.map((d) => d.x);
  const ys = dots.map((d) => d.y);
  const x1 = Math.max(...xs) * 1.08 || 1;
  const yMid = 0.5;
  const ySpan = Math.max(0.04, ...ys.map((y) => Math.abs(y - yMid))) * 1.12;
  const X = (v: number) => pad.l + Math.sqrt(Math.max(0, v) / x1) * (W - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - (v - (yMid - ySpan)) / (2 * ySpan)) * (H - pad.t - pad.b);
  const xMid = xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const yTicks = [yMid - ySpan * 0.8, yMid - ySpan * 0.4, yMid, yMid + ySpan * 0.4, yMid + ySpan * 0.8];
  const xTicks = [0, 0.25, 0.5, 0.75].map((q) => x1 * q * q);
  const sorted = [...dots].sort((a, b) => Number(a.key === focus) - Number(b.key === focus));
  // Names beside dots, the chosen one first, leaving out any that would sit on a name already placed.
  const named = new Set<string>();
  const cw = (c: string) => c.length * 13 + 4;
  const placed: [number, number, number][] = [
    [pad.l + 6, pad.t + 14, cw(corners[0])],
    [W - pad.r - 6 - cw(corners[1]), pad.t + 14, cw(corners[1])],
    [pad.l + 6, H - pad.b - 8, cw(corners[2])],
    [W - pad.r - 6 - cw(corners[3]), H - pad.b - 8, cw(corners[3])],
  ];
  for (const d of [...dots.filter((d) => d.key === focus), ...dots.filter((d) => d.labelled && d.key !== focus)]) {
    const x = X(d.x) + 9;
    const y = Y(d.y) - 8;
    const w = d.name.length * 13 + 4;
    if (d.key !== focus && placed.some(([px, py, pw]) => x < px + pw && px < x + w && Math.abs(py - y) < 16)) continue;
    placed.push([x, y, w]);
    named.add(d.key);
  }
  const show = (d: Dot) => setTip({ d, x: (X(d.x) / W) * 100, y: (Y(d.y) / H) * 100 });
  return (
    <div className="scatter" ref={box} onPointerLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${yLabel} / ${xLabel}`}>
        {yTicks.map((v) => (
          <g key={v}>
            <line className={v === yMid ? 'axis-mid' : 'grid'} x1={pad.l} x2={W - pad.r} y1={Y(v)} y2={Y(v)} />
            <text className="tick" x={pad.l - 8} y={Y(v) + 4} textAnchor="end">
              {fmtY(v)}
            </text>
          </g>
        ))}
        {xTicks.map((v) => (
          <text key={v} className="tick" x={X(v)} y={H - pad.b + 18} textAnchor="middle">
            {fmtX(v)}
          </text>
        ))}
        <line className="grid" x1={X(xMid)} x2={X(xMid)} y1={pad.t} y2={H - pad.b} />
        <text className="corner" x={pad.l + 6} y={pad.t + 14}>
          {corners[0]}
        </text>
        <text className="corner" x={W - pad.r - 6} y={pad.t + 14} textAnchor="end">
          {corners[1]}
        </text>
        <text className="corner" x={pad.l + 6} y={H - pad.b - 8}>
          {corners[2]}
        </text>
        <text className="corner" x={W - pad.r - 6} y={H - pad.b - 8} textAnchor="end">
          {corners[3]}
        </text>
        <text className="axis-title" x={W - pad.r} y={H - 4} textAnchor="end">
          {xLabel} →
        </text>
        <text className="axis-title" x={6} y={pad.t - 4}>
          ↑ {yLabel}
        </text>
        {sorted.map((d) => {
          const on = d.key === focus;
          return (
            <g
              key={d.key}
              className={`pt${on ? ' on' : ''}`}
              tabIndex={0}
              role="button"
              aria-label={`${d.name}: ${yLabel} ${fmtY(d.y)}, ${xLabel} ${fmtX(d.x)}`}
              onPointerEnter={() => show(d)}
              onFocus={() => show(d)}
              onBlur={() => setTip(null)}
              onClick={() => onPick(d.key)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(d.key)}
            >
              <circle className="hit" cx={X(d.x)} cy={Y(d.y)} r={12} />
              <circle className="dot" cx={X(d.x)} cy={Y(d.y)} r={on ? 7 : 5} />
              {named.has(d.key) && (
                <text className="pt-label" x={X(d.x) + 9} y={Y(d.y) - 8}>
                  {d.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {tip && (
        <div className="tip" style={{ left: `${tip.x}%`, top: `${tip.y}%` }} role="status">
          <b>{fmtY(tip.d.y)}</b> {yLabel}
          <br />
          <b>{fmtX(tip.d.x)}</b> {xLabel}
          <span>{tip.d.name}</span>
        </div>
      )}
    </div>
  );
}
