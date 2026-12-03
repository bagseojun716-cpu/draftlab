import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..');

// Load ROOT/.env if present (Node 20.12+ built-in; no dotenv needed).
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  /* no .env file */
}

const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export const config = {
  port: num(process.env.API_PORT, 8787),
  /** Only this PC may connect: the API can show the phone's screen. */
  host: '127.0.0.1',
  dbPath: process.env.DB_PATH ?? path.join(ROOT, 'data', 'draftlab.db'),

  /** Official Brawl Stars API token (developer.brawlstars.com). Optional. */
  bsToken: process.env.BRAWLSTARS_API_TOKEN?.trim() || '',
  bsBaseUrl: process.env.BRAWLSTARS_API_URL ?? 'https://api.brawlstars.com/v1',
  /** Minutes between automatic collection runs. */
  crawlIntervalMin: num(process.env.CRAWL_INTERVAL_MIN, 15),
  /** Battle logs fetched per collection run. */
  crawlPlayersPerRun: num(process.env.CRAWL_PLAYERS_PER_RUN, 150),
  /** Requests to the API waiting for an answer at the same time while collecting. */
  crawlConcurrency: num(process.env.CRAWL_CONCURRENCY, 4),
  /** At most this many API requests a second, all of them together (it slows down by itself when the API is busy). */
  crawlRate: num(process.env.CRAWL_RATE, 8),
  /** Countries whose leaderboards seed the player queue ("global" is the world board). */
  crawlCountries: (process.env.CRAWL_COUNTRIES ?? 'global,KR').split(',').map((s) => s.trim()).filter(Boolean),
  /** Battle types counted as ranked draft games. */
  rankedTypes: (process.env.RANKED_TYPES ?? 'soloRanked,teamRanked').split(',').map((s) => s.trim()),

  /** Claude vision for reading the draft screen. Needs ANTHROPIC_API_KEY (or an `ant auth login` profile). */
  visionEnabled: process.env.VISION_ENABLED !== '0',
  visionModel: process.env.VISION_MODEL ?? 'claude-opus-5-5',
  visionEffort: (process.env.VISION_EFFORT ?? 'low') as 'low' | 'medium' | 'high',
};
