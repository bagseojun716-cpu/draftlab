import type { ProStats } from '../meta/pro.ts';
import type { MetaModel } from './model.ts';

/** What the engine knows about brawlers beyond match counts. Filled in by whoever runs it (PC server, web page, phone app). */
export interface Abilities {
  sp: string[];
  gadget: string[];
  gear: string[];
  hyper: string[];
}
/**
 * 'brawlup-modes' = the pages again, but only when they cover everyone (a partial set would skew the comparison).
 * 'brawlplanet-map' = map name → ranked table of that map (PlanetMap with roster keys), for the maps drafted on.
 */
export type SiteSource = 'brawlup-tier' | 'brawlup-page' | 'brawlup-modes' | 'brawlstats-tier' | 'brawlplanet-map';
export interface FactSource {
  site(source: SiteSource): Map<string, any>;
  abilities(key: string): Abilities;
  /** Does the game have buffies for this brawler? */
  buffies(key: string): boolean;
  /** Picks and bans at top-tier tournaments, when they have been collected. */
  pro?(): ProStats | null;
  /** The brawlers ranked lends to everybody this season (keys). */
  free?(): string[];
  /** The model of Masters-and-up ranked games only, once those totals exist. */
  top?(): MetaModel | null;
}
const NONE: Abilities = { sp: [], gadget: [], gear: [], hyper: [] };
let source: FactSource = { site: () => new Map(), abilities: () => NONE, buffies: () => false };
export const provideFacts = (s: FactSource) => {
  source = s;
};
export const siteFacts = (s: SiteSource) => source.site(s);
export const getAbilities = (key: string) => source.abilities(key);
export const hasBuffies = (key: string) => source.buffies(key);
export const freeBrawlers = (): string[] => source.free?.() ?? [];
export const proFacts = (): ProStats | null => source.pro?.() ?? null;
export const topFacts = (): MetaModel | null => source.top?.() ?? null;
