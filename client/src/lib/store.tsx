import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Brawler, MapInfo, Role } from '../../../shared/types.ts';
import type { Inventory } from '../../../shared/engine/inventory.ts';
import { api } from './api.ts';
import { loadInventory, saveInventory } from './collection.ts';

export const ROLE_LABEL: Record<Role, string> = {
  tank: '탱커',
  assassin: '암살자',
  damage: '딜러',
  marksman: '저격수',
  thrower: '투척',
  support: '서포터',
  controller: '컨트롤러',
  unknown: '미분류',
};

interface Ctx {
  roster: Brawler[];
  byKey: Map<string, Brawler>;
  maps: MapInfo[];
  modes: Record<string, { ko: string; en: string }>;
  mains: string[];
  setMains: (m: string[]) => void;
  /** The player's own brawlers; null until they are read or marked by hand. */
  inventory: Inventory | null;
  setInventory: (i: Inventory | null) => void;
  reload: () => Promise<void>;
  name: (key: string) => string;
  modeName: (mode: string | null | undefined) => string;
}

const AppCtx = createContext<Ctx | null>(null);

const MAINS_KEY = 'draftlab.mains';

export function AppProvider({ children }: { children: ReactNode }) {
  const [roster, setRoster] = useState<Brawler[]>([]);
  const [maps, setMaps] = useState<MapInfo[]>([]);
  const [modes, setModes] = useState<Record<string, { ko: string; en: string }>>({});
  const [mains, setMainsState] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(MAINS_KEY) ?? '[]');
    } catch {
      return [];
    }
  });

  const reload = useCallback(async () => {
    const [r, m, md] = await Promise.all([api.brawlers(), api.maps(), api.modes()]);
    setRoster(r);
    setMaps(m);
    setModes(md);
  }, []);

  useEffect(() => {
    // The API server may still be starting in dev: retry until it answers.
    let timer: ReturnType<typeof setTimeout>;
    const attempt = () => reload().catch(() => (timer = setTimeout(attempt, 2000)));
    attempt();
    return () => clearTimeout(timer);
  }, [reload]);

  const [inventory, setInventoryState] = useState<Inventory | null>(loadInventory);
  // The app's page and the window over the game share one collection.
  useEffect(() => {
    const on = (e: StorageEvent) => e.key === 'draftlab.inventory' && setInventoryState(loadInventory());
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, []);

  const value = useMemo<Ctx>(() => {
    const byKey = new Map(roster.map((b) => [b.key, b]));
    return {
      roster,
      byKey,
      maps,
      modes,
      mains,
      setMains: (m) => {
        setMainsState(m);
        localStorage.setItem(MAINS_KEY, JSON.stringify(m));
      },
      inventory,
      setInventory: (i) => {
        saveInventory(i);
        setInventoryState(i);
      },
      reload,
      name: (k) => byKey.get(k)?.ko ?? k,
      modeName: (mode) => (mode ? modes[mode]?.ko ?? mode : '모드 미지정'),
    };
  }, [roster, maps, modes, mains, inventory, reload]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}

/** Korean-aware search: matches Korean name, English name, or initial consonants (초성). */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const chosung = (s: string) =>
  [...s]
    .map((ch) => {
      const c = ch.charCodeAt(0) - 0xac00;
      return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : ch;
    })
    .join('');

export function matchesQuery(b: Brawler, q: string): boolean {
  const s = q.trim().toLowerCase().replace(/\s/g, '');
  if (!s) return true;
  const ko = b.ko.replace(/\s/g, '');
  return (
    ko.includes(s) ||
    b.name.toLowerCase().replace(/\s/g, '').includes(s) ||
    (/^[ㄱ-ㅎ]+$/.test(s) && chosung(ko).includes(s))
  );
}

export const pct = (p: number, d = 1) => `${(p * 100).toFixed(d)}%`;
