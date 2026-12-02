import { t } from '../../shared/i18n.ts';
import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Status } from '../../shared/types.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { api } from './lib/api.ts';
import { AppProvider } from './lib/store.tsx';
import { DataPage } from './pages/DataPage.tsx';
import { native } from './lib/native.ts';
import { AppDraftPage } from './pages/AppDraftPage.tsx';
import { DraftPage } from './pages/DraftPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { MetaPage } from './pages/MetaPage.tsx';
import { MinePage } from './pages/MinePage.tsx';
import { ProfileIcon, ProfilePage } from './pages/ProfilePage.tsx';

type Tab = 'home' | 'draft' | 'mine' | 'meta' | 'data' | 'profile';
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const TABS: [Tab, string, React.ReactNode][] = [
  ['home', t('홈', 'Home'), <path key="a" {...line} d="M4 11.5 12 4.5l8 7M6.5 10v9h11v-9" />],
  // A sharp, forward-leaning "VS".
  ['draft', t('드래프트', 'Draft'), <path key="a" {...line} strokeLinejoin="miter" strokeLinecap="square" d="M3.2 5.8 6.2 18.2 12.4 5.8M21.2 5.8H15.6L14.3 12H19.4L18.1 18.2H12.6" />],
  ['mine', t('내 브롤러', 'My brawlers'), <path key="a" {...line} d="M12 12.2a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6ZM4.8 20a7.2 7.2 0 0 1 14.4 0" />],
  ['meta', t('메타', 'Meta'), <path key="a" {...line} d="M5 19v-6M12 19V5M19 19v-9" />],
];

const fromHash = (): Tab => {
  const h = location.hash.slice(1);
  return h === 'draft' || h === 'mine' || h === 'meta' || h === 'data' || h === 'profile' ? h : 'home';
};

/** "3시간 전" */
export const ago = (ts: number | null | undefined) => {
  if (!ts) return t('아직 없음', 'not yet');
  const s = (Date.now() - ts) / 1000;
  if (s < 0) return t(`${Math.ceil(-s / 60)}분 후`, `in ${Math.ceil(-s / 60)} min`);
  if (s < 90) return t('방금', 'just now');
  if (s < 3600) return t(`${Math.round(s / 60)}분 전`, `${Math.round(s / 60)} min ago`);
  if (s < 86400) return t(`${Math.round(s / 3600)}시간 전`, `${Math.round(s / 3600)} h ago`);
  return t(`${Math.round(s / 86400)}일 전`, `${Math.round(s / 86400)} days ago`);
};

export default function App() {
  const [tab, setTab] = useState<Tab>(fromHash);
  const [status, setStatus] = useState<Status | null>(null);
  const [problem, setProblem] = useState('');

  const refresh = useCallback(() => {
    api
      .status()
      .then((s) => {
        setStatus(s);
        setProblem('');
      })
      .catch((e) => setProblem((e as Error).message));
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 30_000);
    const onHash = () => {
      const next = fromHash();
      const go = () => {
        flushSync(() => setTab(next));
        window.scrollTo(0, 0);
      };
      if (document.startViewTransition && !document.hidden) document.startViewTransition(go);
      else go();
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      clearInterval(id);
      window.removeEventListener('hashchange', onHash);
    };
  }, [refresh]);

  return (
    <AppProvider>
      <div className="shell">
        <header className="topbar">
          <img src="./emblem.png" alt="" />
          <span className="brand">DraftLab</span>
          <span className="fresh">
            {problem
              ? t('자료를 불러오지 못함', 'Could not load the data')
              : status
                ? t(`${status.data.windowMatches.toLocaleString()}판, ${ago(status.data.newestMatch)}까지`, `${status.data.windowMatches.toLocaleString()} matches, up to ${ago(status.data.newestMatch)}`)
                : ''}
          </span>
          <a className={`me${tab === 'profile' ? ' on' : ''}`} href={tab === 'profile' ? '#home' : '#profile'} aria-label={t('프로필', 'Profile')}>
            <ProfileIcon size={40} />
          </a>
          <a className="gear" href={tab === 'data' ? '#home' : '#data'} aria-label={t('설정', 'Settings')}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path {...line} d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5" />
            </svg>
          </a>
        </header>
        <main>
          {problem && <p className="error small">{problem}</p>}
          {tab === 'home' && (
            <ErrorBoundary>
              <HomePage />
            </ErrorBoundary>
          )}
          {/* Kept mounted: leaving the tab must not cut the screen share or the phone. */}
          <div hidden={tab !== 'draft'}>
            <ErrorBoundary>
              {/* In the app the draft happens in the window over the game: this tab starts and watches it. */}
              {native() ? <AppDraftPage visible={tab === 'draft'} /> : <DraftPage visionEnabled={!!status?.vision.enabled} visible={tab === 'draft'} />}
            </ErrorBoundary>
          </div>
          {tab === 'mine' && (
            <ErrorBoundary>
              <MinePage />
            </ErrorBoundary>
          )}
          {tab === 'meta' && <MetaPage />}
          {tab === 'profile' && (
            <ErrorBoundary>
              <ProfilePage />
            </ErrorBoundary>
          )}
          {tab === 'data' && <DataPage status={status} refresh={refresh} />}
        </main>
        <footer className="foot">
          This material is unofficial and is not endorsed by Supercell. For more information see Supercell’s Fan Content Policy:{' '}
          <a href="https://www.supercell.com/fan-content-policy" target="_blank" rel="noreferrer">
            www.supercell.com/fan-content-policy
          </a>
          .{' '}
          {t('슈퍼셀과 관계없는 팬이 만든 무료 도구예요. 브롤러 그림은 Brawlify CDN에서 불러와요.', 'A free tool made by a fan, not connected to Supercell. Brawler pictures come from the Brawlify CDN.')}
        </footer>
        <nav className="dock">
          {TABS.map(([id, label, icon]) => (
            <a key={id} href={`#${id}`} className={tab === id ? 'on' : ''}>
              <svg viewBox="0 0 24 24" aria-hidden>
                {icon}
              </svg>
              {label}
            </a>
          ))}
        </nav>
      </div>
    </AppProvider>
  );
}
