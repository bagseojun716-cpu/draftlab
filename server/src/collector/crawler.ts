import { t } from '../../../shared/i18n.ts';
import { createHash } from 'node:crypto';
import { config } from '../config.ts';
import { MODES } from '../../../shared/meta/seed.ts';
import {
  addBuffie,
  db,
  ensureBrawler,
  getSettings,
  insertMatch,
  invalidateRoster,
  type MatchRow,
  saveAbilities,
  titleCase,
  touchMap,
  tx,
} from '../db.ts';
import { refreshModel } from '../engine/service.ts';
import { parsePlayer } from '../../../shared/engine/inventory.ts';
import { type ApiBattleItem, apiStats, bsApi, BsApiError } from './bsApi.ts';

const MAX_PLAYERS = 30_000;
const ROSTER_SYNC_MS = 12 * 3600_000;
const LEADERBOARD_SYNC_MS = 6 * 3600_000;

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

export async function runCollector(): Promise<RunInfo> {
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
    // Never-read players first, the ones met in the highest ranked games before the others; ties in random order,
    // so the leaderboards of different countries mix.
    const batch = db
      .prepare('SELECT tag FROM players ORDER BY (last_crawled > 0), level DESC, last_crawled ASC, random() LIMIT ?')
      .all(config.crawlPlayersPerRun) as { tag: string }[];
    const addPlayer = db.prepare(
      'INSERT INTO players (tag, added_at, level) VALUES (?, ?, ?) ON CONFLICT(tag) DO UPDATE SET level = max(level, excluded.level)',
    );
    const markDone = db.prepare('UPDATE players SET last_crawled = ?, fails = 0 WHERE tag = ?');
    const markFail = db.prepare('UPDATE players SET last_crawled = ?, fails = fails + 1 WHERE tag = ?');
    const dropDead = db.prepare('DELETE FROM players WHERE fails >= 3');
    let playerCount = known;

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
            if (insertMatch(m)) run.newMatches++;
            // Snowball: players met in ranked games join the queue (their tag only), stronger games first.
            if (m.source === 'ranked' && playerCount < MAX_PLAYERS) {
              for (const p of item.battle.teams!.flat()) {
                if (addPlayer.run(p.tag, Date.now(), m.avgLevel ?? 0).changes) playerCount++;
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
    if (run.newMatches > 0) refreshModel();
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
