/**
 * The app without a server: the same questions the PC server answers, answered in the page from the
 * published statistics bundle. Used by the web page and the Android app.
 */
import { type Bundle, isBundle, unpackAbilities, unpackRoster, unpackStats, unpackTop } from '../../../shared/engine/bundle.ts';
import { analyzeDraft } from '../../../shared/engine/draft.ts';
import { freeBrawlers, hasBuffies, provideFacts, type SiteSource } from '../../../shared/engine/facts.ts';
import { loadout } from '../../../shared/engine/loadout.ts';
import { upgradeAdvice } from '../../../shared/engine/upgrade.ts';
import { type Ctx, MetaModel } from '../../../shared/engine/model.ts';
import { META_MIX, WEIGHTS } from '../../../shared/engine/scoring.ts';
import { brawlerDetail, summarise, tierList } from '../../../shared/engine/service.ts';
import { addMatches } from '../../../shared/engine/stats.ts';
import { BUFFIE_BRAWLERS } from '../../../shared/meta/buffies.ts';
import { FREE_SEED, freeAt, newerFree } from '../../../shared/meta/free.ts';
import { MODES } from '../../../shared/meta/seed.ts';
import { getLang, learnKorean, t } from '../../../shared/i18n.ts';
import { parseBrawlStatsTiers, parseBrawlUpPage, parseBrawlUpTiers, parseMapTitle, parsePlanetMap, type PlanetMap, planetSlug, squash } from '../../../shared/meta/siteParse.ts';
import { SOMEONE_CHECKED, SOMEONE_LOADOUT_COUNT, SOMEONE_TIERS, someoneVideos } from '../../../shared/meta/someone.ts';
import type { Brawler, MetaSources, Role, Settings, Status } from '../../../shared/types.ts';
import type { Api, UserMatch } from './api.ts';
import { parsePlayer } from '../../../shared/engine/inventory.ts';
import { matesFromBattles } from '../../../shared/engine/party.ts';
import { answer, type DaptyWorld } from '../../../shared/dapty/answer.ts';
import { brief, runTool } from '../../../shared/dapty/tools.ts';
import { gamesFromBattles } from '../../../shared/dapty/record.ts';
import { isProStats } from '../../../shared/meta/pro.ts';
import { native, playerJson, sitePage } from './native.ts';
import type { TaughtImage } from './recognizer.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Where newer statistics are published; the bundled copy is used until they arrive. */
const REMOTE = import.meta.env.VITE_DATA_URL || './data/meta.json';
const CACHE = 'draftlab-data';

// ---------- small stores ----------
function load<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}
const save = (key: string, v: unknown) => localStorage.setItem(key, JSON.stringify(v));
type Taught = TaughtImage & { created: number };

// ---------- statistics ----------
interface World {
  bundle: Bundle;
  roster: Brawler[];
  model: MetaModel;
  /** Masters-and-up games only, in bundles that carry them. */
  top: MetaModel | null;
}
let world: World | null = null;
let opening: Promise<World> | null = null;

function build(bundle: Bundle): World {
  const edits = load<Record<string, { ko?: string; role?: Role }>>('draftlab.roster', {});
  const roster = unpackRoster(bundle)
    .map((b) => ({ ...b, ...edits[b.key] }))
    .sort((a, b) => a.ko.localeCompare(b.ko, 'ko'));
  const stats = unpackStats(bundle);
  addMatches(
    stats,
    load<UserMatch[]>('draftlab.matches', []).map((m) => ({ mode: m.mode, map: m.map, a: [m.a1, m.a2, m.a3], b: [m.b1, m.b2, m.b3], winner: m.winner === 0 ? 0 : 1 })),
  );
  const top = unpackTop(bundle);
  return (world = { bundle, roster, model: new MetaModel(stats, roster, bundle.calibration.alpha), top: top ? new MetaModel(top, roster, bundle.calibration.alpha) : null });
}

async function read(url: string, fresh = false): Promise<Bundle | null> {
  try {
    const r = await fetch(url, fresh ? { cache: 'no-cache' } : undefined);
    const x: unknown = r.ok ? await r.json() : null;
    return isBundle(x) ? x : null;
  } catch {
    return null;
  }
}
async function cached(): Promise<Bundle | null> {
  try {
    const r = await (await caches.open(CACHE)).match('/bundle');
    const x: unknown = r ? await r.json() : null;
    return isBundle(x) ? x : null;
  } catch {
    return null;
  }
}

let checked = 0;
/** Fetches newer statistics at most every three hours; returns whether something changed. */
async function update(force = false): Promise<boolean> {
  if (!force && Date.now() - checked < 3 * HOUR) return false;
  checked = Date.now();
  const b = await read(REMOTE, true);
  if (!b || (world && b.made <= world.bundle.made)) return false;
  build(b);
  try {
    await (await caches.open(CACHE)).put('/bundle', new Response(JSON.stringify(b)));
  } catch {
    /* no storage: it is fetched again next time */
  }
  return true;
}

async function open(): Promise<World> {
  if (world) return world;
  opening ??= (async () => {
    const found = [await cached(), await read('./data/meta.json')].filter((b): b is Bundle => !!b).sort((a, b) => b.made - a.made)[0] ?? (await read(REMOTE, true));
    if (!found) throw new Error(t('자료를 받지 못했어요. 인터넷 연결을 확인해 주세요.', 'Could not get the data. Please check the internet connection.'));
    build(found);
    void update();
    void refreshSites();
    return world!;
  })();
  try {
    return await opening;
  } catch (e) {
    opening = null;
    throw e;
  }
}

// ---------- other sites (Android app only: browsers are not allowed to read them) ----------
interface SiteStore {
  t: Partial<Record<SiteSource, number>>;
  up: Record<string, number>;
  bs: Record<string, number>;
  slugs: Record<string, string>;
  pages: Record<string, { t: number; d: unknown }>;
  /** Brawl Planet's ranked table of each map drafted on (roster keys), or null when the page had none. */
  planet: Record<string, { t: number; d: PlanetMap | null }>;
}
const site: SiteStore = { t: {}, up: {}, bs: {}, slugs: {}, pages: {}, planet: {}, ...load<Partial<SiteStore>>('draftlab.sites', {}) };
const siteState = { running: false, errors: [] as string[] };
const siteName = (k: string) => squash(k === 'RUFFS' ? 'COL RUFFS' : k);

provideFacts({
  site: (s) => {
    if (s === 'brawlup-tier') return new Map(Object.entries(site.up));
    if (s === 'brawlstats-tier') return new Map(Object.entries(site.bs));
    // Pages are only fetched for brawlers that were picked, so their mode results cannot be compared across everyone.
    if (s === 'brawlup-page') return new Map(Object.entries(site.pages).map(([k, v]) => [k, v.d]));
    if (s === 'brawlplanet-map') return new Map(Object.entries(site.planet).flatMap(([m, v]) => (v.d ? [[m, v.d] as const] : [])));
    return new Map();
  },
  abilities: (k) => unpackAbilities(world!.bundle, k),
  buffies: (k) => (world!.bundle.buffies?.length ? world!.bundle.buffies : BUFFIE_BRAWLERS).includes(k),
  free: () => freeAt(newerFree(FREE_SEED, world?.bundle.free)),
  pro: () => (isProStats(world?.bundle.pro) ? world!.bundle.pro : null),
  top: () => world?.top ?? null,
});

async function refreshSites(force = false): Promise<string> {
  if (!native() || siteState.running || !world) return native() ? '' : t('메타 사이트 자료는 앱에서만 받을 수 있어요.', 'Meta site data can only be fetched in the app.');
  const due = (s: SiteSource) => force || Date.now() - (site.t[s] ?? 0) > DAY;
  siteState.running = true;
  siteState.errors = [];
  const done: string[] = [];
  const one = async (s: SiteSource, label: string, f: () => Promise<number>) => {
    if (!due(s)) return;
    try {
      const n = await f();
      site.t[s] = Date.now();
      done.push(t(`${label} ${n}명`, `${label} ${n} brawlers`));
    } catch (e) {
      siteState.errors.push((e as Error).message);
    }
  };
  const bySquash = new Map(world.roster.map((b) => [siteName(b.key), b.key]));
  await one('brawlup-tier', 'brawl-up', async () => {
    const p = parseBrawlUpTiers(await sitePage('https://brawl-up.com/tierlist'));
    const rows = Object.entries(p.index).flatMap(([k, v]) => (bySquash.has(k) ? [[bySquash.get(k)!, v] as const] : []));
    if (rows.length < 60) throw new Error(t('brawl-up.com 티어표 형식이 바뀐 것 같아요.', 'The brawl-up.com tier list seems to have changed its layout.'));
    site.up = Object.fromEntries(rows);
    site.slugs = p.slugs;
    return rows.length;
  });
  await one('brawlstats-tier', 'brawlstats', async () => {
    const tiers = parseBrawlStatsTiers(await sitePage('https://brawlstats.org/tier'), new Map(world!.roster.map((b) => [squash(b.ko), b.key])));
    if (Object.keys(tiers).length < 40) throw new Error(t('brawlstats.org 티어표 형식이 바뀐 것 같아요.', 'The brawlstats.org tier list seems to have changed its layout.'));
    site.bs = tiers;
    return Object.keys(tiers).length;
  });
  siteState.running = false;
  save('draftlab.sites', site);
  return done.join(', ') || siteState.errors[0] || t('이미 최신이에요.', 'Already up to date.');
}

// ---------- Korean map names (the app only, when Korean is chosen) ----------
// The official API names maps in English only. The Korean site that is already read for its tier
// list has a page per ranked map whose title carries the official Korean name; each is read once.
const korean = load<{ maps: Record<string, string>; tried: Record<string, number> }>('draftlab.korean', { maps: {}, tried: {} });
learnKorean(Object.entries(korean.maps));
let naming = false;
async function koreanMapNames(maps: [string, string][]) {
  if (naming || !native() || getLang() !== 'ko') return;
  naming = true;
  let learned = false;
  try {
    for (const [name, mode] of maps) {
      if (korean.maps[name] || Date.now() - (korean.tried[name] ?? 0) < 7 * DAY) continue;
      korean.tried[name] = Date.now();
      try {
        const ko = parseMapTitle(await sitePage(`https://brawlstats.org/mode/${mode}/${encodeURIComponent(name)}`));
        if (ko) {
          korean.maps[name] = ko;
          learned = true;
        }
      } catch {
        /* the English name stays */
      }
      save('draftlab.korean', korean);
      await new Promise((r) => setTimeout(r, 400));
    }
  } finally {
    naming = false;
  }
  if (learned) {
    learnKorean(Object.entries(korean.maps));
    window.dispatchEvent(new Event('draftlab:names'));
  }
}

/**
 * Brawl Planet's ranked table for the map being drafted: one page, at most once a day per map, and only for maps
 * actually drafted on (a page is about half a megabyte). Read for this player's own advice only, never passed on.
 */
const planetBusy = new Set<string>();
async function planetOf(map: string | null, mode: string | null): Promise<void> {
  const old = map ? site.planet[map] : undefined;
  if (!native() || !map || !mode || !world || planetBusy.has(map) || (old && Date.now() - old.t < DAY)) return;
  planetBusy.add(map);
  try {
    const p = parsePlanetMap(await sitePage(`https://www.brawlplanet.com/maps/${planetSlug(map, mode)}`));
    const byName = new Map(world.roster.flatMap((b) => [[squash(b.key), b.key] as const, [siteName(b.key), b.key] as const]));
    const rows = p ? Object.fromEntries(Object.entries(p.rows).flatMap(([k, v]) => (byName.has(k) ? [[byName.get(k)!, v] as const] : []))) : {};
    site.planet[map] = { t: Date.now(), d: p && Object.keys(rows).length >= 40 ? { ...p, rows } : (old?.d ?? null) };
    site.t['brawlplanet-map'] = Date.now();
  } catch {
    // Tried again tomorrow; what was read before stays.
    site.planet[map] = { t: Date.now(), d: old?.d ?? null };
  } finally {
    planetBusy.delete(map);
    save('draftlab.sites', site);
  }
}

/** The recommended build of one brawler, kept for a week. */
async function sitePageOf(key: string): Promise<void> {
  const slug = site.slugs[siteName(key)];
  if (!native() || !slug || Date.now() - (site.pages[key]?.t ?? 0) < 7 * DAY) return;
  try {
    const p = parseBrawlUpPage(await sitePage(`https://brawl-up.com/brawlers/${slug}`));
    if (p.starPowers.length || p.gadgets.length) site.pages[key] = { t: Date.now(), d: p };
    save('draftlab.sites', site);
  } catch {
    /* the advice works without it and says so */
  }
}

// ---------- the api ----------
/** Current ranked maps: the ones with enough recent games. */
const rankedMaps = (w: World) => [...w.model.stats.mapMatches].filter(([, n]) => n >= 300).map(([m]) => m);
const daptyWorld = (w: World): DaptyWorld => ({ model: w.model, top: w.top, roster: w.roster, maps: rankedMaps(w), windowDays: w.bundle.windowDays });
const ctxOf = (w: World, mode: string | null, map: string | null): Ctx => ({
  map: map || null,
  mode: mode ?? w.bundle.maps.find(([n]) => n.toLowerCase() === map?.toLowerCase())?.[1] ?? w.model.stats.mapMode.get(map ?? '') ?? null,
});
const sum = (w: World, ctx: Ctx) => summarise(w.model, ctx, w.model.stats.matches, w.bundle.windowDays, w.bundle.calibration.calibrated);
const no = (what: string, en: string) => () => Promise.reject(new Error(t(`${what}은(는) PC 버전에서만 쓸 수 있어요.`, `${en} only works in the PC version.`)));

export const localApi: Api = {
  brawlers: async () => (await open()).roster,
  patchBrawler: async (key, patch) => {
    const edits = load<Record<string, object>>('draftlab.roster', {});
    save('draftlab.roster', { ...edits, [key]: { ...edits[key], ...patch } });
    build((await open()).bundle);
    return {};
  },
  modes: async () => MODES,
  maps: async () => {
    const w = await open();
    void koreanMapNames(w.bundle.maps);
    return w.bundle.maps
      .map(([name, mode]) => ({ name, mode, games: w.model.stats.mapMatches.get(name) ?? 0 }))
      .sort((a, b) => a.mode.localeCompare(b.mode) || b.games - a.games || a.name.localeCompare(b.name));
  },
  tier: async (mode, map, top = false) => {
    const w = await open();
    const ctx = ctxOf(w, mode, map);
    if (top && w.top) return { rows: tierList(w.top, w.roster, ctx), data: summarise(w.top, ctx, w.top.stats.matches, w.bundle.windowDays, w.bundle.calibration.calibrated), ctx, top: true };
    return { rows: tierList(w.model, w.roster, ctx), data: sum(w, ctx), ctx, top: false };
  },
  brawler: async (key, mode, map) => {
    const w = await open();
    return brawlerDetail(w.model, w.roster, key, ctxOf(w, mode, map));
  },
  analyze: async (state, mains, inventory, _signal, owner) => {
    const w = await open();
    void update();
    const ctx = ctxOf(w, state.mode, state.map);
    // The map's Brawl Planet table is read when the map is first drafted on; never wait long for it.
    await Promise.race([planetOf(ctx.map, ctx.mode), new Promise((r) => setTimeout(r, 1500))]);
    return analyzeDraft(w.model, w.roster, state, ctx, mains, sum(w, ctx), inventory, owner);
  },
  loadout: async (b) => {
    const w = await open();
    // The preparation screen lasts 15 seconds: never wait long for a website.
    await Promise.race([Promise.all(b.brawlers.map(sitePageOf)), new Promise((r) => setTimeout(r, 1200))]);
    const ctx = ctxOf(w, b.mode, b.map);
    return b.brawlers.map((k) => loadout(w.roster, k, ctx.map, ctx.mode, b.ally.filter((a) => a !== k), b.enemy, b.owned?.[k] ?? (k === b.mine ? b.inventory : null)));
  },
  upgrades: async (inventory, mains) => {
    const w = await open();
    return upgradeAdvice(w.model, w.roster, inventory, rankedMaps(w), mains);
  },
  dapty: async (ask) => {
    const w = await open();
    void update();
    return answer(daptyWorld(w), ask);
  },
  daptyBrief: async (ask) => ({ text: brief(daptyWorld(await open()), ask) }),
  daptyTool: async (ask) => runTool(daptyWorld(await open()), ask),
  parts: async () => {
    const w = await open();
    return Object.fromEntries(w.roster.map((b) => [b.key, { ...unpackAbilities(w.bundle, b.key), buffies: hasBuffies(b.key) }]));
  },
  free: async () => {
    await open();
    return freeBrawlers();
  },
  player: async (tag) => parsePlayer(await playerJson(tag)),
  mates: async (tag) => {
    const log = await playerJson(tag, 'battlelog');
    return { ...matesFromBattles(log, tag), games: gamesFromBattles(log, tag) };
  },
  status: async () => {
    const w = await open();
    const mine = load<UserMatch[]>('draftlab.matches', []).length;
    const s: Status = {
      version: __APP_VERSION__,
      collector: { enabled: false, running: false, lastRun: null, nextRunAt: null, playersKnown: 0, intervalMin: 0 },
      data: {
        totalMatches: w.bundle.matches + mine,
        windowMatches: w.bundle.matches,
        windowDays: w.bundle.windowDays,
        minLevel: 0,
        bySource: { ranked: w.bundle.matches, ...(mine ? { user: mine } : {}) },
        newestMatch: w.bundle.newest,
        roster: w.roster.length,
        rosterSynced: true,
      },
      model: w.bundle.calibration,
    };
    return s;
  },
  metaSources: async () => {
    const w = await open();
    const s: MetaSources = {
      weights: WEIGHTS,
      mix: META_MIX,
      someone: { channel: 'https://www.youtube.com/@Someone_BS', checked: SOMEONE_CHECKED, videos: someoneVideos(), tiers: Object.values(SOMEONE_TIERS).flat().length, loadouts: SOMEONE_LOADOUT_COUNT },
      sites: {
        running: siteState.running,
        message: native() ? '' : t('메타 사이트 자료는 앱에서만 받을 수 있어요. 웹에서는 그 몫을 섬원과 경쟁전 기록이 나눠 가져요.', 'Meta site data can only be fetched in the app. On the web, SOMEONE and the ranked matches share its part.'),
        errors: siteState.errors,
        sources: [
          { source: 'own', label: t('경쟁전 기록 집계', 'Ranked matches counted'), url: 'https://developer.brawlstars.com', t: w.bundle.made, n: w.roster.length },
          { source: 'brawlup-tier', label: t('brawl-up.com 메타 지수', 'brawl-up.com meta index'), url: 'https://brawl-up.com/tierlist', t: site.t['brawlup-tier'] ?? null, n: Object.keys(site.up).length },
          { source: 'brawlup-page', label: t('brawl-up.com 추천 세팅 (고른 브롤러만)', 'brawl-up.com builds (picked brawlers only)'), url: 'https://brawl-up.com/tierlist', t: Math.max(0, ...Object.values(site.pages).map((p) => p.t)) || null, n: Object.keys(site.pages).length },
          { source: 'brawlstats-tier', label: t('brawlstats.org 경쟁전 티어', 'brawlstats.org ranked tiers'), url: 'https://brawlstats.org/tier', t: site.t['brawlstats-tier'] ?? null, n: Object.keys(site.bs).length },
          {
            source: 'brawlplanet-map',
            label: t('Brawl Planet 경쟁전 맵 통계 (드래프트한 맵만)', 'Brawl Planet ranked map stats (maps drafted on)'),
            url: 'https://www.brawlplanet.com/powerleague',
            t: site.t['brawlplanet-map'] ?? null,
            n: 0,
            maps: Object.values(site.planet).filter((v) => v.d).length,
          },
          {
            source: 'pro',
            label: t('Liquipedia 프로 대회 밴픽 (CC BY-SA 3.0)', 'Liquipedia pro tournament picks and bans (CC BY-SA 3.0)'),
            url: 'https://liquipedia.net/brawlstars/',
            t: isProStats(w.bundle.pro) ? w.bundle.pro.made : null,
            n: isProStats(w.bundle.pro) ? Object.keys(w.bundle.pro.pick).length : 0,
            games: isProStats(w.bundle.pro) ? w.bundle.pro.games : 0,
          },
        ],
      },
    };
    return s;
  },
  refreshMeta: async () => {
    await open();
    const newer = await update(true);
    const sites = await refreshSites(true);
    return { message: [newer ? t('경쟁전 기록을 새로 받았어요.', 'Got newer ranked matches.') : t('경쟁전 기록은 최신이에요.', 'Ranked matches are up to date.'), sites].filter(Boolean).join(' ') };
  },
  settings: async () => ({ windowDays: (await open()).bundle.windowDays, minLevel: 0, includeTrophy: false }),
  saveSettings: async () => ({ windowDays: (await open()).bundle.windowDays, minLevel: 0, includeTrophy: false }) as Settings,
  recordMatch: async (m) => {
    const all = load<UserMatch[]>('draftlab.matches', []);
    const [a1, a2, a3] = m.ally;
    const [b1, b2, b3] = m.enemy;
    save('draftlab.matches', [{ ts: Date.now(), mode: m.mode, map: m.map, a1, a2, a3, b1, b2, b3, winner: m.won ? 0 : 1 }, ...all].slice(0, 500));
    build((await open()).bundle);
    return {};
  },
  userMatches: async () => load<UserMatch[]>('draftlab.matches', []),
  templates: async () => load<Taught[]>('draftlab.templates', []),
  addTemplate: async (picture) => {
    const all = load<Taught[]>('draftlab.templates', []);
    const id = Math.max(0, ...all.map((x) => x.id)) + 1;
    save('draftlab.templates', [...all, { ...picture, id, created: Date.now() }]);
    return { id };
  },
  deleteTemplate: async (id) => {
    save('draftlab.templates', load<Taught[]>('draftlab.templates', []).filter((x) => x.id !== id));
    return {};
  },
  runCollector: no('수집기', 'The collector'),
  importData: no('가져오기', 'Import'),
  phoneStatus: no('폰 직접 읽기', 'Reading the phone'),
  phoneStart: no('폰 직접 읽기', 'Reading the phone'),
  phoneStop: no('폰 직접 읽기', 'Reading the phone'),
  phoneFrame: no('폰 직접 읽기', 'Reading the phone'),
};
