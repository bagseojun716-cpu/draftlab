import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { brawlerName, gameName, t } from '../../../shared/i18n.ts';
import type { Brawler, MapInfo, Role } from '../../../shared/types.ts';
import type { Inventory } from '../../../shared/engine/inventory.ts';
import { api } from './api.ts';
import { addGames, forgetAccount, loadAccounts, loadInventory, rememberAccount, type SavedAccount, saveInventory, saveTag } from './collection.ts';
import { STANDALONE } from './mode.ts';
import { native } from './native.ts';
import { EMPTY_PARTY, friendsOn, loadParty, mergeMates, type Party, saveParty, setFriendInv } from './party.ts';

export const ROLE_LABEL: Record<Role, string> = {
  tank: t('탱커', 'Tank'),
  assassin: t('암살자', 'Assassin'),
  damage: t('딜러', 'Damage'),
  marksman: t('저격수', 'Marksman'),
  thrower: t('투척', 'Thrower'),
  support: t('서포터', 'Support'),
  controller: t('컨트롤러', 'Controller'),
  unknown: t('미분류', 'Unsorted'),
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
  /** A map's name in the chosen language (Korean once the app has learned it). */
  mapName: (map: string | null | undefined) => string;
  /** Friends found in the battle log and who of them is in the party now. */
  party: Party;
  setParty: (p: Party) => void;
  /** Reads the battle log again (at most every few minutes unless forced) and the collections of friends in the party. */
  refreshParty: (force?: boolean) => Promise<string>;
  /** Accounts loaded on this device before, the one in use first. */
  accounts: SavedAccount[];
  /** Puts a saved account (and its friends) in use at once, from what was kept. */
  switchAccount: (tag: string) => void;
  forgetAccount: (tag: string) => void;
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

  // Korean map names arrive while the app runs; drawing again shows them.
  const [names, setNames] = useState(0);
  useEffect(() => {
    const on = () => setNames((n) => n + 1);
    window.addEventListener('draftlab:names', on);
    return () => window.removeEventListener('draftlab:names', on);
  }, []);

  const [inventory, setInventoryState] = useState<Inventory | null>(loadInventory);
  const [party, setPartyState] = useState<Party>(loadParty);
  const [accounts, setAccounts] = useState<SavedAccount[]>(loadAccounts);
  // The account in use is kept in the list with its friends, whatever changes them.
  useEffect(() => {
    if (!inventory?.tag) return;
    rememberAccount(inventory, party);
    setAccounts(loadAccounts());
  }, [inventory, party]);
  const setParty = useCallback((p: Party) => {
    saveParty(p);
    setPartyState(p);
  }, []);
  const myTag = inventory?.tag ?? '';
  const refreshParty = useCallback(
    async (force = false) => {
      if (!myTag) return t('먼저 내 계정을 불러와 주세요.', 'Load your own account first.');
      if (STANDALONE && !native()) return t('친구 찾기는 앱에서만 돼요.', 'Finding friends only works in the app.');
      let p = loadParty();
      // An answer that comes back after a switch to another account belongs to the old one.
      const still = () => loadInventory()?.tag === myTag;
      try {
        if (force || Date.now() - p.t > 5 * 60_000) {
          const mates = await api.mates(myTag);
          // The same battle log says how the player's own games went.
          addGames(myTag, mates.games ?? []);
          if (!still()) return '';
          p = mergeMates(loadParty(), mates);
          setParty(p);
        }
        // A friend's collection is read when they join the party, and again after a day.
        for (const f of friendsOn(p)) {
          if (f.inv && Date.now() - f.inv.t < 24 * 3600_000 && !force) continue;
          const inv = await api.player(f.tag);
          if (!still()) return '';
          p = setFriendInv(loadParty(), f.tag, inv);
          setParty(p);
        }
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    },
    [myTag, setParty],
  );
  // Automatic: when the app opens, and every few minutes while it is open.
  useEffect(() => {
    if (!myTag) return;
    void refreshParty();
    const id = setInterval(() => !document.hidden && void refreshParty(), 5 * 60_000);
    return () => clearInterval(id);
  }, [myTag, refreshParty]);
  // The app's page and the window over the game share one collection.
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === 'draftlab.inventory') setInventoryState(loadInventory());
      if (e.key === 'draftlab.party') setPartyState(loadParty());
      if (e.key === 'draftlab.accounts') setAccounts(loadAccounts());
    };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, []);

  const value = useMemo<Ctx>(() => {
    const byKey = new Map(roster.map((b) => [b.key, b]));
    const setInventory = (i: Inventory | null) => {
      // Another account brings its own friends (or none yet), never the last account's.
      if (i?.tag && i.tag !== inventory?.tag) {
        const p = loadAccounts().find((a) => a.inv.tag === i.tag)?.party ?? EMPTY_PARTY;
        saveParty(p);
        setPartyState(p);
      }
      saveInventory(i);
      setInventoryState(i);
    };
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
      setInventory,
      reload,
      name: (k) => brawlerName(byKey.get(k), k),
      modeName: (mode) => (mode ? (modes[mode] ? t(modes[mode].ko, modes[mode].en) : mode) : t('모드 미지정', 'No mode')),
      mapName: (map) => (map ? gameName(map) : t('맵 미지정', 'No map')),
      party,
      setParty,
      refreshParty,
      accounts,
      switchAccount: (tag) => {
        const a = loadAccounts().find((x) => x.inv.tag === tag);
        if (!a) return;
        saveTag(tag);
        setInventory(a.inv);
      },
      forgetAccount: (tag) => {
        forgetAccount(tag);
        setAccounts(loadAccounts());
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster, maps, modes, mains, inventory, reload, names, party, setParty, refreshParty, accounts]);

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
