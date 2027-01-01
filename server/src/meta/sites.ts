/**
 * Meta from public websites that allow automated reading.
 *  - brawl-up.com   robots.txt: Allow /, ai-input=yes; its terms only forbid unreasonable load.
 *  - brawlstats.org robots.txt: Allow /; no terms against it were found.
 * Left out on purpose: noff.gg and fandom refuse automated requests, brawltime.ninja asks for a
 * key, brawlmetrics.gg forbids scraping in its terms, Brawlify's API blocks bots.
 * Only names, numbers and "recommended" marks are kept; no text is copied.
 */
import { t } from '../../../shared/i18n.ts';
import { parseBrawlStatsTiers, parseBrawlUpPage, parseBrawlUpTiers, squash } from '../../../shared/meta/siteParse.ts';
import { knownTitles, type TitleNames, type TitleStore, updateTitles } from '../../../shared/meta/titles.ts';
import { db, getRoster, tx } from '../db.ts';

const UA = 'Mozilla/5.0 (compatible; personal-meta-reader/1.0)';
const GAP_MS = 1500;
const DAY = 86400_000;
const TIER_EVERY = DAY;
const PAGE_EVERY = 7 * DAY;

db.exec(`
CREATE TABLE IF NOT EXISTS site_facts (
  source TEXT NOT NULL,
  brawler TEXT NOT NULL,
  data TEXT NOT NULL,
  fetched INTEGER NOT NULL,
  PRIMARY KEY (source, brawler)
);`);

async function page(url: string): Promise<string> {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}`);
  return await r.text();
}

const put = db.prepare('INSERT INTO site_facts (source, brawler, data, fetched) VALUES (?, ?, ?, ?) ON CONFLICT(source, brawler) DO UPDATE SET data = excluded.data, fetched = excluded.fetched');
const newest = (source: string) => (db.prepare('SELECT MAX(fetched) AS t, COUNT(*) AS n FROM site_facts WHERE source = ?').get(source) as { t: number | null; n: number });

let cache: Map<string, Map<string, any>> | null = null;
export function siteFacts(source: string): Map<string, any> {
  if (!cache) {
    cache = new Map();
    for (const r of db.prepare('SELECT source, brawler, data FROM site_facts').all() as any[]) {
      if (!cache.has(r.source)) cache.set(r.source, new Map());
      cache.get(r.source)!.set(r.brawler, JSON.parse(r.data));
    }
  }
  return cache.get(source) ?? new Map();
}

const state = { running: false, message: '', errors: [] as string[], timer: null as NodeJS.Timeout | null };
const pause = () => new Promise((r) => setTimeout(r, GAP_MS));

/** Reads whatever is due: tier lists daily, the 111 brawler pages weekly, one request every 1.5 s. */
export async function refreshSites(force = false, onDone?: () => void): Promise<string> {
  if (state.running) return t('이미 수집 중입니다.', 'Already fetching.');
  state.running = true;
  state.errors = [];
  const now = Date.now();
  const done: string[] = [];
  try {
    const roster = getRoster();
    const bySquash = new Map(roster.map((b) => [squash(b.key === 'RUFFS' ? 'COL RUFFS' : b.key), b.key]));
    const koToKey = new Map(roster.map((b) => [squash(b.ko), b.key]));
    let slugs: Record<string, string> = {};

    const due = (src: string, every: number) => force || now - (newest(src).t ?? 0) > every;
    if (due('brawlup-tier', TIER_EVERY) || due('brawlup-page', PAGE_EVERY)) {
      try {
        state.message = t('brawl-up.com 티어표', 'brawl-up.com tier list');
        const p = parseBrawlUpTiers(await page('https://brawl-up.com/tierlist'));
        slugs = p.slugs;
        const rows = Object.entries(p.index).flatMap(([k, v]) => (bySquash.has(k) ? [[bySquash.get(k)!, v] as const] : []));
        if (rows.length < 60) throw new Error(t(`brawl-up.com 티어표 형식이 바뀐 것 같습니다 (${rows.length}명)`, `The brawl-up.com tier list seems to have changed its layout (${rows.length})`));
        tx(() => rows.forEach(([k, v]) => put.run('brawlup-tier', k, JSON.stringify(v), now)));
        done.push(t(`brawl-up 티어 ${rows.length}명`, `brawl-up tiers ${rows.length}`));
      } catch (e) {
        state.errors.push((e as Error).message);
      }
      await pause();
    }
    if (due('brawlstats-tier', TIER_EVERY)) {
      try {
        state.message = t('brawlstats.org 경쟁전 티어', 'brawlstats.org ranked tiers');
        const tiers = parseBrawlStatsTiers(await page('https://brawlstats.org/tier'), koToKey);
        const rows = Object.entries(tiers);
        if (rows.length < 40) throw new Error(t(`brawlstats.org 티어표 형식이 바뀐 것 같습니다 (${rows.length}명)`, `The brawlstats.org tier list seems to have changed its layout (${rows.length})`));
        tx(() => rows.forEach(([k, v]) => put.run('brawlstats-tier', k, JSON.stringify(v), now)));
        done.push(t(`brawlstats 티어 ${rows.length}명`, `brawlstats tiers ${rows.length}`));
      } catch (e) {
        state.errors.push((e as Error).message);
      }
      await pause();
    }
    if (Object.keys(slugs).length && due('brawlup-page', PAGE_EVERY)) {
      let n = 0;
      let fails = 0;
      for (const b of roster) {
        const slug = slugs[squash(b.key === 'RUFFS' ? 'COL RUFFS' : b.key)];
        if (!slug) continue;
        state.message = t(`brawl-up.com 브롤러 ${n + 1}/${roster.length}`, `brawl-up.com brawler ${n + 1}/${roster.length}`);
        try {
          const p = parseBrawlUpPage(await page(`https://brawl-up.com/brawlers/${slug}`));
          if (p.starPowers.length || p.gadgets.length) {
            put.run('brawlup-page', b.key, JSON.stringify(p), Date.now());
            n++;
          }
        } catch (e) {
          state.errors.push((e as Error).message);
          // A site that starts refusing is left alone.
          if (++fails >= 3 || /\b(401|403|429)\b/.test((e as Error).message)) break;
        }
        await pause();
      }
      done.push(t(`brawl-up 세팅 ${n}명`, `brawl-up builds ${n}`));
    }
  } finally {
    state.running = false;
    state.message = '';
    cache = null;
  }
  if (done.length) onDone?.();
  return done.join(', ') || (state.errors.length ? t(`실패: ${state.errors[0]}`, `Failed: ${state.errors[0]}`) : t('새로 받을 것이 없습니다.', 'Nothing new to fetch.'));
}

export function startSites(onDone: () => void) {
  const tick = () => {
    refreshSites(false, onDone)
      .then((m) => console.log(`[sites] ${m}`))
      .catch((e) => console.warn('[sites]', e));
  };
  state.timer = setTimeout(tick, 20_000);
  setInterval(tick, 6 * 3600_000).unref();
}

export function siteStatus() {
  const one = (source: string, label: string, url: string) => ({ source, label, url, ...newest(source) });
  return {
    running: state.running,
    message: state.message,
    errors: state.errors.slice(0, 3),
    sources: [
      one('brawlup-tier', t('brawl-up.com 메타 지수', 'brawl-up.com meta index'), 'https://brawl-up.com/tierlist'),
      one('brawlup-page', t('brawl-up.com 추천 세팅', 'brawl-up.com builds'), 'https://brawl-up.com/tierlist'),
      one('brawlstats-tier', t('brawlstats.org 경쟁전 티어', 'brawlstats.org ranked tiers'), 'https://brawlstats.org/tier'),
    ],
  };
}

/** The names of modes and maps in other languages, kept beside the other facts. */
let titling: Promise<unknown> = Promise.resolve();
export function titleNames(langs: string[], maps: string[]): Promise<TitleNames[]> {
  const next = titling.then(async () => {
    const store = Object.fromEntries(siteFacts('titles')) as TitleStore;
    if (langs.length) {
      await updateTitles(store, langs, maps, page, GAP_MS);
      tx(() => langs.forEach((l) => store[l] && put.run('titles', l, JSON.stringify(store[l]), Date.now())));
      cache = null;
    }
    return knownTitles(store);
  });
  titling = next.catch(() => {});
  return next;
}
