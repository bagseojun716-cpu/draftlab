import { useState } from 'react';
import { portraitUrl } from '../lib/images.ts';
import { useApp } from '../lib/store.tsx';

/** A brawler as a round magnet on the board. */
export function Avatar({ k, size = 44, dim = false, struck = false }: { k: string; size?: number; dim?: boolean; struck?: boolean }) {
  const { byKey } = useApp();
  const b = byKey.get(k);
  const [failed, setFailed] = useState(false);
  return (
    <span className={`avatar${dim ? ' dim' : ''}${struck ? ' struck' : ''}`} style={{ width: size, height: size }} title={b ? `${b.ko} (${b.name})` : k}>
      {b?.id && !failed ? (
        <img src={portraitUrl(b.id)} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="avatar-fallback" style={{ fontSize: size * 0.42 }}>
          {(b?.ko ?? k).slice(0, 1)}
        </span>
      )}
    </span>
  );
}
