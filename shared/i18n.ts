/**
 * The language every text is shown in: Korean or English, chosen in the settings.
 * The page sets it once when it starts (changing it reloads the page); the PC server sets it for
 * each request from the X-Lang header, so the reasons the engine writes come in the same language.
 */
export type Lang = 'ko' | 'en';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'ko', label: '한국어' },
  { id: 'en', label: 'English' },
];

let lang: Lang = 'ko';
export const setLang = (l: Lang) => {
  lang = l === 'en' ? 'en' : 'ko';
};
export const getLang = (): Lang => lang;

/** The text in the chosen language. */
export const t = (ko: string, en: string): string => (lang === 'en' ? en : ko);

/** Official Korean names of game things (gadgets, star powers, gears, maps), learned while the app runs. */
const korean = new Map<string, string>();
export function learnKorean(pairs: Iterable<[string, string]>) {
  for (const [en, ko] of pairs) if (en && ko) korean.set(en.toUpperCase(), ko);
}

const title = (s: string) => s.toLowerCase().replace(/(^|[\s\-'.&(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
/**
 * A game name that the official API gives only in English (often in capitals): the Korean name when
 * it is known and Korean is chosen, otherwise the English name written normally ("ICE BLOCK" -> "Ice Block").
 */
export function gameName(en: string): string {
  if (lang === 'ko') {
    const k = korean.get(en.toUpperCase());
    if (k) return k;
  }
  return /[a-z]/.test(en) ? en : title(en);
}

/** A brawler's name in the chosen language. */
export const brawlerName = (b: { name: string; ko: string } | undefined, key: string): string => (b ? (lang === 'en' ? b.name : b.ko) : key);
