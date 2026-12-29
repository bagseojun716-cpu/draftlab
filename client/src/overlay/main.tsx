import { ready } from '../lib/lang.ts';
import '@fontsource/black-han-sans';
import '@fontsource/ibm-plex-sans-kr/400.css';
import '@fontsource/ibm-plex-sans-kr/600.css';
import { createRoot } from 'react-dom/client';
import './overlay.css';

// Many texts are picked the moment their file is read, so the window itself is only loaded once its language is there.
void ready
  .then(() => Promise.all([import('../components/ErrorBoundary.tsx'), import('../lib/store.tsx'), import('./Overlay.tsx')]))
  .then(([{ ErrorBoundary }, { AppProvider }, { Overlay }]) =>
    createRoot(document.getElementById('root')!).render(
      <AppProvider>
        <ErrorBoundary>
          <Overlay />
        </ErrorBoundary>
      </AppProvider>,
    ),
  );
