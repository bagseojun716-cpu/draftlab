import { useState } from 'react';
import type { Inventory } from '../../../shared/engine/inventory.ts';
import { profileIconUrl } from '../lib/images.ts';
import { useApp } from '../lib/store.tsx';

/** A player's picture: the game's profile icon once the account is loaded, otherwise its first letter or a plain figure. */
export function ProfileIcon({ size, inv }: { size: number; /** Another saved account; the account in use when left out. */ inv?: Inventory | null }) {
  const { inventory } = useApp();
  const who = inv === undefined ? inventory : inv;
  const [failed, setFailed] = useState<number | null>(null);
  const id = who?.profile?.icon ?? null;
  if (id && failed !== id) return <img className="profile-icon" src={profileIconUrl(id)} alt="" width={size} height={size} onError={() => setFailed(id)} />;
  const letter = who?.name?.trim().slice(0, 1);
  return (
    <span className="profile-icon blank" style={{ width: size, height: size, fontSize: size * 0.46 }} aria-hidden>
      {letter || (
        <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56}>
          <path fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" d="M12 12.2a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6ZM4.8 20a7.2 7.2 0 0 1 14.4 0" />
        </svg>
      )}
    </span>
  );
}
