/** Reads the public pages of brawl-up.com and brawlstats.org: names, numbers and "recommended" marks only. */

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

/** The official Korean name of a ranked map, from the title of its page on brawlstats.org. */
export function parseMapTitle(html: string): string | null {
  const m = /<title>\s*브롤스타즈\s+(.+?)\s+추천 브롤러/.exec(html);
  const name = m?.[1].trim();
  return name && name.length <= 30 && !/[<>]/.test(name) ? name : null;
}
