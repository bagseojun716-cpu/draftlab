import { ready } from './lib/lang.ts';
import '@fontsource/black-han-sans';
import '@fontsource/ibm-plex-sans-kr/400.css';
import '@fontsource/ibm-plex-sans-kr/600.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startLight } from './lib/light.ts';

// Many texts are picked the moment their file is read, so the app itself is only loaded once its language is there.
void ready
  .then(() => import('./App.tsx'))
  .then(({ default: App }) => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    startLight();
  });
