import { DaptyFace } from './DaptyFace.tsx';

/** Dapty as the machine it lives in: its face inside rings that turn slowly, and fast while it works. */
export function Core({ size = 64, busy = false }: { size?: number; busy?: boolean }) {
  return (
    <span className={`core${busy ? ' busy' : ''}`} style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 200 200">
        <circle className="core-ticks" cx="100" cy="100" r="93" pathLength="72" />
      </svg>
      <svg className="core-in" viewBox="0 0 200 200">
        <circle className="core-arc" cx="100" cy="100" r="80" pathLength="100" />
      </svg>
      <DaptyFace size={size * 0.46} thinking={busy} />
    </span>
  );
}
