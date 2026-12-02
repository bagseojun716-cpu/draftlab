import { t } from '../../../shared/i18n.ts';
import { useState } from 'react';
import type { MapNote } from '../../../shared/types.ts';
import { pct, ROLE_LABEL, useApp } from '../lib/store.tsx';
import { Avatar } from './Avatar.tsx';

const pp = (v: number) => `${v >= 0 ? '+' : ''}${(v * 25).toFixed(1)}%p`;

/** The map as the headline of the draft; what it is like opens underneath. */
export function MapCard({ note, auto }: { note: MapNote; auto: boolean }) {
  const { modeName, name, mapName } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <section>
      <h1 className="map-title">{mapName(note.map)}</h1>
      <p className="map-line">
        <span>{modeName(note.mode)}</span>
        {note.features[0] && <span>{note.features[0]}</span>}
        {note.strongRoles[0] && <span>{t(`${ROLE_LABEL[note.strongRoles[0].role]} 강세`, `Strong role: ${ROLE_LABEL[note.strongRoles[0].role]}`)}</span>}
        <span>{auto ? t('화면에서 읽음', 'Read from the screen') : t('직접 선택', 'Chosen by hand')}</span>
      </p>
      <button className="btn ghost small-btn mt" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('맵 설명 접기', 'Hide the map notes') : t('맵 설명 보기', 'Show the map notes')}
      </button>
      {open && (
        <div className="panel mt page">
          {note.features.length > 0 ? (
            <ul className="map-features">
              {note.features.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t('이 맵의 지형 자료가 아직 없어요.', 'No terrain data for this map yet.')}</p>
          )}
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
          <div className="map-best">
            {note.best.map((b) => (
              <span key={b.key} title={t(`${name(b.key)} ${b.games}판`, `${name(b.key)} ${b.games} games`)}>
                <Avatar k={b.key} size={52} />
                {pct(b.rate, 0)}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
