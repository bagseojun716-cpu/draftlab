import { useState } from 'react';
import { getLang } from '../../../shared/i18n.ts';
import { portraitUrl } from '../lib/images.ts';
import { useApp } from '../lib/store.tsx';

/** A brawler as a round magnet on the board. */
export function Avatar({ k, size = 44, dim = false, struck = false }: { k: string; size?: number; dim?: boolean; struck?: boolean }) {
  const { byKey, name } = useApp();
  const b = byKey.get(k);
  const [failed, setFailed] = useState(false);
  return (
    <span className={`avatar${dim ? ' dim' : ''}${struck ? ' struck' : ''}`} style={{ width: size, height: size }} title={b && getLang() === 'ko' ? `${b.ko} (${b.name})` : name(k)}>
      {b?.id && !failed ? (
        <img src={portraitUrl(b.id)} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="avatar-fallback" style={{ fontSize: size * 0.42 }}>
          {name(k).slice(0, 1)}
        </span>
      )}
    </span>
  );
}
