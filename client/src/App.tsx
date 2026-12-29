import { t } from '../../shared/i18n.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Status } from '../../shared/types.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Menu } from './components/Menu.tsx';
import { api } from './lib/api.ts';
import { AppProvider } from './lib/store.tsx';
import { DataPage } from './pages/DataPage.tsx';
import { native } from './lib/native.ts';
import { DaptyPage } from './pages/DaptyPage.tsx';
import { AppDraftPage } from './pages/AppDraftPage.tsx';
import { DraftPage } from './pages/DraftPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { MetaPage } from './pages/MetaPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';

type Tab = 'home' | 'draft' | 'dapty' | 'profile' | 'meta' | 'data';
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = (
  [
    ['home', t('홈', 'Home'), <path key="a" {...line} d="M4 11.5 12 4.5l8 7M6.5 10v9h11v-9" />],
  // A sharp, forward-leaning "VS".
    ['draft', t('드래프트', 'Draft'), <path key="a" {...line} strokeLinejoin="miter" strokeLinecap="square" d="M3.2 5.8 6.2 18.2 12.4 5.8M21.2 5.8H15.6L14.3 12H19.4L18.1 18.2H12.6" />],
  // Dapty's face: the D of the mark with two eyes.
    ['dapty', t('댑티', 'Dapty'), <path key="a" {...line} d="M7 4.8h9l5 5.2-2.2 7.6-5 2.6H3.2ZM10.4 10.2l-.8 3.4M15.4 10.2l-.8 3.4" />],
    ['profile', t('내 프로필', 'Profile'), <path key="a" {...line} d="M12 12.2a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6ZM4.8 20a7.2 7.2 0 0 1 14.4 0" />],
    ['meta', t('메타', 'Meta'), <path key="a" {...line} d="M5 19v-6M12 19V5M19 19v-9" />],
    ['data', t('설정', 'Settings'), <path key="a" {...line} d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5" />],
  ] as [Tab, string, React.ReactNode][]
).map(([id, label, icon]) => ({ id, label, icon }));

const fromHash = (): Tab => {
  // "#dapty?q=…" brings a question along.
  const h = location.hash.slice(1).split('?')[0];
  // "#mine" was the brawlers tab before it joined the profile.
  if (h === 'mine') return 'profile';
  return h === 'draft' || h === 'dapty' || h === 'meta' || h === 'data' || h === 'profile' ? h : 'home';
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
  /** The menu slides away over the new page: one movement is enough, so the page itself then just changes. */
  const fromMenu = useRef(false);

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
      if (document.startViewTransition && !document.hidden && !fromMenu.current) document.startViewTransition(go);
      else go();
      fromMenu.current = false;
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
          <Menu
            tabs={TABS}
            now={tab}
            onPick={() => (fromMenu.current = true)}
            note={
              problem
                ? t('자료를 불러오지 못했어요.', 'Could not load the data.')
                : status
                  ? t(`경쟁전 ${status.data.windowMatches.toLocaleString()}판, ${ago(status.data.newestMatch)}까지`, `${status.data.windowMatches.toLocaleString()} ranked matches, up to ${ago(status.data.newestMatch)}`)
                  : ''
            }
          />
          <a className="brand" href="#home">
            DraftLab
          </a>
        </header>
        <main>
          {problem && <p className="error small">{problem}</p>}
          {tab === 'home' && (
            <ErrorBoundary>
              <HomePage status={status} />
            </ErrorBoundary>
          )}
          {/* Kept mounted: leaving the tab must not cut the screen share or the phone. */}
          <div hidden={tab !== 'draft'}>
            <ErrorBoundary>
              {/* In the app the draft happens in the window over the game: this tab starts and watches it. */}
              {native() ? <AppDraftPage visible={tab === 'draft'} /> : <DraftPage visible={tab === 'draft'} />}
            </ErrorBoundary>
          </div>
          {tab === 'dapty' && (
            <ErrorBoundary>
              <DaptyPage />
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
      </div>
    </AppProvider>
  );
}
