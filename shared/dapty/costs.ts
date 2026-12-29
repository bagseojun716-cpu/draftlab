/**
 * What growing a brawler costs, in coins and power points. Checked on 2026-12-27: the level table and the prices agree
 * between Supercell's own notes (levels 9 to 11) and guides updated in December 2026. The game changes these now and
 * then, so everything that states a price comes from here.
 */
import { t } from '../i18n.ts';

/** [coins, power points] for the step up to each level. */
export const LEVEL_UP: Record<number, [number, number]> = {
  2: [20, 20], 3: [35, 30], 4: [75, 50], 5: [140, 80], 6: [290, 130], 7: [480, 210], 8: [800, 340], 9: [1250, 550], 10: [1875, 890], 11: [2800, 1440],
};
export const PRICE = { gadget: 1000, sp: 2000, gear: 1000, hyper: 5000 } as const;
/** One pull at the buffie machine; which buffie comes out is luck. */
export const BUFFIE_PULL = { coins: 1000, pp: 2000 } as const;
/** The power level each part can be used from. */
export const UNLOCK = { gadget: 7, gear: 8, sp: 9, hyper: 11 } as const;
export const MAX_POWER = 11;

/** Ranked, since the update of November 2026 (official notes). */
export const RANKED = {
  /** Trophies that open ranked. */
  trophies: 5000,
  /** Power-11 brawlers asked for in Diamond and Mythic. */
  brawlers: 12,
  /** Maxed brawlers lent to everybody each season. */
  free: 6,
} as const;
/** A brawler reaches its first prestige at this many trophies. */
export const PRESTIGE = 1000;

export function levelCost(from: number, to = MAX_POWER): { coins: number; pp: number } {
  let coins = 0;
  let pp = 0;
  for (let l = Math.max(1, from) + 1; l <= to; l++) {
    coins += LEVEL_UP[l]?.[0] ?? 0;
    pp += LEVEL_UP[l]?.[1] ?? 0;
  }
  return { coins, pp };
}

const n = (x: number) => x.toLocaleString('en-US');
/** "2,800코인 + 1,440 파워 포인트" */
export function money(c: { coins: number; pp: number }): string {
  const parts = [c.coins > 0 && t(`${n(c.coins)}코인`, `${n(c.coins)} coins`), c.pp > 0 && t(`${n(c.pp)} 파워 포인트`, `${n(c.pp)} power points`)].filter(Boolean);
  return parts.join(' + ') || t('0코인', '0 coins');
}
