import '../lib/lang.ts';
import '@fontsource/black-han-sans';
import '@fontsource/ibm-plex-sans-kr/400.css';
import '@fontsource/ibm-plex-sans-kr/600.css';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '../components/ErrorBoundary.tsx';
import { AppProvider } from '../lib/store.tsx';
import { Overlay } from './Overlay.tsx';
import './overlay.css';

createRoot(document.getElementById('root')!).render(
  <AppProvider>
    <ErrorBoundary>
      <Overlay />
    </ErrorBoundary>
  </AppProvider>,
);
