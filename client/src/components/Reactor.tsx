import type { ReactNode } from 'react';

/**
 * The start button of the draft: a round holographic sticker in the middle of the machine's rings. The sticker tips and
 * shines with the tilt of the phone or the mouse (lib/light.ts); the rings turn slowly, and fast while the game is read.
 */
export function Reactor({ label, note, href, onClick, busy = false, plain = false }: {
  label: string;
  /** A short line under the rings. */
  note?: ReactNode;
  href?: string;
  onClick?: () => void;
  /** Reading the game right now. */
  busy?: boolean;
  /** Something has to be allowed first: without the sticker's shine, which is kept for the start itself. */
  plain?: boolean;
}) {
  const inside = (
    <>
      <span className="reactor-ping" aria-hidden />
      <svg className="reactor-ring r1" viewBox="0 0 240 240" aria-hidden>
        <circle cx="120" cy="120" r="115" pathLength="90" />
      </svg>
      <svg className="reactor-ring r2" viewBox="0 0 240 240" aria-hidden>
        <circle cx="120" cy="120" r="102" pathLength="100" />
        <path d="M120 10.5l5.5 9h-11zM120 229.5l5.5-9h-11z" />
      </svg>
      <svg className="reactor-ring r3" viewBox="0 0 240 240" aria-hidden>
        <circle cx="120" cy="120" r="91" pathLength="100" />
      </svg>
      <span className={`reactor-disc${plain || busy ? '' : ' holo'}`}>
        <svg viewBox="0 0 24 24" aria-hidden>
          {busy ? (
            <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7.5 12h9" />
          ) : (
            <path d="M3.2 5.8 6.2 18.2 12.4 5.8M21.2 5.8H15.6L14.3 12H19.4L18.1 18.2H12.6" />
          )}
        </svg>
        <b>{label}</b>
      </span>
    </>
  );
  const cls = `reactor${busy ? ' busy' : ''}${plain ? ' plain' : ''}`;
  return (
    <div className="reactor-dock">
      {href ? (
        <a className={cls} href={href}>
          {inside}
        </a>
      ) : onClick ? (
        <button type="button" className={cls} onClick={onClick}>
          {inside}
        </button>
      ) : (
        <span className={cls} role="status">
          {inside}
        </span>
      )}
      {note && <p className="small muted">{note}</p>}
    </div>
  );
}
