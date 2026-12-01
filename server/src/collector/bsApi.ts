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

let lastCall = 0;
const MIN_GAP_MS = 120; // stay well under the API rate limit

async function get<T>(path: string): Promise<T> {
  const wait = lastCall + MIN_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const res = await fetch(config.bsBaseUrl + path, {
    headers: { Authorization: `Bearer ${config.bsToken}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    let reason = '';
    let message = res.statusText;
    try {
      const body = (await res.json()) as { reason?: string; message?: string };
      reason = body.reason ?? '';
      message = body.message ?? message;
    } catch {
      /* not json */
    }
    throw new BsApiError(res.status, reason, message);
  }
  return (await res.json()) as T;
}

const enc = (tag: string) => encodeURIComponent(tag.startsWith('#') ? tag : `#${tag}`);

export const bsApi = {
  brawlers: () => get<{ items: ApiBrawler[] }>('/brawlers?limit=500'),
  topPlayers: (country: string, limit = 200) =>
    get<{ items: { tag: string; name: string }[] }>(`/rankings/${encodeURIComponent(country)}/players?limit=${limit}`),
  player: (tag: string) => get<unknown>(`/players/${enc(tag)}`),
  battlelog: (tag: string) => get<{ items: ApiBattleItem[] }>(`/players/${enc(tag)}/battlelog`),
};
