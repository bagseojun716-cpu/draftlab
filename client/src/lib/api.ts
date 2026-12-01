import type {
  Brawler,
  BrawlerDetail,
  DataSummary,
  DraftAnalysis,
  DraftState,
  MapInfo,
  Role,
  Settings,
  Status,
  TierRow,
  VisionResult,
  LoadoutAdvice,
  MetaSources,
  PhoneStatus,
} from '../../../shared/types.ts';
import { provideFacts } from '../../../shared/engine/facts.ts';
import type { Inventory } from '../../../shared/engine/inventory.ts';
import { localApi } from './local.ts';
import { STANDALONE } from './mode.ts';
import type { TaughtImage } from './recognizer.ts';

async function req<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init?.json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  // A successful answer that is cut off (aborted, server restarting) must fail, not pass as {}.
  const body = res.ok ? await res.json() : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `${res.status} ${res.statusText}`);
  return body as T;
}

const q = (o: Record<string, string | null | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

export interface UserMatch {
  ts: number;
  mode: string;
  map: string;
  a1: string;
  a2: string;
  a3: string;
  b1: string;
  b2: string;
  b3: string;
  winner: number;
}

const serverApi = {
  brawlers: () => req<Brawler[]>('/brawlers'),
  patchBrawler: (key: string, patch: { ko?: string; role?: Role }) =>
    req(`/brawlers/${encodeURIComponent(key)}`, { method: 'PATCH', json: patch }),
  modes: () => req<Record<string, { ko: string; en: string }>>('/modes'),
  maps: () => req<MapInfo[]>('/maps'),
  tier: (mode: string | null, map: string | null) =>
    req<{ rows: TierRow[]; data: DataSummary; ctx: { mode: string | null; map: string | null } }>(`/tier${q({ mode, map })}`),
  brawler: (key: string, mode: string | null, map: string | null) =>
    req<BrawlerDetail>(`/brawler/${encodeURIComponent(key)}${q({ mode, map })}`),
  analyze: (state: DraftState, mains: string[], inventory: Inventory | null, signal?: AbortSignal) =>
    req<DraftAnalysis>('/draft/analyze', { method: 'POST', json: { state, mains, inventory }, signal }),
  /** Everything the game has for each brawler. */
  parts: () => req<Record<string, { sp: string[]; gadget: string[]; gear: string[]; hyper: string[]; buffies: boolean }>>('/parts'),
  /** A player's collection, straight from the official API. */
  player: (tag: string) => req<Inventory>(`/player/${encodeURIComponent(tag)}`),
  vision: (image: string) => req<VisionResult>('/vision/analyze', { method: 'POST', json: { image } }),
  status: () => req<Status>('/status'),
  runCollector: () => req<{ message: string }>('/collector/run', { method: 'POST' }),
  settings: () => req<Settings>('/settings'),
  saveSettings: (s: Partial<Settings>) => req<Settings>('/settings', { method: 'PUT', json: s }),
  recordMatch: (m: { mode: string; map: string; ally: string[]; enemy: string[]; won: boolean }) =>
    req('/matches/user', { method: 'POST', json: m }),
  userMatches: () => req<UserMatch[]>('/matches/user'),
  loadout: (b: { brawlers: string[]; map: string | null; mode: string | null; ally: string[]; enemy: string[]; mine?: string | null; inventory?: Inventory | null }) =>
    req<LoadoutAdvice[]>('/loadout', { method: 'POST', json: b }),
  metaSources: () => req<MetaSources>('/meta/sources'),
  refreshMeta: () => req<{ message: string }>('/meta/refresh', { method: 'POST' }),
  phoneStatus: () => req<PhoneStatus>('/phone/status?watching=1'),
  phoneStart: () => req<PhoneStatus>('/phone/start', { method: 'POST' }),
  phoneStop: () => req<PhoneStatus>('/phone/stop', { method: 'POST' }),
  /** Newest phone frame after `seq`, or null when there is nothing new. */
  phoneFrame: async (seq: number): Promise<{ blob: Blob; seq: number } | null> => {
    const r = await fetch(`/api/phone/frame?after=${seq}`, { headers: { 'X-DraftLab': '1' } });
    if (r.status === 204) return null;
    if (!r.ok) throw new Error(`폰 화면 ${r.status}`);
    return { blob: await r.blob(), seq: Number(r.headers.get('X-Frame-Seq')) };
  },
  templates: () => req<(TaughtImage & { created: number })[]>('/templates'),
  addTemplate: (t: { brawler: string; image: string; note: string; kind: 'pick' | 'ban' | 'map' }) => req<{ id: number }>('/templates', { method: 'POST', json: t }),
  deleteTemplate: (id: number) => req(`/templates/${id}`, { method: 'DELETE' }),
  importData: (data: unknown) => req<{ added: number }>('/import', { method: 'POST', json: data }),
};

if (!STANDALONE) {
  // The page works out the readiness shown in "my brawlers" itself.
  let parts: Record<string, { sp: string[]; gadget: string[]; gear: string[]; hyper: string[]; buffies: boolean }> = {};
  const read = serverApi.parts;
  serverApi.parts = async () => (parts = await read());
  provideFacts({ site: () => new Map(), abilities: (k) => parts[k] ?? { sp: [], gadget: [], gear: [], hyper: [] }, buffies: (k) => !!parts[k]?.buffies });
}

export type Api = typeof serverApi;
export const api: Api = STANDALONE ? localApi : serverApi;
