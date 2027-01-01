/** Reads the public pages of brawl-up.com, brawlstats.org and brawlplanet.com: names, numbers and "recommended" marks only. */
import { MODES } from './seed.ts';

export interface BrawlUpPage {
  role: string | null;
  starPowers: string[];
  gadgets: string[];
  recStar: string | null;
  recGadget: string | null;
  recGears: string[];
  modes: Record<string, { win: number; games: number }>;
}

const strip = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&#x27;/g, "'").replace(/\s+/g, ' ').trim();
/** Letters and digits only, so "Larry & Lawrie", "LARRY & LAWRIE" and "larry_lawrie" agree. */
export const squash = (s: string) => s.toUpperCase().replace(/&AMP;/g, '').replace(/[^A-Z0-9가-힣]/g, '');

export function parseBrawlUpTiers(html: string): { index: Record<string, number>; slugs: Record<string, string> } {
  const index: Record<string, number> = {};
  const slugs: Record<string, string> = {};
  for (const m of html.matchAll(/href="\/brawlers\/([a-z0-9_-]+)"[^>]*title="([^"]+?) · Meta Index (\d+)"/g)) {
    const key = squash(m[2].replace(/&amp;/g, '&'));
    index[key] = Number(m[3]);
    slugs[key] = m[1];
  }
  return { index, slugs };
}

const MODE_IDS: Record<string, string> = { 'Gem Grab': 'gemGrab', 'Brawl Ball': 'brawlBall', Heist: 'heist', Bounty: 'bounty', 'Hot Zone': 'hotZone', Knockout: 'knockout' };

export function parseBrawlUpPage(html: string): BrawlUpPage {
  const section = (from: RegExp, to: RegExp) => {
    const i = html.search(from);
    if (i < 0) return '';
    const rest = html.slice(i);
    const j = rest.slice(10).search(to);
    return j < 0 ? rest.slice(0, 6000) : rest.slice(0, j + 10);
  };
  const items = (s: string) =>
    [...s.matchAll(/<div class="bd-build-item( bd-build-item--recommended)?">[\s\S]*?<div class="bd-build-item__name">([\s\S]*?)<\/div>/g)].map((m) => ({
      name: strip(m[2].replace(/<span class="bd-recommended-tag[\s\S]*$/, '')),
      rec: !!m[1],
    }));
  const build = section(/id="build"/, /<\/section>/);
  const cut = (a: RegExp, b: RegExp) => {
    const i = build.search(a);
    const rest = i < 0 ? '' : build.slice(i);
    const j = rest.search(b);
    return j < 0 ? rest : rest.slice(0, j);
  };
  const sp = items(cut(/section\.star_powers/, /section\.gadgets/));
  const gd = items(cut(/section\.gadgets/, /section\.rec_gears/));
  const gears = [...cut(/section\.rec_gears/, /hub-build-cta/).matchAll(/bd-gear-chip--recommended[\s\S]*?<\/span><span>([^<]+)<\/span>/g)].map((m) => strip(m[1]).toUpperCase());
  const text = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, '|')
    .replace(/&amp;/g, '&')
    .replace(/(\|\s*)+/g, '|');
  const modes: BrawlUpPage['modes'] = {};
  const at = text.indexOf('|Win rate by mode|');
  if (at >= 0)
    for (const m of text.slice(at, at + 700).matchAll(/\|(Gem Grab|Brawl Ball|Heist|Bounty|Hot Zone|Knockout)\|([\d.]+)%\|([\d,]+) games/g))
      modes[MODE_IDS[m[1]]] = { win: Math.round(Number(m[2]) * 10) / 1000, games: Number(m[3].replace(/,/g, '')) };
  const role = /\|(DAMAGE DEALER|TANK|ASSASSIN|SUPPORT|CONTROLLER|MARKSMAN|ARTILLERY)\|/.exec(text)?.[1] ?? null;
  return { role, starPowers: sp.map((x) => x.name), gadgets: gd.map((x) => x.name), recStar: sp.find((x) => x.rec)?.name ?? null, recGadget: gd.find((x) => x.rec)?.name ?? null, recGears: gears, modes };
}

/** brawlstats.org lists ranked tiers as plain text: "OP", then 1..5, each followed by Korean names. */
export function parseBrawlStatsTiers(html: string, koToKey: Map<string, string>): Record<string, number> {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, '|').replace(/&amp;/g, '&').replace(/(\|\s*)+/g, '|');
  const at = text.search(/브롤러 전체 티어표/);
  const out: Record<string, number> = {};
  if (at < 0) return out;
  let tier: number | null = null;
  for (const token of text.slice(at, at + 9000).split(/[|,·]/).map((t) => t.trim())) {
    const t = /^(OP|[1-5])\s*티어/.exec(token) ?? /^(OP|[1-5])$/.exec(token);
    if (t) {
      tier = t[1] === 'OP' ? 0 : Number(t[1]);
      continue;
    }
    const key = koToKey.get(squash(token.replace(/s*(카운터|빌드)$/, '')));
    if (key && tier !== null && !(key in out)) out[key] = tier;
  }
  return out;
}

/** One ranked map on brawlplanet.com: each brawler's win rate and the share of matches it is in. */
export interface PlanetMap {
  /** Ranked matches on the map the figures come from. */
  matches: number;
  latest: number | null;
  rows: Record<string, { wr: number; ur: number }>;
}

/** The address of a map on brawlplanet.com: "Belle's Rock" in knockout is bellesrock_knockout. */
export const planetSlug = (map: string, mode: string) => `${map.toLowerCase().replace(/[^a-z0-9]/g, '')}_${mode.toLowerCase()}`;

/**
 * The ranked table of a brawlplanet.com map page. The page carries it as data ("individual": brawler, wr = win %,
 * ur = share of matches with the brawler) next to its number of matches; that number must be the one the page prints
 * for ranked games, so trophy-ladder figures are never taken for ranked ones. Keys are squashed names.
 */
export function parsePlanetMap(html: string): PlanetMap | null {
  const shown = /Win rates from ([\d,]+) Ranked matches/.exec(html);
  if (!shown) return null;
  const matches = Number(shown[1].replace(/,/g, ''));
  // The data sits in script strings: quotes come escaped, and "&" as &.
  const s = html.replace(/\\"/g, '"').replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  const at = s.indexOf(`"match_count":${matches}`);
  const start = at < 0 ? -1 : s.lastIndexOf('"individual":[', at);
  if (start < 0) return null;
  const rows: PlanetMap['rows'] = {};
  for (const m of s.slice(start, at).matchAll(/\{"brawler":"([^"]{1,40})","wr":([\d.]+),"ur":([\d.]+)/g)) rows[squash(m[1])] = { wr: Math.round(Number(m[2]) * 10) / 1000, ur: Math.round(Number(m[3]) * 10) / 1000 };
  const latest = /"latest_match_time":(\d{9,})/.exec(s.slice(at, at + 400));
  return Object.keys(rows).length >= 40 ? { matches, latest: latest ? Number(latest[1]) * 1000 : null, rows } : null;
}

const plainName = (s: string) => s.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').trim();
const isName = (s: string) => s.length > 0 && s.length <= 40 && !/[<>{}]/.test(s);

/** The official Korean names of the ranked maps, by English name, from the links on brawlstats.org/mode. */
export function parseKoreanMaps(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/<a href="\/mode\/\w+\/([^"/]+)">([^<]+)<\/a>/g)) {
    const ko = plainName(m[2]);
    if (isName(ko) && /[가-힣]/.test(ko)) out[decodeURIComponent(m[1])] = ko;
  }
  return out;
}

/**
 * The game's own names of modes and maps in one language, from a language version of brawlplanet.com/maps. The page
 * carries them as data, by English name in capitals, inside a script text (so everything is escaped twice).
 */
export function parseTitleNames(html: string, maps: string[]): { modes: Record<string, string>; maps: Record<string, string> } | null {
  const find = (en: string): string | null => {
    const key = en.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`\\\\"${key}\\\\":\\\\"((?:[^"\\\\]|\\\\(?!"))*)\\\\"`).exec(html);
    if (!m) return null;
    try {
      const name = plainName(JSON.parse(`"${JSON.parse(`"${m[1]}"`)}"`) as string);
      return isName(name) ? name : null;
    } catch {
      return null;
    }
  };
  const list = (rows: [string, string][]) => Object.fromEntries(rows.flatMap(([k, en]) => ((x) => (x ? [[k, x]] : []))(find(en))));
  const out = { modes: list(Object.entries(MODES).map(([id, m]) => [id, m.en])), maps: list(maps.map((m) => [m, m])) };
  return Object.keys(out.modes).length === Object.keys(MODES).length ? out : null;
}
