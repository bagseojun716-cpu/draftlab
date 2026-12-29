/**
 * The language every text is shown in, chosen in the settings.
 * The page sets it once when it starts (changing it reloads the page); the PC server sets it for
 * each request from the X-Lang header, so the reasons the engine writes come in the same language.
 *
 * Texts are written where they are used, in Korean and English. The other languages have a word list each
 * (shared/lang/*.json) that goes from the English text to theirs. A text with a figure or a name in it is listed with
 * {0}, {1}… in its place; server/test/i18n.test.ts finds every text in the code and fails when a list lacks one.
 */
export type Lang = 'ko' | 'en' | 'ja' | 'zh' | 'es' | 'pt';
export const LANGS: { id: Lang; label: string; /** For the AI. */ english: string }[] = [
  { id: 'ko', label: '한국어', english: 'Korean' },
  { id: 'en', label: 'English', english: 'English' },
  { id: 'ja', label: '日本語', english: 'Japanese' },
  { id: 'zh', label: '简体中文', english: 'Simplified Chinese' },
  { id: 'es', label: 'Español', english: 'Spanish' },
  { id: 'pt', label: 'Português', english: 'Brazilian Portuguese' },
];
export const isLang = (x: unknown): x is Lang => LANGS.some((l) => l.id === x);

export type WordList = Record<string, string>;
const lists = new Map<Lang, Lookup>();
/** Gives a language its word list. Without one its texts stay English. */
export const addWords = (l: Lang, words: WordList) => void lists.set(l, new Lookup(words));

let lang: Lang = 'ko';
export const setLang = (l: Lang) => {
  lang = isLang(l) ? l : 'ko';
};
export const getLang = (): Lang => lang;

/** The text in the chosen language. */
export const t = (ko: string, en: string): string => (lang === 'ko' ? ko : lang === 'en' ? en : (lists.get(lang)?.find(en) ?? en));

/** The English original of a text in the chosen language, so a suggested question is understood when it is tapped. */
export const original = (s: string): string => (lang === 'ko' || lang === 'en' ? s : (lists.get(lang)?.back(s) ?? s));

interface Shape {
  /** The fixed text between the gaps, and the number of each gap in turn. */
  fixed: string[];
  gaps: number[];
  re: RegExp;
  to: string;
}
/** Finds texts in a word list, also those with figures and names filled in. */
class Lookup {
  private readonly there: Side;
  private back_: Side | null = null;
  constructor(private readonly words: WordList) {
    this.there = new Side(words);
  }
  find(s: string) {
    return this.there.find(s);
  }
  back(s: string) {
    this.back_ ??= new Side(Object.fromEntries(Object.entries(this.words).map(([en, x]) => [x, en])), true);
    return this.back_.find(s);
  }
}
class Side {
  private readonly shapes: Shape[];
  private readonly seen = new Map<string, string | null>();
  constructor(
    private readonly words: WordList,
    /** Whether what fills a gap is a text of the list too: a mode's name in a question is, on the way back. */
    private readonly inside = false,
  ) {
    this.shapes = Object.entries(words)
      .filter(([from]) => /\{\d\}/.test(from))
      .map(([from, to]) => {
        const parts = from.split(/\{(\d)\}/);
        const fixed = parts.filter((_, i) => i % 2 === 0);
        return { fixed, gaps: parts.filter((_, i) => i % 2).map(Number), re: new RegExp(`^${fixed.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)')}$`), to };
      })
      // The one with the most fixed text says most clearly what it is.
      .sort((a, b) => b.fixed.join('').length - a.fixed.join('').length);
  }
  find(s: string): string | null {
    const exact = this.words[s];
    if (exact !== undefined) return exact;
    const known = this.seen.get(s);
    if (known !== undefined) return known;
    const out = this.fill(s);
    if (this.seen.size > 5000) this.seen.clear();
    this.seen.set(s, out);
    return out;
  }
  private fill(s: string): string | null {
    for (const { fixed, gaps, re, to } of this.shapes) {
      if (!s.startsWith(fixed[0]) || !s.endsWith(fixed.at(-1)!)) continue;
      const m = re.exec(s);
      if (!m) continue;
      return to.replace(/\{(\d)\}/g, (_, n: string) => {
        const x = m[gaps.indexOf(Number(n)) + 1] ?? '';
        return (this.inside && this.words[x]) || x;
      });
    }
    return null;
  }
}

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
export const brawlerName = (b: { name: string; ko: string } | undefined, key: string): string => (b ? (lang === 'ko' ? b.ko : b.name) : key);
