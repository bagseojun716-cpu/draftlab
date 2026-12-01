import type { MapNote } from '../../../shared/types.ts';
import { pct, ROLE_LABEL, useApp } from '../lib/store.tsx';
import { Avatar } from './Avatar.tsx';

const pp = (v: number) => `${v >= 0 ? '+' : ''}${(v * 25).toFixed(1)}%p`;

/** What the map is like and what does well on it. */
export function MapCard({ note, auto }: { note: MapNote; auto: boolean }) {
  const { modeName, name } = useApp();
  return (
    <section className="panel">
      <header className="panel-head">
        <span className="snake-map">{note.map}</span>
        <span className="muted">{modeName(note.mode)}</span>
        <span className={`pill push${auto ? ' ok' : ''}`}>{auto ? '화면에서 읽음' : '직접 선택'}</span>
      </header>
      {note.features.length > 0 ? (
        <ul className="map-features small">
          {note.features.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : (
        <p className="muted small">이 맵의 지형 자료가 아직 없어요.</p>
      )}
      {(note.strongRoles.length > 0 || note.weakRoles.length > 0) && (
        <div className="map-roles">
          {note.strongRoles.map((r) => (
            <span key={r.role} className="reason pos">
              {ROLE_LABEL[r.role]} {pp(r.edge)}
            </span>
          ))}
          {note.weakRoles.map((r) => (
            <span key={r.role} className="reason neg">
              {ROLE_LABEL[r.role]} {pp(r.edge)}
            </span>
          ))}
        </div>
      )}
      <div className="map-best">
        {note.best.map((b) => (
          <span key={b.key} title={`${name(b.key)} ${b.games}판`}>
            <Avatar k={b.key} size={42} />
            {pct(b.rate, 0)}
          </span>
        ))}
      </div>
    </section>
  );
}
