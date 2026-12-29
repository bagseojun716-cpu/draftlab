/** What Dapty (댑티), the helper that talks about growing the player's account, is asked and answers. */
import type { Inventory } from '../engine/inventory.ts';
import type { Role } from '../types.ts';
import type { PlayedGame } from './record.ts';

/** What the talk is about, handed back with the next question so "그럼 카운터는?" still means the same brawler. */
export interface Topic {
  brawler?: string;
  map?: string;
  mode?: string;
}
export interface DaptyAsk {
  q: string;
  topic?: Topic | null;
  /** The player's own brawlers; null when they have not been loaded. */
  inventory: Inventory | null;
  /** Brawlers the player marked as liked. */
  mains: string[];
  /** The player's own recent games, kept on their device. */
  record: PlayedGame[];
}

export interface BrawlerRow {
  brawler: string;
  /** Beside the name: "파워 9 → 11". */
  title?: string;
  lines: string[];
  /** The figure that ranks the row. */
  value?: string;
}
export interface CostRow {
  label: string;
  coins: number;
  pp: number;
}
export type Block =
  | { kind: 'text'; text: string }
  /** The one sentence that answers the question. */
  | { kind: 'lead'; text: string }
  | { kind: 'stats'; items: { label: string; value: string; note?: string; focus?: boolean }[] }
  | { kind: 'brawlers'; head?: string; rows: BrawlerRow[] }
  | { kind: 'costs'; rows: CostRow[]; total: CostRow; note?: string }
  | { kind: 'link'; label: string; href: string }
  /** The AI's own words: paragraphs, "- " lists and **bold**. */
  | { kind: 'prose'; text: string }
  /** The brawlers the AI talked about, to look at one by one. */
  | { kind: 'faces'; brawlers: string[] };

export interface DaptyReply {
  blocks: Block[];
  /** Questions that follow on from this answer; pressing one asks it. */
  next: string[];
  topic: Topic | null;
}

export type Part = 'hyper' | 'buffie' | 'gear' | 'gadget' | 'sp';
export type Intent =
  | 'hello' | 'help' | 'thanks'
  | 'account' | 'next' | 'budget' | 'parts' | 'costs' | 'ranked' | 'trophies' | 'unlock' | 'record' | 'earn' | 'pick'
  | 'brawler' | 'cost' | 'loadout' | 'counter' | 'synergy' | 'maps' | 'compare' | 'versus'
  | 'unknown';
export interface Understood {
  intent: Intent;
  brawlers: string[];
  map: string | null;
  mode: string | null;
  role: Role | null;
  part: Part | null;
  coins: number | null;
  pp: number | null;
}
