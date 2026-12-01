import { useCallback, useEffect, useState } from 'react';
import type { Status } from '../../shared/types.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { api } from './lib/api.ts';
import { AppProvider } from './lib/store.tsx';
import { DataPage } from './pages/DataPage.tsx';
import { DraftPage } from './pages/DraftPage.tsx';
import { MetaPage } from './pages/MetaPage.tsx';

type Tab = 'draft' | 'meta' | 'data';
const TABS: [Tab, string][] = [
  ['draft', '드래프트'],
  ['meta', '메타'],
  ['data', '설정'],
];

const fromHash = (): Tab => {
  const h = location.hash.slice(1);
  return h === 'meta' || h === 'data' ? h : 'draft';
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
    const onHash = () => setTab(fromHash());
    window.addEventListener('hashchange', onHash);
    return () => {
      clearInterval(id);
      window.removeEventListener('hashchange', onHash);
    };
  }, [refresh]);

  return (
    <AppProvider>
      <header className="topbar">
        <span className="brand">DraftLab</span>
        <nav>
          {TABS.map(([id, label]) => (
            <a key={id} href={`#${id}`} className={tab === id ? 'on' : ''}>
              {label}
            </a>
          ))}
        </nav>
        <span className="fresh">{problem ? '자료를 불러오지 못함' : status ? `${status.data.windowMatches.toLocaleString()}판, ${ago(status.data.newestMatch)}까지` : ''}</span>
      </header>
      <main>
        {problem && <p className="error small">{problem}</p>}
        {/* Kept mounted: leaving the tab must not cut the screen share or the phone. */}
        <div hidden={tab !== 'draft'}>
          <ErrorBoundary>
            <DraftPage visionEnabled={!!status?.vision.enabled} visible={tab === 'draft'} />
          </ErrorBoundary>
        </div>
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
    </AppProvider>
  );
}
