/** The player's own collection, kept on this device only. */
import type { Inventory, OwnedBrawler } from '../../../shared/engine/inventory.ts';

const KEY = 'draftlab.inventory';
const TAG_KEY = 'draftlab.tag';

export function loadInventory(): Inventory | null {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Inventory | null;
    return x && typeof x.brawlers === 'object' ? x : null;
  } catch {
    return null;
  }
}
export function saveInventory(inv: Inventory | null) {
  if (inv) localStorage.setItem(KEY, JSON.stringify(inv));
  else localStorage.removeItem(KEY);
}
export const loadTag = () => localStorage.getItem(TAG_KEY) ?? '';
export const saveTag = (tag: string) => localStorage.setItem(TAG_KEY, tag);

/** A brawler with everything, for people who mark their collection by hand. */
export const complete = (ab: { sp: string[]; gadget: string[]; gear: string[]; hyper: string[] }): OwnedBrawler => ({
  power: 11,
  sp: [...ab.sp],
  gadget: [...ab.gadget],
  gear: [...ab.gear],
  hyper: ab.hyper.length > 0,
  buffies: { gadget: true, sp: true, hyper: true },
  trophies: 0,
});
