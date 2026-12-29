import { type ReactNode, useId, useState } from 'react';

/** One line of the settings: a button that says what it is and how it is set now, and opens what is behind it. */
export function Fold({ title, value, start = false, children }: { title: string; value?: ReactNode; /** Open from the beginning. */ start?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start);
  const id = useId();
  return (
    <section className={`fold${open ? ' open' : ''}`}>
      <h2>
        <button aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <span className="fold-title">{title}</span>
          {value !== undefined && <span className="fold-value">{value}</span>}
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="m6 9.5 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" />
          </svg>
        </button>
      </h2>
      {open && (
        <div id={id} className="fold-body">
          {children}
        </div>
      )}
    </section>
  );
}
