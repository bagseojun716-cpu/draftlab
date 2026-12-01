/**
 * The app without a server: the same questions the PC server answers, answered in the page from the
 * published statistics bundle. Used by the web page and the Android app.
 */
import { type Bundle, isBundle, unpackAbilities, unpackRoster, unpackStats } from '../../../shared/engine/bundle.ts';
import { analyzeDraft } from '../../../shared/engine/draft.ts';
import { hasBuffies, provideFacts, type SiteSource } from '../../../shared/engine/facts.ts';
import { loadout } from '../../../shared/engine/loadout.ts';
import { type Ctx, MetaModel } from '../../../shared/engine/model.ts';
import { META_MIX, WEIGHTS } from '../../../shared/engine/scoring.ts';
import { brawlerDetail, summarise, tierList } from '../../../shared/engine/service.ts';
import { addMatches } from '../../../shared/engine/stats.ts';
import { BUFFIE_BRAWLERS } from '../../../shared/meta/buffies.ts';
import { MODES } from '../../../shared/meta/seed.ts';
import { parseBrawlStatsTiers, parseBrawlUpPage, parseBrawlUpTiers, squash } from '../../../shared/meta/siteParse.ts';
import { SOMEONE_CHECKED, SOMEONE_LOADOUT_COUNT, SOMEONE_TIERS, SOMEONE_VIDEOS } from '../../../shared/meta/someone.ts';
import type { Brawler, MetaSources, Role, Settings, Status } from '../../../shared/types.ts';
import type { Api, UserMatch } from './api.ts';
import { parsePlayer } from '../../../shared/engine/inventory.ts';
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
  return (world = { bundle, roster, model: new MetaModel(stats, roster, bundle.calibration.alpha) });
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
    if (!found) throw new Error('자료를 받지 못했어요. 인터넷 연결을 확인해 주세요.');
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
}
const site: SiteStore = { t: {}, up: {}, bs: {}, slugs: {}, pages: {}, ...load<Partial<SiteStore>>('draftlab.sites', {}) };
const siteState = { running: false, errors: [] as string[] };
const siteName = (k: string) => squash(k === 'RUFFS' ? 'COL RUFFS' : k);

provideFacts({
  site: (s) => {
    if (s === 'brawlup-tier') return new Map(Object.entries(site.up));
    if (s === 'brawlstats-tier') return new Map(Object.entries(site.bs));
    // Pages are only fetched for brawlers that were picked, so their mode results cannot be compared across everyone.
    if (s === 'brawlup-page') return new Map(Object.entries(site.pages).map(([k, v]) => [k, v.d]));
    return new Map();
  },
  abilities: (k) => unpackAbilities(world!.bundle, k),
  buffies: (k) => (world!.bundle.buffies?.length ? world!.bundle.buffies : BUFFIE_BRAWLERS).includes(k),
});

async function refreshSites(force = false): Promise<string> {
  if (!native() || siteState.running || !world) return native() ? '' : '메타 사이트 자료는 앱에서만 받을 수 있어요.';
  const due = (s: SiteSource) => force || Date.now() - (site.t[s] ?? 0) > DAY;
  siteState.running = true;
  siteState.errors = [];
  const done: string[] = [];
  const one = async (s: SiteSource, label: string, f: () => Promise<number>) => {
    if (!due(s)) return;
    try {
      const n = await f();
      site.t[s] = Date.now();
      done.push(`${label} ${n}명`);
    } catch (e) {
      siteState.errors.push((e as Error).message);
    }
  };
  const bySquash = new Map(world.roster.map((b) => [siteName(b.key), b.key]));
  await one('brawlup-tier', 'brawl-up', async () => {
    const p = parseBrawlUpTiers(await sitePage('https://brawl-up.com/tierlist'));
    const rows = Object.entries(p.index).flatMap(([k, v]) => (bySquash.has(k) ? [[bySquash.get(k)!, v] as const] : []));
    if (rows.length < 60) throw new Error('brawl-up.com 티어표 형식이 바뀐 것 같아요.');
    site.up = Object.fromEntries(rows);
    site.slugs = p.slugs;
    return rows.length;
  });
  await one('brawlstats-tier', 'brawlstats', async () => {
    const t = parseBrawlStatsTiers(await sitePage('https://brawlstats.org/tier'), new Map(world!.roster.map((b) => [squash(b.ko), b.key])));
    if (Object.keys(t).length < 40) throw new Error('brawlstats.org 티어표 형식이 바뀐 것 같아요.');
    site.bs = t;
    return Object.keys(t).length;
  });
  siteState.running = false;
  save('draftlab.sites', site);
  return done.join(', ') || siteState.errors[0] || '이미 최신이에요.';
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
const ctxOf = (w: World, mode: string | null, map: string | null): Ctx => ({
  map: map || null,
  mode: mode ?? w.bundle.maps.find(([n]) => n.toLowerCase() === map?.toLowerCase())?.[1] ?? w.model.stats.mapMode.get(map ?? '') ?? null,
});
const sum = (w: World, ctx: Ctx) => summarise(w.model, ctx, w.model.stats.matches, w.bundle.windowDays, w.bundle.calibration.calibrated);
const no = (what: string) => () => Promise.reject(new Error(`${what}은(는) PC 버전에서만 쓸 수 있어요.`));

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
    return w.bundle.maps
      .map(([name, mode]) => ({ name, mode, games: w.model.stats.mapMatches.get(name) ?? 0 }))
      .sort((a, b) => a.mode.localeCompare(b.mode) || b.games - a.games || a.name.localeCompare(b.name));
  },
  tier: async (mode, map) => {
    const w = await open();
    const ctx = ctxOf(w, mode, map);
    return { rows: tierList(w.model, w.roster, ctx), data: sum(w, ctx), ctx };
  },
  brawler: async (key, mode, map) => {
    const w = await open();
    return brawlerDetail(w.model, w.roster, key, ctxOf(w, mode, map));
  },
  analyze: async (state, mains, inventory) => {
    const w = await open();
    void update();
    const ctx = ctxOf(w, state.mode, state.map);
    return analyzeDraft(w.model, w.roster, state, ctx, mains, sum(w, ctx), inventory);
  },
  loadout: async (b) => {
    const w = await open();
    // The preparation screen lasts 15 seconds: never wait long for a website.
    await Promise.race([Promise.all(b.brawlers.map(sitePageOf)), new Promise((r) => setTimeout(r, 1200))]);
    const ctx = ctxOf(w, b.mode, b.map);
    return b.brawlers.map((k) => loadout(w.roster, k, ctx.map, ctx.mode, b.ally.filter((a) => a !== k), b.enemy, k === b.mine ? b.inventory : null));
  },
  parts: async () => {
    const w = await open();
    return Object.fromEntries(w.roster.map((b) => [b.key, { ...unpackAbilities(w.bundle, b.key), buffies: hasBuffies(b.key) }]));
  },
  player: async (tag) => parsePlayer(await playerJson(tag)),
  status: async () => {
    const w = await open();
    const mine = load<UserMatch[]>('draftlab.matches', []).length;
    const s: Status = {
      version: __APP_VERSION__,
      collector: { enabled: false, running: false, lastRun: null, nextRunAt: null, playersKnown: 0, intervalMin: 0 },
      vision: { enabled: false, model: '' },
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
      someone: { channel: 'https://www.youtube.com/@Someone_BS', checked: SOMEONE_CHECKED, videos: SOMEONE_VIDEOS, tiers: Object.values(SOMEONE_TIERS).flat().length, loadouts: SOMEONE_LOADOUT_COUNT },
      sites: {
        running: siteState.running,
        message: native() ? '' : '메타 사이트 자료는 앱에서만 받을 수 있어요. 웹에서는 그 몫을 섬원과 경쟁전 기록이 나눠 가져요.',
        errors: siteState.errors,
        sources: [
          { source: 'own', label: '경쟁전 기록 집계', url: 'https://developer.brawlstars.com', t: w.bundle.made, n: w.roster.length },
          { source: 'brawlup-tier', label: 'brawl-up.com 메타 지수', url: 'https://brawl-up.com/tierlist', t: site.t['brawlup-tier'] ?? null, n: Object.keys(site.up).length },
          { source: 'brawlup-page', label: 'brawl-up.com 추천 세팅 (고른 브롤러만)', url: 'https://brawl-up.com/tierlist', t: Math.max(0, ...Object.values(site.pages).map((p) => p.t)) || null, n: Object.keys(site.pages).length },
          { source: 'brawlstats-tier', label: 'brawlstats.org 경쟁전 티어', url: 'https://brawlstats.org/tier', t: site.t['brawlstats-tier'] ?? null, n: Object.keys(site.bs).length },
        ],
      },
    };
    return s;
  },
  refreshMeta: async () => {
    await open();
    const newer = await update(true);
    const sites = await refreshSites(true);
    return { message: [newer ? '경쟁전 기록을 새로 받았어요.' : '경쟁전 기록은 최신이에요.', sites].filter(Boolean).join(' ') };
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
  addTemplate: async (t) => {
    const all = load<Taught[]>('draftlab.templates', []);
    const id = Math.max(0, ...all.map((x) => x.id)) + 1;
    save('draftlab.templates', [...all, { ...t, id, created: Date.now() }]);
    return { id };
  },
  deleteTemplate: async (id) => {
    save('draftlab.templates', load<Taught[]>('draftlab.templates', []).filter((t) => t.id !== id));
    return {};
  },
  vision: no('Claude 인식'),
  runCollector: no('수집기'),
  importData: no('가져오기'),
  phoneStatus: no('폰 직접 읽기'),
  phoneStart: no('폰 직접 읽기'),
  phoneStop: no('폰 직접 읽기'),
  phoneFrame: no('폰 직접 읽기'),
};
