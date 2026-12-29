import { type ReactNode, useEffect, useRef, useState } from 'react';
import { t } from '../../../shared/i18n.ts';
import { useApp } from '../lib/store.tsx';
import { ProfileIcon } from './ProfileIcon.tsx';

/** Marks the step in the page's history that stands for the open menu, so the phone's back button closes it. */
const MARK = 'draftlab-menu';
const marked = () => (history.state as { [MARK]?: true } | null)?.[MARK] === true;

/** The tabs, on the left and out of the way: closed until the button at the top is pressed. */
export function Menu({ tabs, now, note, onPick }: { tabs: { id: string; label: string; icon: ReactNode }[]; now: string; note: string; /** Right before the page changes. */ onPick: () => void }) {
  const { inventory } = useApp();
  const box = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const from = useRef<number | null>(null);

  useEffect(() => {
    // Opened from a page that was reloaded with the menu open: that step no longer means anything.
    if (marked()) history.replaceState(null, '');
    const back = () => setOpen(marked());
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  useEffect(() => {
    if (open) box.current?.showModal();
    else box.current?.close();
  }, [open]);

  const show = () => {
    history.pushState({ [MARK]: true }, '');
    setOpen(true);
  };
  const close = () => (marked() ? history.back() : setOpen(false));
  const go = (id: string) => {
    if (id === now) return close();
    // The new page takes the place of the menu's own step: back then leads to the page before.
    setOpen(false);
    onPick();
    location.replace(`#${id}`);
  };

  return (
    <>
      <button className="menu-button" aria-label={t('메뉴 열기', 'Open the menu')} aria-haspopup="dialog" aria-expanded={open} onClick={show}>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M7 6h13M5.6 12h9.4M4.2 18h13" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" />
        </svg>
      </button>
      <dialog
        ref={box}
        className="menu"
        aria-label={t('메뉴', 'Menu')}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => e.target === e.currentTarget && close()}
        onPointerDown={(e) => (from.current = e.clientX)}
        onPointerUp={(e) => {
          if (from.current !== null && from.current - e.clientX > 60) close();
          from.current = null;
        }}
      >
        <div className="menu-in">
          <header>
            <img src="./emblem.png" alt="" width={34} height={34} />
            <span className="brand">DraftLab</span>
            <button className="x" aria-label={t('메뉴 닫기', 'Close the menu')} onClick={close}>
              ×
            </button>
          </header>
          <nav>
            {tabs.map(({ id, label, icon }) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={now === id ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  go(id);
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden>
                  {icon}
                </svg>
                {label}
              </a>
            ))}
          </nav>
          <footer>
            {inventory && (
              <p className="menu-who">
                <ProfileIcon size={36} />
                <b>{inventory.name || t('내 브롤러', 'My brawlers')}</b>
              </p>
            )}
            <p className="muted small">{note}</p>
          </footer>
        </div>
      </dialog>
    </>
  );
}
