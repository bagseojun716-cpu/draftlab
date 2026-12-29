/** Picks the language before anything is drawn. Imported first by both pages (the app and the window over the game). */
import { addWords, isLang, type Lang, LANGS, setLang, type WordList } from '../../../shared/i18n.ts';

const KEY = 'draftlab.lang';

export function savedLang(): Lang {
  const s = localStorage.getItem(KEY);
  if (isLang(s)) return s;
  // The first of the reader's own languages that there is a list for.
  for (const l of navigator.languages ?? [navigator.language ?? '']) {
    const hit = LANGS.find(({ id }) => l.toLowerCase().startsWith(id));
    if (hit) return hit.id;
  }
  return 'en';
}

const tellApp = (l: Lang) => {
  try {
    // The few texts Android shows itself exist in Korean and English.
    (window.DraftNative as { setLang?: (l: string) => void } | undefined)?.setLang?.(l === 'ko' ? 'ko' : 'en');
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

const LISTS: Partial<Record<Lang, () => Promise<{ default: WordList }>>> = {
  ja: () => import('../../../shared/lang/ja.json'),
  zh: () => import('../../../shared/lang/zh.json'),
  es: () => import('../../../shared/lang/es.json'),
  pt: () => import('../../../shared/lang/pt.json'),
};

const now = savedLang();
setLang(now);
document.documentElement.lang = now === 'zh' ? 'zh-Hans' : now === 'pt' ? 'pt-BR' : now;
tellApp(now);
/** Done once the chosen language can be read. Files that hold texts are loaded after it. */
export const ready: Promise<void> = (LISTS[now]?.() ?? Promise.resolve(null)).then(
  (m) => {
    if (m) addWords(now, m.default);
  },
  () => {},
);
