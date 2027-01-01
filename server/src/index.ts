import { addWords, isLang, setLang, t } from '../../shared/i18n.ts';
import es from '../../shared/lang/es.json' with { type: 'json' };
import ja from '../../shared/lang/ja.json' with { type: 'json' };
import pt from '../../shared/lang/pt.json' with { type: 'json' };
import zh from '../../shared/lang/zh.json' with { type: 'json' };
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { analyzeDraft } from '../../shared/engine/draft.ts';
import { freeBrawlers, provideFacts } from '../../shared/engine/facts.ts';
import { freeAt, newerFree } from '../../shared/meta/free.ts';
import { cleanTag, type Inventory, parsePlayer } from '../../shared/engine/inventory.ts';
import { matesFromBattles } from '../../shared/engine/party.ts';
import { answer, type DaptyWorld } from '../../shared/dapty/answer.ts';
import { brief, runTool } from '../../shared/dapty/tools.ts';
import { gamesFromBattles, MAX_GAMES } from '../../shared/dapty/record.ts';
import { loadout } from '../../shared/engine/loadout.ts';
import { upgradeAdvice } from '../../shared/engine/upgrade.ts';
import { metaMix, WEIGHTS } from '../../shared/engine/scoring.ts';
import { MODES } from '../../shared/meta/seed.ts';
import { SOMEONE_CHECKED, SOMEONE_LOADOUT_COUNT, SOMEONE_TIERS, someoneVideos } from '../../shared/meta/someone.ts';
import type { DraftState, Role, Status } from '../../shared/types.ts';
import { type ProStats, proStats } from '../../shared/meta/pro.ts';
import { bsApi, BsApiError } from './collector/bsApi.ts';
import { readPro } from './collector/proStore.ts';
import { collectorStatus, runCollector, startScheduler } from './collector/crawler.ts';
import { config, ROOT } from './config.ts';
import {
  addTemplate,
  adoptRole,
  db,
  deleteTemplate,
  getAbilities,
  getBuffies,
  getFree,
  getRoster,
  listTemplates,
  getSettings,
  insertMatch,
  matchCounts,
  rosterSynced,
  saveSettings,
  touchMap,
  tx,
  updateBrawler,
} from './db.ts';
import { brawlerDetail, getModel, mapList, refreshModel, resolveCtx, summary, tierList } from './engine/service.ts';
import { published, startPublished } from './meta/published.ts';
import { refreshSites, siteFacts, siteStatus, startSites, titleNames } from './meta/sites.ts';
import { TITLE_LANGS } from '../../shared/meta/titles.ts';
import { phoneFrame, phoneStatus, startPhone, stopPhone } from './phone/phone.ts';
import { keepVideo, openVideo, Unsupported } from './phone/video.ts';

// Tournament totals are read again at most every ten minutes, so a new collection shows without a restart.
let proCache: { at: number; v: ProStats | null } = { at: 0, v: null };
const proNow = () => {
  if (Date.now() - proCache.at > 600_000) {
    const games = readPro().games;
    proCache = { at: Date.now(), v: games.length ? proStats(games, new Date(Date.now() - 182 * 86400_000).toISOString().slice(0, 10)) : null };
  }
  return proCache.v;
};
provideFacts({
  site: (s) => siteFacts(s === 'brawlup-modes' ? 'brawlup-page' : s),
  abilities: getAbilities,
  buffies: (k) => getBuffies().has(k),
  pro: proNow,
  free: () => freeAt(newerFree(getFree(), published()?.free)),
  top: () => (getModel().topMatches ? getModel().top : null),
});
const proSource = (p: ProStats | null) => ({
  source: 'pro',
  label: t('Liquipedia 프로 대회 밴픽 (CC BY-SA 3.0)', 'Liquipedia pro tournament picks and bans (CC BY-SA 3.0)'),
  url: 'https://liquipedia.net/brawlstars/',
  t: p?.made ?? null,
  n: p ? Object.keys(p.pick).length : 0,
  games: p?.games ?? 0,
});

const app = express();
// Each answer is written in the language the page asks for.
addWords('es', es);
addWords('ja', ja);
addWords('pt', pt);
addWords('zh', zh);
app.use((req, _res, next) => {
  const l = req.get('x-lang');
  setLang(isLang(l) ? l : 'ko');
  next();
});
app.disable('x-powered-by');

// This server is for this PC's own pages only. Other sites open in the browser must not be able
// to read it (DNS rebinding -> Host check) or make it do things (cross-site requests -> Origin check).
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  const okOrigin = !origin || LOCAL.test(origin.replace(/^https?:\/\//, ''));
  if (!LOCAL.test(req.headers.host ?? '') || !okOrigin || site === 'cross-site') {
    res.status(403).json({ error: t('이 PC의 DraftLab 화면에서만 사용할 수 있습니다.', 'Only the DraftLab page on this PC may use this.') });
    return;
  }
  next();
});
const jsonSmall = express.json({ limit: '15mb' });
const jsonLarge = express.json({ limit: '200mb' });
app.use((req, res, next) => (req.path === '/api/import' ? jsonLarge : jsonSmall)(req, res, next));

const wrap =
  (fn: (req: Request, res: Response) => unknown) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res)).catch(next);

const DraftBody = z.object({
  state: z.object({
    mode: z.string().nullable(),
    map: z.string().nullable(),
    phase: z.enum(['ban', 'pick']),
    firstPick: z.enum(['ally', 'enemy']),
    bans: z.array(z.string()).max(6),
    ally: z.array(z.string()).max(3),
    enemy: z.array(z.string()).max(3),
  }),
  mains: z.array(z.string()).default([]),
  inventory: z.any().optional(),
  owner: z.string().max(40).nullish(),
});
/** The player's collection comes from the page; only its shape is trusted. */
const asInventory = (x: unknown): Inventory | null => {
  const i = x as Inventory | null;
  return i && typeof i === 'object' && i.brawlers && typeof i.brawlers === 'object' ? i : null;
};

// ---------- meta ----------
app.get('/api/brawlers', (_req, res) => {
  res.json(getRoster());
});

app.patch(
  '/api/brawlers/:key',
  wrap((req, res) => {
    const body = z
      .object({
        ko: z.string().min(1).max(30).optional(),
        role: z.enum(['tank', 'assassin', 'damage', 'marksman', 'thrower', 'support', 'controller', 'unknown']).optional(),
      })
      .parse(req.body);
    updateBrawler(String(req.params.key), body);
    refreshModel();
    res.json({ ok: true });
  }),
);

app.get('/api/modes', (_req, res) => {
  res.json(MODES);
});

app.get('/api/maps', (_req, res) => {
  res.json(mapList());
});

app.get('/api/tier', (req, res) => {
  const ctx = resolveCtx((req.query.mode as string) || null, (req.query.map as string) || null);
  const top = req.query.top === '1' && getModel().topMatches > 0;
  res.json({ ctx, rows: tierList(ctx, top), data: summary(ctx, top), top });
});

app.get('/api/brawler/:key', (req, res) => {
  const ctx = resolveCtx((req.query.mode as string) || null, (req.query.map as string) || null);
  res.json(brawlerDetail(String(req.params.key), ctx));
});

// ---------- draft ----------
app.post(
  '/api/draft/analyze',
  wrap((req, res) => {
    const { state, mains, inventory, owner } = DraftBody.parse(req.body);
    const ctx = resolveCtx(state.mode, state.map);
    const { model } = getModel();
    res.json(analyzeDraft(model, getRoster(), state as DraftState, ctx, mains, summary(ctx), asInventory(inventory), owner ?? undefined));
  }),
);

// ---------- portraits (cached on disk so local recognition also works offline) ----------
const portraitDir = path.join(path.dirname(config.dbPath), 'portraits');
fs.mkdirSync(portraitDir, { recursive: true });
app.get(
  '/api/portrait/:id',
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 16000000 || id > 16999999) {
      res.status(400).json({ error: 'bad id' });
      return;
    }
    const file = path.join(portraitDir, `${id}.png`);
    if (!fs.existsSync(file)) {
      const r = await fetch(`https://cdn.brawlify.com/brawlers/borderless/${id}.png`, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) {
        res.status(404).json({ error: 'portrait not found' });
        return;
      }
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    }
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.sendFile(file);
  }),
);

// ---------- emoji: the art the game uses for ban icons (cached on disk) ----------
const emojiDir = path.join(path.dirname(config.dbPath), 'emoji');
fs.mkdirSync(emojiDir, { recursive: true });
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
app.get(
  '/api/emoji/:id',
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 16000000 || id > 16999999) {
      res.status(400).json({ error: 'bad id' });
      return;
    }
    const file = path.join(emojiDir, `${id}.png`);
    if (!fs.existsSync(file)) {
      const r = await fetch(`https://cdn.brawlify.com/brawlers/emoji/${id}.png`, { signal: AbortSignal.timeout(10_000) });
      const body = r.ok ? Buffer.from(await r.arrayBuffer()) : null;
      // Only keep real PNGs: a block page must never be cached as an image.
      if (!body || !body.subarray(0, 4).equals(PNG_MAGIC)) {
        res.status(404).json({ error: `emoji not available (${r.status})` });
        return;
      }
      fs.writeFileSync(file, body);
    }
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.sendFile(file);
  }),
);

// ---------- names in the title of the draft screen ----------
app.get(
  '/api/title-names',
  wrap(async (req, res) => {
    const langs = String(req.query.langs ?? '').split(',').filter((l) => TITLE_LANGS.includes(l));
    res.json(await titleNames(langs, rankedMaps()));
  }),
);

// ---------- taught recognition images ----------
app.get('/api/templates', (_req, res) => {
  res.json(listTemplates());
});
app.post(
  '/api/templates',
  wrap((req, res) => {
    const body = z
      .object({
        brawler: z.string().min(1).max(60),
        image: z.string().regex(/^data:image\/png;base64,/).max(300_000),
        note: z.string().max(60).default(''),
        kind: z.enum(['pick', 'ban', 'map']).default('pick'),
      })
      .parse(req.body);
    res.json({ id: addTemplate(body.brawler, body.image, body.note, body.kind) });
  }),
);
app.delete('/api/templates/:id', (req, res) => {
  deleteTemplate(Number(req.params.id));
  res.json({ ok: true });
});

// ---------- loadout for the preparation screen ----------
app.post(
  '/api/loadout',
  wrap((req, res) => {
    const b = z
      .object({ brawlers: z.array(z.string()).min(1).max(3), map: z.string().nullable(), mode: z.string().nullable(), ally: z.array(z.string()).max(3), enemy: z.array(z.string()).max(3), mine: z.string().nullish(), inventory: z.any().optional(), owned: z.record(z.string(), z.any()).optional() })
      .parse(req.body);
    const ctx = resolveCtx(b.mode, b.map);
    res.json(b.brawlers.map((k) => loadout(getRoster(), k, ctx.map, ctx.mode, b.ally.filter((a) => a !== k), b.enemy, asInventory(b.owned?.[k]) ?? (k === b.mine ? asInventory(b.inventory) : null))));
  }),
);

// ---------- which brawler to raise to power 11 next ----------
/** Current ranked maps: the ones with enough recent games. */
const rankedMaps = () => [...getModel().model.stats.mapMatches].filter(([, n]) => n >= 300).map(([m]) => m);
app.post(
  '/api/upgrades',
  wrap((req, res) => {
    const b = z.object({ inventory: z.any(), mains: z.array(z.string().max(40)).max(200).default([]) }).parse(req.body);
    const inv = asInventory(b.inventory);
    const { model } = getModel();
    res.json(inv ? upgradeAdvice(model, getRoster(), inv, rankedMaps(), b.mains) : []);
  }),
);

// ---------- Dapty: questions about growing the account ----------
const DaptyPlayer = z.object({
  inventory: z.any(),
  mains: z.array(z.string().max(40)).max(200).default([]),
  record: z
    .array(z.object({ t: z.number(), type: z.string(), mode: z.string(), map: z.string(), brawler: z.string(), win: z.union([z.literal(1), z.literal(0), z.literal(-1)]), change: z.number() }))
    .max(MAX_GAMES)
    .default([]),
});
const daptyWorld = (): DaptyWorld => {
  const { model, top, topMatches } = getModel();
  return { model, top: topMatches ? top : null, roster: getRoster(), maps: rankedMaps(), windowDays: getSettings().windowDays };
};
app.post(
  '/api/dapty',
  wrap((req, res) => {
    const b = DaptyPlayer.extend({
      q: z.string().max(300),
      topic: z.object({ brawler: z.string().max(40).optional(), map: z.string().max(80).optional(), mode: z.string().max(40).optional() }).nullish(),
    }).parse(req.body);
    res.json(answer(daptyWorld(), { ...b, inventory: asInventory(b.inventory) }));
  }),
);
// The page talks to the AI service itself, with the player's own key; here are only the brief and what the tools look up.
app.post(
  '/api/dapty/brief',
  wrap((req, res) => {
    const b = DaptyPlayer.parse(req.body);
    res.json({ text: brief(daptyWorld(), { mains: b.mains, inventory: asInventory(b.inventory) }) });
  }),
);
app.post(
  '/api/dapty/tool',
  wrap((req, res) => {
    const b = DaptyPlayer.extend({ tool: z.string().max(40), input: z.any() }).parse(req.body);
    res.json(runTool(daptyWorld(), { tool: b.tool, input: b.input, mains: b.mains, record: b.record, inventory: asInventory(b.inventory) }));
  }),
);

// ---------- the player's own collection ----------
app.get('/api/free', (_req, res) => {
  res.json(freeBrawlers());
});
app.get('/api/parts', (_req, res) => {
  res.json(Object.fromEntries(getRoster().map((b) => [b.key, { ...getAbilities(b.key), buffies: getBuffies().has(b.key) }])));
});
app.get(
  '/api/player/:tag/mates',
  wrap(async (req, res) => {
    const tag = cleanTag(String(req.params.tag));
    if (!tag) {
      res.status(400).json({ error: t('플레이어 태그를 확인해 주세요.', 'Please check the player tag.') });
      return;
    }
    if (!config.bsToken) {
      res.status(400).json({ error: t('.env에 공식 API 키가 있어야 해요.', 'The official API key has to be in .env.') });
      return;
    }
    try {
      const log = await bsApi.battlelog(tag);
      res.json({ ...matesFromBattles(log, tag), games: gamesFromBattles(log, tag) });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  }),
);
app.get(
  '/api/player/:tag',
  wrap(async (req, res) => {
    const tag = cleanTag(String(req.params.tag));
    if (!tag) {
      res.status(400).json({ error: t('플레이어 태그를 확인해 주세요.', 'Please check the player tag.') });
      return;
    }
    if (!config.bsToken) {
      res.status(400).json({ error: t('.env에 공식 API 키가 있어야 해요.', 'The official API key has to be in .env.') });
      return;
    }
    try {
      res.json(parsePlayer(await bsApi.player(tag)));
    } catch (e) {
      res.status(502).json({ error: e instanceof BsApiError && e.status === 404 ? t('그 태그의 플레이어가 없어요.', 'There is no player with that tag.') : (e as Error).message });
    }
  }),
);

// ---------- meta sources ----------
app.get('/api/meta/sources', (_req, res) => {
  res.json({
    weights: WEIGHTS,
    mix: metaMix(),
    someone: { channel: 'https://www.youtube.com/@Someone_BS', checked: SOMEONE_CHECKED, videos: someoneVideos(), tiers: Object.values(SOMEONE_TIERS).flat().length, loadouts: SOMEONE_LOADOUT_COUNT },
    sites: (() => {
      const s = siteStatus();
      const p = proNow();
      return { ...s, sources: [...s.sources, proSource(p)] };
    })(),
  });
});
app.post(
  '/api/meta/refresh',
  wrap(async (_req, res) => {
    res.json({ message: await refreshSites(false, afterSites) });
  }),
);

// ---------- phone screen without screen sharing ----------
app.get('/api/phone/status', (req, res) => {
  if (req.query.watching) keepVideo();
  res.json(phoneStatus());
});
app.post('/api/phone/start', (_req, res) => {
  startPhone();
  res.json(phoneStatus());
});
app.post('/api/phone/stop', (_req, res) => {
  stopPhone();
  res.json(phoneStatus());
});
app.get('/api/phone/stream', async (req, res) => {
  if (req.headers['x-draftlab'] !== '1') {
    res.status(403).end();
    return;
  }
  let gone = false;
  res.on('close', () => (gone = true));
  try {
    const v = await openVideo();
    if (gone) return v.close();
    res.on('close', v.close);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.write(v.first);
    v.socket.pipe(res);
  } catch (e) {
    if (!res.headersSent) res.status(e instanceof Unsupported ? 501 : 503).json({ error: (e as Error).message.slice(0, 200) });
  }
});
app.get('/api/phone/frame', (req, res) => {
  // A custom header cannot be sent by another site without a CORS preflight, which is never granted.
  if (req.headers['x-draftlab'] !== '1') {
    res.status(403).end();
    return;
  }
  const f = phoneFrame(Number(req.query.after) || 0);
  res.setHeader('Cache-Control', 'no-store');
  if (!f) {
    res.status(204).end();
    return;
  }
  res.setHeader('Content-Type', f.type);
  res.setHeader('X-Frame-Seq', String(f.seq));
  res.end(f.buf);
});

// ---------- personal match log ----------
app.post(
  '/api/matches/user',
  wrap((req, res) => {
    const body = z
      .object({
        mode: z.string(),
        map: z.string().min(1),
        ally: z.array(z.string()).length(3),
        enemy: z.array(z.string()).length(3),
        won: z.boolean(),
      })
      .parse(req.body);
    const ts = Date.now();
    insertMatch({
      id: `user-${ts}-${Math.random().toString(36).slice(2, 8)}`,
      ts,
      source: 'user',
      mode: body.mode,
      map: body.map,
      a: body.ally as [string, string, string],
      b: body.enemy as [string, string, string],
      winner: body.won ? 0 : 1,
      avgLevel: null,
    });
    touchMap(body.map, body.mode, ts);
    refreshModel();
    res.json({ ok: true });
  }),
);

app.get('/api/matches/user', (_req, res) => {
  const rows = db
    .prepare("SELECT ts, mode, map, a1, a2, a3, b1, b2, b3, winner FROM matches WHERE source = 'user' ORDER BY ts DESC LIMIT 200")
    .all();
  res.json(rows);
});

// ---------- collector / settings / status ----------
app.post(
  '/api/collector/run',
  wrap(async (_req, res) => {
    const r = await runCollector();
    res.json(r);
  }),
);

app.get('/api/status', (_req, res) => {
  const s = getSettings();
  const counts = matchCounts();
  const { windowMatches, calibration } = getModel();
  const status: Status = {
    version: '0.1.0',
    collector: collectorStatus(),
    data: {
      totalMatches: Math.max(counts.total, windowMatches),
      windowMatches,
      windowDays: s.windowDays,
      minLevel: s.minLevel,
      bySource: counts.bySource,
      newestMatch: Math.max(counts.newest ?? 0, published()?.newest ?? 0) || null,
      roster: getRoster().length,
      rosterSynced: rosterSynced(),
    },
    model: calibration,
  };
  res.json(status);
});

app.get('/api/settings', (_req, res) => {
  res.json(getSettings());
});
app.put(
  '/api/settings',
  wrap((req, res) => {
    const patch = z
      .object({
        windowDays: z.number().int().min(1).max(180).optional(),
        minLevel: z.number().min(0).max(100).optional(),
        includeTrophy: z.boolean().optional(),
      })
      .parse(req.body);
    saveSettings(patch);
    refreshModel();
    res.json(getSettings());
  }),
);

// ---------- export / import of match data ----------
app.get('/api/export', (_req, res) => {
  const rows = db.prepare('SELECT * FROM matches ORDER BY ts').all();
  res.setHeader('Content-Disposition', `attachment; filename="draftlab-matches-${Date.now()}.json"`);
  res.json({ format: 'draftlab-matches-v1', matches: rows });
});
app.post(
  '/api/import',
  wrap((req, res) => {
    const body = z.object({ format: z.literal('draftlab-matches-v1'), matches: z.array(z.record(z.string(), z.any())) }).parse(req.body);
    let added = 0;
    tx(() => body.matches.forEach((r) => {
      if (
        insertMatch({
          id: String(r.id),
          ts: Number(r.ts),
          source: String(r.source),
          mode: String(r.mode),
          map: String(r.map),
          a: [r.a1, r.a2, r.a3].map(String) as [string, string, string],
          b: [r.b1, r.b2, r.b3].map(String) as [string, string, string],
          winner: Number(r.winner) === 1 ? 1 : 0,
          avgLevel: r.avg_level == null ? null : Number(r.avg_level),
        })
      ) {
        added++;
        touchMap(String(r.map), String(r.mode), Number(r.ts));
      }
    }));
    refreshModel();
    res.json({ added });
  }),
);

// ---------- production: serve the built client ----------
const dist = path.join(ROOT, 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// ---------- errors ----------
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: t('요청 형식 오류', 'The request is malformed'), issues: err.issues });
    return;
  }
  const msg = err instanceof Error ? err.message : String(err);
  console.error(err);
  res.status(500).json({ error: msg });
});

/** Adopts the official classes from the site for brawlers whose role nobody edited, then rebuilds the model. */
function afterSites() {
  const ROLE: Record<string, Role> = { 'DAMAGE DEALER': 'damage', TANK: 'tank', ASSASSIN: 'assassin', SUPPORT: 'support', CONTROLLER: 'controller', MARKSMAN: 'marksman', ARTILLERY: 'thrower' };
  for (const [key, p] of siteFacts('brawlup-page')) if (p.role && ROLE[p.role]) adoptRole(key, ROLE[p.role]);
  refreshModel();
}

refreshModel();
app.listen(config.port, config.host, () => {
  console.log(`DraftLab server → http://localhost:${config.port}`);
  console.log(`  collector: ${config.bsToken ? `on (every ${config.crawlIntervalMin} min)` : 'off (BRAWLSTARS_API_TOKEN 없음)'}`);
});
startScheduler();
startSites(afterSites);
startPublished(refreshModel);
