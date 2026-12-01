import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Status } from '../../shared/types.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { api } from './lib/api.ts';
import { AppProvider } from './lib/store.tsx';
import { DataPage } from './pages/DataPage.tsx';
import { DraftPage } from './pages/DraftPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { MetaPage } from './pages/MetaPage.tsx';
import { MinePage } from './pages/MinePage.tsx';

type Tab = 'home' | 'draft' | 'mine' | 'meta' | 'data';
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const TABS: [Tab, string, React.ReactNode][] = [
  ['home', '홈', <path key="a" {...line} d="M4 11.5 12 4.5l8 7M6.5 10v9h11v-9" />],
  ['draft', '드래프트', <path key="a" {...line} d="M4 5.5h4.5v5H4zM9.8 5.5h4.4v5H9.8zM15.5 5.5H20v5h-4.5zM4 13.5h4.5v5H4zM9.8 13.5h4.4v5H9.8zM15.5 13.5H20v5h-4.5z" />],
  ['mine', '내 브롤러', <path key="a" {...line} d="M12 12.2a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6ZM4.8 20a7.2 7.2 0 0 1 14.4 0" />],
  ['meta', '메타', <path key="a" {...line} d="M5 19v-6M12 19V5M19 19v-9" />],
];

const fromHash = (): Tab => {
  const h = location.hash.slice(1);
  return h === 'draft' || h === 'mine' || h === 'meta' || h === 'data' ? h : 'home';
};

/** "3시간 전" */
export const ago = (ts: number | null | undefined) => {
  if (!ts) return '아직 없음';
  const s = (Date.now() - ts) / 1000;
  if (s < 0) return `${Math.ceil(-s / 60)}분 후`;
  if (s < 90) return '방금';
  if (s < 3600) return `${Math.round(s / 60)}분 전`;
  if (s < 86400) return `${Math.round(s / 3600)}시간 전`;
  return `${Math.round(s / 86400)}일 전`;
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
          <span className="fresh">{problem ? '자료를 불러오지 못함' : status ? `${status.data.windowMatches.toLocaleString()}판, ${ago(status.data.newestMatch)}까지` : ''}</span>
          <a className="gear" href={tab === 'data' ? '#home' : '#data'} aria-label="설정">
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
              <DraftPage visionEnabled={!!status?.vision.enabled} visible={tab === 'draft'} />
            </ErrorBoundary>
          </div>
          {tab === 'mine' && (
            <ErrorBoundary>
              <MinePage />
            </ErrorBoundary>
          )}
          {tab === 'meta' && <MetaPage />}
          {tab === 'data' && <DataPage status={status} refresh={refresh} />}
        </main>
        <footer className="foot">
          This material is unofficial and is not endorsed by Supercell. For more information see Supercell’s Fan Content Policy:{' '}
          <a href="https://www.supercell.com/fan-content-policy" target="_blank" rel="noreferrer">
            www.supercell.com/fan-content-policy
          </a>
          . 슈퍼셀과 관계없는 팬이 만든 무료 도구예요. 브롤러 그림은 Brawlify CDN에서 불러와요.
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
