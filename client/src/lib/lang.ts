/** Picks the language before anything is drawn. Imported first by both pages (the app and the window over the game). */
import { type Lang, setLang } from '../../../shared/i18n.ts';

const KEY = 'draftlab.lang';

export function savedLang(): Lang {
  const s = localStorage.getItem(KEY);
  if (s === 'ko' || s === 'en') return s;
  return (navigator.language ?? '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

const tellApp = (l: Lang) => {
  try {
    (window.DraftNative as { setLang?: (l: string) => void } | undefined)?.setLang?.(l);
  } catch {
    // an older app without the call: its few own texts stay in the phone's language
  }
};

/** Every text follows at once: the page is loaded again in the new language. */
export function chooseLang(l: Lang) {
  localStorage.setItem(KEY, l);
  tellApp(l);
  location.reload();
}

const now = savedLang();
setLang(now);
document.documentElement.lang = now;
tellApp(now);
