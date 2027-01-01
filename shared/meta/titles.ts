/**
 * The names of modes and ranked maps in the languages the game can be set to, for reading the title of the draft screen.
 * The official API knows them in English only. Two sites that the app reads anyway show the game's own translations;
 * each language is one page, read once in a while by the player's own app and never passed on.
 */
import { MODES } from './seed.ts';
import { parseKoreanMaps, parseTitleNames } from './siteParse.ts';

export interface TitleNames {
  lang: string;
  /** By mode id. */
  modes: Record<string, string>;
  /** By English name. */
  maps: Record<string, string>;
}
interface Kept {
  /** When the page was last asked for, and when it last answered well. */
  tried: number;
  t: number;
  names: TitleNames;
}
export type TitleStore = Record<string, Kept>;

const PLANET: Record<string, string> = { de: 'de', es: 'es', fi: 'fi', fr: 'fr', id: 'id', it: 'it', ms: 'ms', nl: 'nl', pl: 'pl', pt: 'pt-br', tr: 'tr' };
/** The most spoken first: they are tried in this order. */
export const TITLE_LANGS = ['ko', 'es', 'pt', 'tr', 'fr', 'de', 'it', 'pl', 'id', 'ms', 'nl', 'fi'];
const DAY = 86400_000;
const KEEP = 60 * DAY;

/** Known without asking anybody: the modes in Korean and in Japanese. */
const BUILT_IN: TitleNames[] = [
  { lang: 'ko', modes: Object.fromEntries(Object.entries(MODES).map(([id, m]) => [id, m.ko])), maps: {} },
  { lang: 'ja', modes: { gemGrab: 'エメラルドハント', brawlBall: 'ブロストライカー', heist: '強奪', bounty: '賞金稼ぎ', hotZone: 'ホットゾーン', knockout: 'ノックアウト' }, maps: {} },
];

/** The languages of a phone ("pt-BR", "in-ID") as this list knows them. */
export function titleLangs(tags: readonly string[]): string[] {
  const out = tags.map((x) => x.toLowerCase().split(/[-_]/)[0]).map((x) => (x === 'in' ? 'id' : x));
  return [...new Set(out)].filter((x) => TITLE_LANGS.includes(x));
}

/** Everything known so far. */
export const knownTitles = (store: TitleStore): TitleNames[] => [...BUILT_IN.filter((b) => !store[b.lang]?.t), ...Object.values(store).filter((k) => k.t > 0).map((k) => k.names)];

/** Reads what is missing or old for these languages, one page after the other. True when something new was learned. */
export async function updateTitles(store: TitleStore, langs: string[], maps: string[], page: (url: string) => Promise<string>, pause = 1000): Promise<boolean> {
  let news = false;
  let asked = false;
  for (const lang of langs) {
    if (!TITLE_LANGS.includes(lang)) continue;
    const old = store[lang];
    const complete = !!old?.t && maps.every((m) => old.names.maps[m]);
    const age = Date.now() - (old?.tried ?? 0);
    // A new map in the pool is asked for again, but not more than once a day.
    if (age < (complete ? KEEP : DAY)) continue;
    if (asked) await new Promise((r) => setTimeout(r, pause));
    asked = true;
    let got: Pick<TitleNames, 'modes' | 'maps'> | null = null;
    try {
      got = lang === 'ko' ? { modes: BUILT_IN[0].modes, maps: parseKoreanMaps(await page('https://brawlstats.org/mode')) } : parseTitleNames(await page(`https://www.brawlplanet.com/${PLANET[lang]}/maps`), maps);
    } catch {
      /* tried again another day; the names known before stay */
    }
    const ok = !!got && Object.keys(got.maps).length > 0;
    store[lang] = {
      tried: Date.now(),
      t: ok ? Date.now() : (old?.t ?? 0),
      names: ok ? { lang, modes: got!.modes, maps: { ...old?.names.maps, ...got!.maps } } : (old?.names ?? { lang, modes: {}, maps: {} }),
    };
    news ||= ok;
  }
  return news;
}
