import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';
import type { Abilities } from '../../shared/engine/facts.ts';
import { BUFFIE_BRAWLERS } from '../../shared/meta/buffies.ts';
import { type Free, FREE_SEED, newerFree } from '../../shared/meta/free.ts';
import { MODES, SEED_BRAWLERS, SEED_MAPS } from '../../shared/meta/seed.ts';
import type { Brawler, Role, Settings } from '../../shared/types.ts';

// Tests must never touch the real match database.
if (process.env.NODE_TEST_CONTEXT && !process.env.DB_PATH) throw new Error('Tests need DB_PATH (import ./tmpdb.ts first).');
fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);

/** Runs fn inside one transaction (much faster for bulk inserts). */
export function tx<T>(fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  source TEXT NOT NULL,
  mode TEXT NOT NULL,
  map TEXT NOT NULL,
  a1 TEXT NOT NULL, a2 TEXT NOT NULL, a3 TEXT NOT NULL,
  b1 TEXT NOT NULL, b2 TEXT NOT NULL, b3 TEXT NOT NULL,
  winner INTEGER NOT NULL,          -- 0 = team a won, 1 = team b won
  avg_level REAL,
  inserted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS matches_ts ON matches(ts);
CREATE TABLE IF NOT EXISTS players (
  tag TEXT PRIMARY KEY,
  name TEXT,
  last_crawled INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  fails INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS brawlers (
  key TEXT PRIMARY KEY,
  id INTEGER,
  name TEXT NOT NULL,
  ko TEXT NOT NULL,
  role TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  from_api INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS maps (
  name TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  last_seen INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brawler TEXT NOT NULL,
  image TEXT NOT NULL,             -- small PNG data URL cropped from the user's own screen
  note TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS crawl_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started INTEGER NOT NULL,
  finished INTEGER,
  players INTEGER NOT NULL DEFAULT 0,
  new_matches INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT ''
);
`);

// ---- migrations ----
{
  const cols = (db.prepare('PRAGMA table_info(templates)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('kind')) db.exec("ALTER TABLE templates ADD COLUMN kind TEXT NOT NULL DEFAULT 'pick'");
  // The highest ranked level a queued player was seen at: stronger players are read first.
  const pcols = (db.prepare('PRAGMA table_info(players)').all() as { name: string }[]).map((c) => c.name);
  if (!pcols.includes('level')) db.exec('ALTER TABLE players ADD COLUMN level REAL NOT NULL DEFAULT 0');
  // Met in a game that no earlier run had read, so this player's other games are most likely new as well.
  if (!pcols.includes('fresh')) db.exec('ALTER TABLE players ADD COLUMN fresh INTEGER NOT NULL DEFAULT 0');
}

db.exec(`
CREATE TABLE IF NOT EXISTS abilities (
  brawler TEXT NOT NULL,
  kind TEXT NOT NULL,            -- sp | gadget | gear | hyper
  idx INTEGER NOT NULL,          -- order in the game (1st, 2nd …)
  name TEXT NOT NULL,
  PRIMARY KEY (brawler, kind, idx)
);`);

/** Korean names checked against the official Korean release notes (2026-11-11) and the SOMEONE channel. */
const KO_FIXES: Record<string, string> = {
  EMZ: '엠즈', SQUEAK: '스퀴크', VINCE: '빈스', WENDY: '웬디', 'THUNDER FROGS': '선더 프로그', REY: '레이', RUBY: '루비', COSMO: '코스모',
  GIGI: '지지', ZIGGY: '지기', NORI: '노리', DAMIAN: '데미안', NAJIA: '나지아', PIERCE: '피어스', SIRIUS: '시리우스', 'STARR NOVA': '스타 노바',
  GLOWY: '글로이', MINA: '미나', BOLT: '볼트',
};
const WRONG_KO: Record<string, string> = { EMZ: '에메즈', SQUEAK: '스퀵' };

// ---- seed roster & maps (never overwrites edits or API data) ----
{
  const ins = db.prepare('INSERT OR IGNORE INTO brawlers (key, id, name, ko, role) VALUES (?, ?, ?, ?, ?)');
  for (const [key, ko, role, id] of SEED_BRAWLERS) ins.run(key, id, titleCase(key), ko, role);
  const insMap = db.prepare('INSERT OR IGNORE INTO maps (name, mode) VALUES (?, ?)');
  for (const [name, mode] of SEED_MAPS) insMap.run(name, mode);
}

{
  // Only replace a name that is still the automatic one, so edits made in the app survive.
  const fix = db.prepare('UPDATE brawlers SET ko = ? WHERE key = ? AND ko = ?');
  for (const [key, ko] of Object.entries(KO_FIXES)) fix.run(ko, key, WRONG_KO[key] ?? titleCase(key));
}

export type { Abilities };

// Brawlers seen with buffies; the API only says what a player owns, not what exists.
db.exec('CREATE TABLE IF NOT EXISTS buffies (brawler TEXT PRIMARY KEY)');
let buffieCache: Set<string> | null = null;
export function getBuffies(): Set<string> {
  buffieCache ??= new Set([...BUFFIE_BRAWLERS, ...(db.prepare('SELECT brawler FROM buffies').all() as { brawler: string }[]).map((r) => r.brawler)]);
  return buffieCache;
}
export function addBuffie(key: string) {
  if (getBuffies().has(key)) return;
  db.prepare('INSERT OR IGNORE INTO buffies (brawler) VALUES (?)').run(key);
  buffieCache = null;
}
let abilityCache: Map<string, Abilities> | null = null;
export function getAbilities(key: string): Abilities {
  if (!abilityCache) {
    abilityCache = new Map();
    for (const r of db.prepare('SELECT brawler, kind, name FROM abilities ORDER BY brawler, kind, idx').all() as any[]) {
      if (!abilityCache.has(r.brawler)) abilityCache.set(r.brawler, { sp: [], gadget: [], gear: [], hyper: [] });
      abilityCache.get(r.brawler)![r.kind as keyof Abilities].push(r.name);
    }
  }
  return abilityCache.get(key) ?? { sp: [], gadget: [], gear: [], hyper: [] };
}
export function saveAbilities(key: string, a: Abilities) {
  db.prepare('DELETE FROM abilities WHERE brawler = ?').run(key);
  const ins = db.prepare('INSERT INTO abilities (brawler, kind, idx, name) VALUES (?, ?, ?, ?)');
  for (const kind of ['sp', 'gadget', 'gear', 'hyper'] as const) a[kind].forEach((n, i) => ins.run(key, kind, i + 1, n));
  abilityCache = null;
}
/** Official class from a site; only replaces the automatic role, never one edited in the app. */
export function adoptRole(key: string, role: Role) {
  const seed = SEED_BRAWLERS.find((b) => b[0] === key)?.[2] ?? 'unknown';
  const r = db.prepare("UPDATE brawlers SET role = ? WHERE key = ? AND role IN (?, 'unknown')").run(role, key, seed);
  if (r.changes) invalidateRoster();
}

export function titleCase(key: string): string {
  return key
    .toLowerCase()
    .replace(/(^|[\s\-&.])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
}

// ---- roster ----
let rosterCache: Brawler[] | null = null;
export function getRoster(): Brawler[] {
  if (!rosterCache) {
    rosterCache = (db.prepare('SELECT key, id, name, ko, role FROM brawlers WHERE active = 1 ORDER BY ko').all() as any[]).map(
      (r) => ({ key: r.key, id: r.id ?? null, name: r.name, ko: r.ko, role: r.role as Role }),
    );
  }
  return rosterCache;
}
export function invalidateRoster() {
  rosterCache = null;
}
export function rosterSynced(): boolean {
  const r = db.prepare('SELECT COUNT(*) AS n FROM brawlers WHERE from_api = 1').get() as { n: number };
  return r.n > 0;
}
/** Adds a brawler the roster does not know yet (seen in match data or on screen). */
export function ensureBrawler(key: string, id: number | null = null) {
  const res = db
    .prepare('INSERT OR IGNORE INTO brawlers (key, id, name, ko, role) VALUES (?, ?, ?, ?, ?)')
    .run(key, id, titleCase(key), titleCase(key), 'unknown');
  if (res.changes) invalidateRoster();
}
export function updateBrawler(key: string, patch: { ko?: string; role?: Role }) {
  if (patch.ko) db.prepare('UPDATE brawlers SET ko = ? WHERE key = ?').run(patch.ko, key);
  if (patch.role) db.prepare('UPDATE brawlers SET role = ? WHERE key = ?').run(patch.role, key);
  invalidateRoster();
}

// ---- maps ----
export function getMaps(): { name: string; mode: string }[] {
  return db
    .prepare(`SELECT name, mode FROM maps WHERE mode IN (${Object.keys(MODES).map(() => '?').join(',')}) ORDER BY mode, name`)
    .all(...Object.keys(MODES)) as { name: string; mode: string }[];
}
export function modeOfMap(map: string | null): string | null {
  if (!map) return null;
  const r = db.prepare('SELECT mode FROM maps WHERE name = ? COLLATE NOCASE').get(map) as { mode: string } | undefined;
  return r?.mode ?? null;
}
export function touchMap(name: string, mode: string, ts: number) {
  db.prepare(
    'INSERT INTO maps (name, mode, last_seen) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET mode = excluded.mode, last_seen = MAX(last_seen, excluded.last_seen)',
  ).run(name, mode, ts);
}

// ---- settings ----
const DEFAULT_SETTINGS: Settings = { windowDays: 21, minLevel: 0, includeTrophy: false };
export function getSettings(): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const s: any = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in s) s[r.key] = JSON.parse(r.value);
  return s;
}
export function saveSettings(patch: Partial<Settings>) {
  const st = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(patch)) if (k in DEFAULT_SETTINGS && v !== undefined) st.run(k, JSON.stringify(v));
}

// ---- the brawlers ranked lends this season ----
export function getFree(): Free {
  const r = db.prepare("SELECT value FROM settings WHERE key = 'free'").get() as { value: string } | undefined;
  return newerFree(FREE_SEED, r && JSON.parse(r.value))!;
}
export function saveFree(f: Free) {
  db.prepare("INSERT INTO settings (key, value) VALUES ('free', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(f));
}

// ---- matches ----
export interface MatchRow {
  id: string;
  ts: number;
  source: string;
  mode: string;
  map: string;
  a: [string, string, string];
  b: [string, string, string];
  winner: 0 | 1;
  avgLevel: number | null;
}

const insertMatchStmt = db.prepare(
  `INSERT OR IGNORE INTO matches (id, ts, source, mode, map, a1, a2, a3, b1, b2, b3, winner, avg_level, inserted_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
);
export function insertMatch(m: MatchRow): boolean {
  const r = insertMatchStmt.run(m.id, m.ts, m.source, m.mode, m.map, ...m.a, ...m.b, m.winner, m.avgLevel, Date.now());
  return r.changes > 0;
}

const matchFilter = (sources: string[]) => `FROM matches WHERE ts >= ? AND source IN (${sources.map(() => '?').join(',')}) AND (avg_level IS NULL OR avg_level >= ?)`;

export function countMatches(sinceTs: number, sources: string[], minLevel: number): number {
  return (db.prepare(`SELECT COUNT(*) AS n ${matchFilter(sources)}`).get(sinceTs, ...sources, minLevel) as { n: number }).n;
}

/** Oldest first, one at a time: millions of them do not fit into memory together. */
export function* eachMatch(sinceTs: number, sources: string[], minLevel: number, untilTs = Number.MAX_SAFE_INTEGER): Generator<MatchRow> {
  const rows = db
    .prepare(`SELECT id, ts, source, mode, map, a1, a2, a3, b1, b2, b3, winner, avg_level ${matchFilter(sources)} AND ts < ? ORDER BY ts`)
    .iterate(sinceTs, ...sources, minLevel, untilTs) as Iterable<any>;
  for (const r of rows) yield {
    id: r.id,
    ts: r.ts,
    source: r.source,
    mode: r.mode,
    map: r.map,
    a: [r.a1, r.a2, r.a3],
    b: [r.b1, r.b2, r.b3],
    winner: r.winner,
    avgLevel: r.avg_level,
  };
}

export function matchCounts(): { total: number; bySource: Record<string, number>; newest: number | null } {
  const rows = db.prepare('SELECT source, COUNT(*) AS n, MAX(ts) AS newest FROM matches GROUP BY source').all() as any[];
  const bySource: Record<string, number> = {};
  let total = 0;
  let newest: number | null = null;
  for (const r of rows) {
    bySource[r.source] = r.n;
    total += r.n;
    if (r.newest && (!newest || r.newest > newest)) newest = r.newest;
  }
  return { total, bySource, newest };
}

// ---- taught recognition images (e.g. Pro Pass skins) ----
export type TemplateKind = 'pick' | 'ban' | 'map';
export interface TemplateRow {
  id: number;
  brawler: string;
  image: string;
  note: string;
  kind: TemplateKind;
  created: number;
}
export function listTemplates(): TemplateRow[] {
  return db.prepare('SELECT id, brawler, image, note, kind, created FROM templates ORDER BY id').all() as unknown as TemplateRow[];
}
export function addTemplate(brawler: string, image: string, note: string, kind: TemplateKind): number {
  const r = db
    .prepare('INSERT INTO templates (brawler, image, note, kind, created) VALUES (?, ?, ?, ?, ?)')
    .run(brawler, image, note, kind, Date.now());
  return Number(r.lastInsertRowid);
}
export function deleteTemplate(id: number) {
  db.prepare('DELETE FROM templates WHERE id = ?').run(id);
}
