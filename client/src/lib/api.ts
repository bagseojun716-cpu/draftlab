import type { TitleNames } from '../../../shared/meta/titles.ts';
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
  LoadoutAdvice,
  MetaSources,
  PhoneStatus,
  UpgradePick,
} from '../../../shared/types.ts';
import { provideFacts } from '../../../shared/engine/facts.ts';
import { getLang, t } from '../../../shared/i18n.ts';
import type { Inventory } from '../../../shared/engine/inventory.ts';
import type { Mates } from '../../../shared/engine/party.ts';
import type { DaptyAsk, DaptyReply } from '../../../shared/dapty/types.ts';
import type { PlayedGame } from '../../../shared/dapty/record.ts';
import type { BriefAsk, ToolAsk, ToolReply } from '../../../shared/dapty/tools.ts';
import { localApi } from './local.ts';
import { STANDALONE } from './mode.ts';
import type { TaughtImage } from './recognizer.ts';

async function req<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    // The PC server writes its reasons and messages in the language picked here.
    headers: { 'X-Lang': getLang(), ...(init?.json !== undefined ? { 'Content-Type': 'application/json' } : {}) },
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
  /** With top, Masters-and-up ranked games only (`top` in the answer says whether those totals exist). */
  tier: (mode: string | null, map: string | null, top = false) =>
    req<{ rows: TierRow[]; data: DataSummary; ctx: { mode: string | null; map: string | null }; top?: boolean }>(`/tier${q({ mode, map, top: top ? '1' : null })}`),
  brawler: (key: string, mode: string | null, map: string | null) =>
    req<BrawlerDetail>(`/brawler/${encodeURIComponent(key)}${q({ mode, map })}`),
  /** `owner`: the friend whose collection `inventory` is, when the next pick is theirs. */
  analyze: (state: DraftState, mains: string[], inventory: Inventory | null, signal?: AbortSignal, owner?: string) =>
    req<DraftAnalysis>('/draft/analyze', { method: 'POST', json: { state, mains, inventory, owner }, signal }),
  /** Everything the game has for each brawler. */
  parts: () => req<Record<string, { sp: string[]; gadget: string[]; gear: string[]; hyper: string[]; buffies: boolean }>>('/parts'),
  /** A player's collection, straight from the official API. */
  player: (tag: string) => req<Inventory>(`/player/${encodeURIComponent(tag)}`),
  /** Who was on the player's team in recent games, and those games themselves, from the battle log. */
  mates: (tag: string) => req<Mates & { games?: PlayedGame[] }>(`/player/${encodeURIComponent(tag)}/mates`),
  status: () => req<Status>('/status'),
  runCollector: () => req<{ message: string }>('/collector/run', { method: 'POST' }),
  settings: () => req<Settings>('/settings'),
  saveSettings: (s: Partial<Settings>) => req<Settings>('/settings', { method: 'PUT', json: s }),
  recordMatch: (m: { mode: string; map: string; ally: string[]; enemy: string[]; won: boolean }) =>
    req('/matches/user', { method: 'POST', json: m }),
  userMatches: () => req<UserMatch[]>('/matches/user'),
  /** `owned`: the collection of whoever plays each brawler, when it is known (the player, or a friend). */
  loadout: (b: { brawlers: string[]; map: string | null; mode: string | null; ally: string[]; enemy: string[]; mine?: string | null; inventory?: Inventory | null; owned?: Record<string, Inventory> }) =>
    req<LoadoutAdvice[]>('/loadout', { method: 'POST', json: b }),
  /** Which of the player's brawlers to raise to power 11 next. */
  upgrades: (inventory: Inventory, mains: string[]) => req<UpgradePick[]>('/upgrades', { method: 'POST', json: { inventory, mains } }),
  /** A question for Dapty about growing the account. */
  dapty: (ask: DaptyAsk) => req<DaptyReply>('/dapty', { method: 'POST', json: ask }),
  /** What the AI is told before it talks as Dapty, and what it looks up on the way. */
  daptyBrief: (ask: BriefAsk) => req<{ text: string }>('/dapty/brief', { method: 'POST', json: ask }),
  daptyTool: (ask: ToolAsk) => req<ToolReply>('/dapty/tool', { method: 'POST', json: ask }),
  metaSources: () => req<MetaSources>('/meta/sources'),
  refreshMeta: () => req<{ message: string }>('/meta/refresh', { method: 'POST' }),
  /** The brawlers ranked lends to everybody this season. */
  free: () => req<string[]>('/free'),
  phoneStatus: () => req<PhoneStatus>('/phone/status?watching=1'),
  phoneStart: () => req<PhoneStatus>('/phone/start', { method: 'POST' }),
  phoneStop: () => req<PhoneStatus>('/phone/stop', { method: 'POST' }),
  /** Newest phone frame after `seq`, or null when there is nothing new. */
  phoneFrame: async (seq: number): Promise<{ blob: Blob; seq: number } | null> => {
    const r = await fetch(`/api/phone/frame?after=${seq}`, { headers: { 'X-DraftLab': '1', 'X-Lang': getLang() } });
    if (r.status === 204) return null;
    if (!r.ok) throw new Error(t(`폰 화면 ${r.status}`, `Phone screen ${r.status}`));
    return { blob: await r.blob(), seq: Number(r.headers.get('X-Frame-Seq')) };
  },
  /** The names in the title of the draft screen, in every language known so far; reads the missing ones of `langs` first. */
  titleNames: (langs: string[]) => req<TitleNames[]>(`/title-names?langs=${langs.join(',')}`),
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
  let free: string[] = [];
  const readFree = serverApi.free;
  serverApi.free = async () => (free = await readFree());
  provideFacts({ site: () => new Map(), abilities: (k) => parts[k] ?? { sp: [], gadget: [], gear: [], hyper: [] }, buffies: (k) => !!parts[k]?.buffies, free: () => free });
}

export type Api = typeof serverApi;
export const api: Api = STANDALONE ? localApi : serverApi;
