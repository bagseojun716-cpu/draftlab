import { useEffect, useMemo, useState } from 'react';
import { getLang, t } from '../../../shared/i18n.ts';
import type { Role } from '../../../shared/types.ts';
import { matchesQuery, ROLE_LABEL, useApp } from '../lib/store.tsx';
import { Avatar } from './Avatar.tsx';

const ROLES: Role[] = ['tank', 'assassin', 'damage', 'marksman', 'thrower', 'support', 'controller'];

/** Sheet for putting a brawler on the board by hand. */
export function BrawlerPicker({
  title,
  taken,
  highlight,
  actions,
  onPick,
  onClose,
}: {
  title: string;
  taken: Map<string, 'ban' | 'ally' | 'enemy'>;
  highlight?: Set<string>;
  actions?: { label: string; run: () => void }[];
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const { roster, mains, name } = useApp();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<Role | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const list = useMemo(() => {
    const first = (k: string) => Number(highlight?.has(k) ?? false) * 2 + Number(mains.includes(k));
    return roster
      .filter((b) => (!role || b.role === role) && matchesQuery(b, q))
      .sort((a, b) => first(b.key) - first(a.key) || name(a.key).localeCompare(name(b.key), getLang()));
  }, [roster, q, role, mains, highlight]);

  const pick = (k: string) => {
    onPick(k);
    setQ('');
  };

  return (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="sheet" role="dialog" aria-label={title}>
        <header className="sheet-head">
          <div className="sheet-title">
            <span>{title}</span>
            <button className="x push" aria-label={t('닫기', 'Close')} onClick={onClose}>
              ×
            </button>
          </div>
          <input
            className="search"
            placeholder={t('이름이나 초성으로 찾기', 'Find by name')}
            value={q}
            autoFocus={!matchMedia('(pointer: coarse)').matches}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              const first = list.find((b) => !taken.has(b.key));
              if (e.key === 'Enter' && first) pick(first.key);
            }}
          />
          <div className="chips">
            {ROLES.map((r) => (
              <button key={r} className={`chip${role === r ? ' active' : ''}`} onClick={() => setRole(role === r ? null : r)}>
                {ROLE_LABEL[r]}
              </button>
            ))}
          </div>
          {actions && actions.length > 0 && (
            <div className="row">
              {actions.map((a) => (
                <button key={a.label} className="btn small-btn" onClick={a.run}>
                  {a.label}
                </button>
              ))}
            </div>
          )}
        </header>
        <div className="grid">
          {list.map((b) => {
            const t = taken.get(b.key);
            return (
              <button key={b.key} className={`cell${t ? ` taken ${t}` : ''}${highlight?.has(b.key) ? ' hl' : ''}`} onClick={() => pick(b.key)}>
                <Avatar k={b.key} size={52} dim={!!t} />
                <span className="cell-name">{name(b.key)}</span>
                {mains.includes(b.key) && <span className="star">★</span>}
              </button>
            );
          })}
          {list.length === 0 && <p className="muted">{t('찾는 브롤러가 없어요.', 'No brawler found.')}</p>}
        </div>
      </section>
    </div>
  );
}
