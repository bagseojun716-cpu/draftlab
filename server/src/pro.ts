/**
 * Picks and bans from top-tier tournaments, read from LiquipediaDB (api.liquipedia.net, v3).
 *   tsx src/pro.ts            new games since the last run, kept in pro.json next to the database
 *   tsx src/pro.ts --check    one small request, then the shape of the answer (field names only)
 * Needs LIQUIPEDIA_API_KEY (requested from Liquipedia, kept in .env or a GitHub secret) and a contact for the
 * User-Agent, which Liquipedia's terms require: LIQUIPEDIA_CONTACT, else the repository's address on GitHub.
 * Liquipedia content is CC-BY-SA 3.0; only per-game facts are kept here and only totals are published.
 */
import fs from 'node:fs';
import path from 'node:path';
import { brawlerKeys, gamesOf } from '../../shared/meta/pro.ts';
import { SEED_BRAWLERS } from '../../shared/meta/seed.ts';
import { proPath, readPro } from './collector/proStore.ts';
import { config } from './config.ts';

/** Every brawler key known: the collected roster (newest brawlers included) and the built-in list. */
async function allKeys(): Promise<string[]> {
  const seed = SEED_BRAWLERS.map(([k]) => k);
  if (!fs.existsSync(config.dbPath)) return seed;
  const { getRoster } = await import('./db.ts');
  return [...new Set([...getRoster().map((b) => b.key), ...seed])];
}

const BASE = 'https://api.liquipedia.net/api/v3';
/** BSC Monthly Finals, World Finals and other events Liquipedia ranks S- or A-tier. */
const TIERS = '([[liquipediatier::1]] OR [[liquipediatier::2]])';
/** The first run goes back this far; later runs only ask for newer games. */
const START = '2025-06-01';
const PAGE = 200;
const MAX_PAGES = 15;


const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ask(key: string, contact: string, params: Record<string, string>): Promise<unknown[]> {
  const url = `${BASE}/match?${new URLSearchParams({ wiki: 'brawlstars', ...params })}`;
  const r = await fetch(url, {
    headers: {
      Authorization: `Apikey ${key}`,
      'User-Agent': `DraftLab/${process.env.npm_package_version ?? '1'} (${contact})`,
      'Accept-Encoding': 'gzip',
      Accept: 'application/json',
    },
  });
  const body = (await r.json().catch(() => null)) as { result?: unknown[]; error?: unknown } | null;
  if (!r.ok || !body || !Array.isArray(body.result)) throw new Error(`LiquipediaDB ${r.status}: ${JSON.stringify(body?.error ?? body).slice(0, 300)}`);
  return body.result;
}

async function main() {
  const key = process.env.LIQUIPEDIA_API_KEY?.trim();
  if (!key) {
    console.log('[pro] LIQUIPEDIA_API_KEY 없음: 대회 자료를 건너뜁니다.');
    return;
  }
  const repo = process.env.GITHUB_REPOSITORY ? `https://github.com/${process.env.GITHUB_REPOSITORY}` : '';
  const contact = process.env.LIQUIPEDIA_CONTACT?.trim() || repo;
  if (!contact) throw new Error('LIQUIPEDIA_CONTACT 가 필요합니다 (Liquipedia 약관: User-Agent에 연락처).');
  const toKey = brawlerKeys(await allKeys());
  const file = proPath();
  const store = readPro(file);
  const since = store.newest ?? START;
  const fields = 'match2id,date,tournament,parent,pagename,liquipediatier,winner,extradata,match2games,match2opponents';

  if (process.argv.includes('--check')) {
    const rows = await ask(key, contact, { conditions: `${TIERS} AND [[date::>${since}]]`, query: fields, limit: '3', order: 'date DESC' });
    const first = (rows[0] ?? {}) as Record<string, unknown>;
    const game = ((first.match2games as unknown[]) ?? [])[0] as Record<string, unknown> | undefined;
    console.log('[pro] matches in answer:', rows.length);
    console.log('[pro] match fields:', Object.keys(first).join(', '));
    console.log('[pro] game fields:', game ? Object.keys(game).join(', ') : '-');
    console.log('[pro] game extradata keys:', game?.extradata ? Object.keys(game.extradata as object).join(', ') : '-');
    console.log('[pro] games read from the first match:', JSON.stringify(gamesOf(first, toKey).map((g) => ({ map: g.map, picks: g.picks, bans: g.bans, winner: g.winner }))));
    return;
  }

  const seen = new Set(store.games.map((g) => g.id));
  let added = 0;
  let newest = store.newest;
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await ask(key, contact, {
      conditions: `${TIERS} AND [[date::>${since}]]`,
      query: fields,
      limit: String(PAGE),
      offset: String(page * PAGE),
      order: 'date ASC',
    });
    for (const row of rows) {
      for (const g of gamesOf(row, toKey)) {
        if (seen.has(g.id)) continue;
        seen.add(g.id);
        store.games.push(g);
        added++;
        if (!newest || g.date > newest) newest = g.date;
      }
    }
    if (rows.length < PAGE) break;
    // Liquipedia asks for patience between requests.
    await sleep(2500);
  }
  // A day back, so games finished later on the newest day are not missed (ids keep them unique).
  store.newest = newest ? new Date(Date.parse(newest) - 86400_000).toISOString().slice(0, 10) : null;
  // Older than a year no longer says much about the meta.
  const year = new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10);
  store.games = store.games.filter((g) => g.date >= year);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(store));
  console.log(`[pro] 새 대회 경기 ${added} · 보관 ${store.games.length} · 마지막 ${newest ?? '-'}`);
}

await main();
