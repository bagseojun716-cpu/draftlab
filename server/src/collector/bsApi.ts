import { config } from '../config.ts';

/** Minimal client for the official Brawl Stars API (https://developer.brawlstars.com). */

export class BsApiError extends Error {
  constructor(
    public status: number,
    public reason: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ApiBrawler {
  id: number;
  name: string;
  starPowers?: { name: string }[];
  gadgets?: { name: string }[];
  gears?: { name: string }[];
  hyperCharges?: { name: string }[];
}
export interface ApiPlayerRef {
  tag: string;
  name: string;
  brawler: { id: number; name: string; power?: number; trophies?: number };
}
export interface ApiBattleItem {
  battleTime: string;
  event: { id?: number; mode?: string; map?: string | null };
  battle: {
    mode?: string;
    type?: string;
    result?: 'victory' | 'defeat' | 'draw';
    teams?: ApiPlayerRef[][];
  };
}

/**
 * One pace for every request of this process, however many are waiting at once: at most `config.crawlRate`
 * requests a second. When the API answers "too many requests" the pace halves and waits as long as it is told;
 * it then creeps back up with every answer that goes through.
 */
const pace = { next: 0, factor: 1, calls: 0, throttled: 0, retried: 0 };
export const apiStats = () => ({ calls: pace.calls, throttled: pace.throttled, retried: pace.retried, factor: pace.factor });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function turn() {
  const gap = 1000 / (Math.max(0.5, config.crawlRate) * pace.factor);
  const now = Date.now();
  const at = Math.max(now, pace.next);
  pace.next = at + gap;
  if (at > now) await sleep(at - now);
}
function slowDown(waitMs: number) {
  pace.factor = Math.max(0.125, pace.factor / 2);
  pace.next = Math.max(pace.next, Date.now() + waitMs);
}

async function get<T>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await turn();
    pace.calls++;
    let res: Response;
    try {
      res = await fetch(config.bsBaseUrl + path, {
        headers: { Authorization: `Bearer ${config.bsToken}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      // A dropped connection or a timeout: try the same request again a little later.
      if (attempt < 2) {
        pace.retried++;
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw e;
    }
    if (res.ok) {
      pace.factor = Math.min(1, pace.factor * 1.02);
      return (await res.json()) as T;
    }
    const busy = res.status === 429 || res.status >= 500;
    if (res.status === 429) {
      pace.throttled++;
      const after = Number(res.headers.get('retry-after'));
      slowDown(Number.isFinite(after) && after > 0 ? after * 1000 : 5000);
    }
    if (busy && attempt < 2) {
      pace.retried++;
      if (res.status !== 429) await sleep(1000 * (attempt + 1));
      continue;
    }
    let reason = '';
    let message = res.statusText;
    try {
      const b = (await res.json()) as { reason?: string; message?: string };
      reason = b.reason ?? '';
      message = b.message ?? message;
    } catch {
      /* not json */
    }
    throw new BsApiError(res.status, reason, message);
  }
}

const enc = (tag: string) => encodeURIComponent(tag.startsWith('#') ? tag : `#${tag}`);

export const bsApi = {
  brawlers: () => get<{ items: ApiBrawler[] }>('/brawlers?limit=500'),
  topPlayers: (country: string, limit = 200) =>
    get<{ items: { tag: string; name: string }[] }>(`/rankings/${encodeURIComponent(country)}/players?limit=${limit}`),
  player: (tag: string) => get<unknown>(`/players/${enc(tag)}`),
  battlelog: (tag: string) => get<{ items: ApiBattleItem[] }>(`/players/${enc(tag)}/battlelog`),
};
