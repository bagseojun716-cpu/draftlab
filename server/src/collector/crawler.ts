import { t } from '../../../shared/i18n.ts';
import { createHash } from 'node:crypto';
import { config } from '../config.ts';
import { FREE_COUNT, type Sighting, updateFree } from '../../../shared/meta/free.ts';
import { MODES } from '../../../shared/meta/seed.ts';
import {
  addBuffie,
  db,
  ensureBrawler,
  getFree,
  getSettings,
  insertMatch,
  invalidateRoster,
  type MatchRow,
  saveAbilities,
  saveFree,
  titleCase,
  touchMap,
  tx,
} from '../db.ts';
import { refreshModel } from '../engine/service.ts';
import { foldedUntil } from '../totals.ts';
import { parsePlayer } from '../../../shared/engine/inventory.ts';
import { type ApiBattleItem, apiStats, bsApi, BsApiError } from './bsApi.ts';

const MAX_PLAYERS = 120_000;
/** This part of every batch goes to the highest ranked players, so Masters and up keep growing as well. */
const TOP_SHARE = 0.3;
const ROSTER_SYNC_MS = 12 * 3600_000;
const LEADERBOARD_SYNC_MS = 6 * 3600_000;
const FREE_SYNC_MS = 3 * 3600_000;
/** While the list of a new season still has gaps. */
const FREE_FILL_MS = 8 * 60_000;
/** At most this many players are looked up for the lent brawlers; about half a minute at the usual pace. */
const FREE_LOOKUPS = 400;

interface RunInfo {
  started: number;
  finished: number | null;
  players: number;
  newMatches: number;
  errors: number;
  message: string;
}

const state = {
  running: false,
  nextRunAt: null as number | null,
  lastRosterSync: 0,
  lastLeaderboardSync: 0,
  lastFreeSync: 0,
  /** When the run before this process stored its last match; read once. */
  before: null as number | null,
  timer: null as NodeJS.Timeout | null,
};

export function parseBattleTime(s: string): number {
  // 20241128T123456.000Z
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(s);
  if (!m) return Date.parse(s) || Date.now();
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

/** Converts one battle-log entry into a stored match, or null if it is not a usable ranked 3v3. */
export function toMatch(item: ApiBattleItem, ownerTag: string, includeTrophy: boolean): MatchRow | null {
  const type = item.battle.type ?? '';
  const source = config.rankedTypes.includes(type) ? 'ranked' : includeTrophy && type === 'ranked' ? 'trophy' : null;
  if (!source) return null;
  const mode = item.event.mode ?? item.battle.mode ?? '';
  const map = item.event.map;
  if (!map || !(mode in MODES)) return null;
  const teams = item.battle.teams;
  if (!teams || teams.length !== 2 || teams.some((t) => t.length !== 3)) return null;
  const result = item.battle.result;
  if (result !== 'victory' && result !== 'defeat') return null;
  const ownerTeam = teams.findIndex((t) => t.some((p) => p.tag === ownerTag));
  if (ownerTeam < 0) return null;
  const winner = (result === 'victory' ? ownerTeam : 1 - ownerTeam) as 0 | 1;

  const keys = teams.map((t) => t.map((p) => p.brawler.name.toUpperCase())) as [string, string, string][];
  for (const t of teams) for (const p of t) ensureBrawler(p.brawler.name.toUpperCase(), p.brawler.id);
  const levels = teams.flat().map((p) => p.brawler.trophies ?? 0);
  const tags = teams
    .flat()
    .map((p) => p.tag)
    .sort()
    .join(',');
  return {
    id: createHash('sha1').update(`${item.battleTime}|${tags}`).digest('hex'),
    ts: parseBattleTime(item.battleTime),
    source,
    mode,
    map,
    a: keys[0],
    b: keys[1],
    winner,
    avgLevel: source === 'ranked' ? levels.reduce((a, b) => a + b, 0) / levels.length : null,
  };
}

async function syncRoster() {
  const { items } = await bsApi.brawlers();
  if (!items?.length) return;
  const upsert = db.prepare(
    `INSERT INTO brawlers (key, id, name, ko, role, active, from_api) VALUES (?, ?, ?, ?, 'unknown', 1, 1)
     ON CONFLICT(key) DO UPDATE SET id = excluded.id, active = 1, from_api = 1`,
  );
  const keys = new Set<string>();
  const names = (xs?: { name: string }[]) => (xs ?? []).map((x) => x.name);
  tx(() => {
    for (const b of items) {
      const key = b.name.toUpperCase();
      keys.add(key);
      upsert.run(key, b.id, titleCase(key), titleCase(key));
      saveAbilities(key, { sp: names(b.starPowers), gadget: names(b.gadgets), gear: names(b.gears), hyper: names(b.hyperCharges) });
    }
  });
  if (items.length > 50) {
    // The API roster is authoritative: hide seed entries it does not know.
    const all = db.prepare('SELECT key FROM brawlers').all() as { key: string }[];
    const hide = db.prepare('UPDATE brawlers SET active = 0 WHERE key = ?');
    for (const r of all) if (!keys.has(r.key)) hide.run(r.key);
  }
  invalidateRoster();
  state.lastRosterSync = Date.now();
}

/** The top players of every listed country start the queue; only their tags are kept, and only until the run ends. */
async function syncLeaderboards() {
  const ins = db.prepare('INSERT OR IGNORE INTO players (tag, added_at) VALUES (?, ?)');
  const boards = await Promise.all(config.crawlCountries.map((c) => bsApi.topPlayers(c).catch(() => ({ items: [] }))));
  tx(() => {
    for (const { items } of boards) for (const p of items ?? []) ins.run(p.tag, Date.now());
  });
  state.lastLeaderboardSync = Date.now();
}

/** A few leaderboard players own every buffie, which shows which brawlers have them. Nothing about the players is kept. */
async function syncBuffies() {
  const { items } = await bsApi.topPlayers('global', 8);
  for (const { tag } of items ?? []) {
    try {
      for (const [key, b] of Object.entries(parsePlayer(await bsApi.player(tag)).brawlers)) if (b.buffies.gadget || b.buffies.sp || b.buffies.hyper) addBuffie(key);
    } catch {
      /* one player fewer */
    }
  }
}

/** Who used which brawler in the ranked games just read: brawler key -> player tag -> when. Gone when the run ends. */
type Users = Map<string, { id: number; by: Map<string, number> }>;
/** Finds the brawlers ranked lends this season: the ones used there by players who do not have them at power 11. */
async function syncFree(users: Users) {
  const prev = getFree();
  // One look at the known ones shows that they still are; the others get more looks while the list is incomplete.
  const each = (key: string) => (prev.keys.includes(key) ? 4 : prev.keys.length < FREE_COUNT ? 6 : 3);
  const shuffled = <T>(xs: T[]) => xs.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const looks = shuffled([...users].flatMap(([key, u]) => shuffled([...u.by]).slice(0, each(key)).map(([tag, ts]) => ({ key, id: u.id, tag, ts })))).slice(0, FREE_LOOKUPS);
  const sightings: Sighting[] = [];
  let next = 0;
  const worker = async () => {
    while (next < looks.length) {
      const { key, id, tag, ts } = looks[next++];
      try {
        const p = (await bsApi.player(tag)) as { brawlers?: { id: number; power: number }[] };
        // Power only ever goes up, so what is below 11 now was below 11 in that game.
        if (p.brawlers?.length && (p.brawlers.find((b) => b.id === id)?.power ?? 0) < 11) sightings.push({ key, ts, who: tag });
      } catch {
        /* one player fewer */
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(16, config.crawlConcurrency)) }, worker));
  const now = updateFree(prev, sightings);
  saveFree(now);
  if (now.keys.join() !== prev.keys.join()) console.log(`[collector] 이번 시즌 무료 브롤러: ${now.keys.join(', ')}`);
}

/**
 * Reads one batch of battle logs. `model: false` leaves the statistics alone: over millions of matches they take longer
 * than the reading itself, so a run of many batches does without them.
 */
export async function runCollector({ model = true } = {}): Promise<RunInfo> {
  if (!config.bsToken) throw new Error(t('BRAWLSTARS_API_TOKEN이 설정되지 않았습니다.', 'BRAWLSTARS_API_TOKEN is not set.'));
  if (state.running) throw new Error(t('이미 수집 중입니다.', 'Already collecting.'));
  state.running = true;
  const run: RunInfo = { started: Date.now(), finished: null, players: 0, newMatches: 0, errors: 0, message: '' };
  const logId = Number(db.prepare('INSERT INTO crawl_log (started) VALUES (?)').run(run.started).lastInsertRowid);
  try {
    if (Date.now() - state.lastRosterSync > ROSTER_SYNC_MS) {
      await syncRoster();
      await syncBuffies();
    }
    const known = (db.prepare('SELECT COUNT(*) AS n FROM players').get() as { n: number }).n;
    if (known < 50 || Date.now() - state.lastLeaderboardSync > LEADERBOARD_SYNC_MS) await syncLeaderboards();

    const { includeTrophy } = getSettings();
    state.before ??= (db.prepare('SELECT MAX(inserted_at) AS t FROM matches').get() as { t: number | null }).t ?? Infinity;
    const floor = foldedUntil();
    // Some of the never-read players met in the highest ranked games. They are few and play each other, so reading only
    // them brings the same games run after run.
    const strongest = db
      .prepare('SELECT tag FROM players WHERE last_crawled = 0 ORDER BY level DESC, random() LIMIT ?')
      .all(Math.round(config.crawlPlayersPerRun * TOP_SHARE)) as { tag: string }[];
    // For the rest, never-read players met in a game that is older than the last run and was still missing: nobody around
    // them has been read, so most of their games are new. In random order, or the walk stays inside one circle of friends.
    const others = db
      .prepare(`SELECT tag FROM players WHERE tag NOT IN (SELECT value FROM json_each(?)) ORDER BY (last_crawled > 0), fresh DESC, last_crawled, random() LIMIT ?`)
      .all(JSON.stringify(strongest.map((p) => p.tag)), config.crawlPlayersPerRun - strongest.length) as { tag: string }[];
    const batch = [...strongest, ...others];
    const addPlayer = db.prepare('INSERT OR IGNORE INTO players (tag, added_at) VALUES (?, ?)');
    const meetPlayer = db.prepare('UPDATE players SET level = max(level, ?), fresh = max(fresh, ?) WHERE tag = ?');
    const markDone = db.prepare('UPDATE players SET last_crawled = ?, fails = 0 WHERE tag = ?');
    const markFail = db.prepare('UPDATE players SET last_crawled = ?, fails = fails + 1 WHERE tag = ?');
    const dropDead = db.prepare('DELETE FROM players WHERE fails >= 3');
    let playerCount = known;
    const users: Users = new Map();
    const freeDue = Date.now() - state.lastFreeSync > (getFree().keys.length < FREE_COUNT ? FREE_FILL_MS : FREE_SYNC_MS);

    const before = apiStats();
    const began = Date.now();
    let fatal: Error | null = null;
    let next = 0;
    const readOne = async (tag: string) => {
      try {
        const { items } = await bsApi.battlelog(tag);
        run.players++;
        tx(() => {
          for (const item of items ?? []) {
            const m = toMatch(item, tag, includeTrophy);
            if (!m) continue;
            touchMap(m.map, m.mode, m.ts);
            const isNew = m.ts >= floor && insertMatch(m);
            if (isNew) run.newMatches++;
            const fresh = isNew && m.ts < state.before! ? 1 : 0;
            // Snowball: players met in ranked games join the queue (their tag only), stronger games first.
            if (m.source === 'ranked') {
              for (const p of item.battle.teams!.flat()) {
                if (freeDue && m.ts > began - 2 * 86400_000) {
                  const key = p.brawler.name.toUpperCase();
                  if (!users.has(key)) users.set(key, { id: p.brawler.id, by: new Map() });
                  const by = users.get(key)!.by;
                  by.set(p.tag, Math.max(by.get(p.tag) ?? 0, m.ts));
                }
                if (playerCount < MAX_PLAYERS && addPlayer.run(p.tag, Date.now()).changes) playerCount++;
                meetPlayer.run(m.avgLevel ?? 0, fresh, p.tag);
              }
            }
          }
          markDone.run(Date.now(), tag);
        });
      } catch (e) {
        run.errors++;
        if (e instanceof BsApiError && (e.status === 403 || e.status === 401)) {
          fatal = new Error(t(`API 인증 실패 (${e.reason || e.status}): 토큰 또는 허용 IP를 확인하세요.`, `API sign-in failed (${e.reason || e.status}): check the token or the allowed IP.`));
        }
        markFail.run(Date.now(), tag);
      }
    };
    // A few requests wait for their answers at once; the API client keeps them all to one pace.
    const worker = async () => {
      while (!fatal && next < batch.length) await readOne(batch[next++].tag);
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(16, config.crawlConcurrency)) }, worker));
    if (fatal) throw fatal;
    if (freeDue && users.size) {
      await syncFree(users);
      state.lastFreeSync = Date.now();
    }
    dropDead.run();
    const after = apiStats();
    const secs = Math.max(1, (Date.now() - began) / 1000);
    run.message = t(
      `플레이어 ${run.players}명, 새 경기 ${run.newMatches}개 · 초당 ${((after.calls - before.calls) / secs).toFixed(1)}회 요청 · 과부하 응답 ${after.throttled - before.throttled}번`,
      `${run.players} players, ${run.newMatches} new matches · ${((after.calls - before.calls) / secs).toFixed(1)} requests a second · ${after.throttled - before.throttled} busy answers`,
    );
  } catch (e) {
    run.message = e instanceof Error ? e.message : String(e);
    run.errors++;
  } finally {
    run.finished = Date.now();
    db.prepare('UPDATE crawl_log SET finished = ?, players = ?, new_matches = ?, errors = ?, message = ? WHERE id = ?').run(
      run.finished,
      run.players,
      run.newMatches,
      run.errors,
      run.message,
      logId,
    );
    state.running = false;
    if (model && run.newMatches > 0) refreshModel();
  }
  return run;
}

export function startScheduler() {
  if (!config.bsToken) return;
  const every = config.crawlIntervalMin * 60_000;
  const tick = async () => {
    state.nextRunAt = null;
    try {
      const r = await runCollector();
      console.log(`[collector] ${r.message}`);
    } catch (e) {
      console.warn('[collector]', e instanceof Error ? e.message : e);
    }
    state.nextRunAt = Date.now() + every;
    state.timer = setTimeout(tick, every);
  };
  state.nextRunAt = Date.now() + 5_000;
  state.timer = setTimeout(tick, 5_000);
}

export function collectorStatus() {
  const last = db.prepare('SELECT * FROM crawl_log ORDER BY id DESC LIMIT 1').get() as any;
  const players = (db.prepare('SELECT COUNT(*) AS n FROM players').get() as { n: number }).n;
  return {
    enabled: !!config.bsToken,
    running: state.running,
    lastRun: last
      ? {
          started: last.started,
          finished: last.finished,
          players: last.players,
          newMatches: last.new_matches,
          errors: last.errors,
          message: last.message,
        }
      : null,
    nextRunAt: state.nextRunAt,
    playersKnown: players,
    intervalMin: config.crawlIntervalMin,
  };
}
