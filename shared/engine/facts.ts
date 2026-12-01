/** What the engine knows about brawlers beyond match counts. Filled in by whoever runs it (PC server, web page, phone app). */
export interface Abilities {
  sp: string[];
  gadget: string[];
  gear: string[];
  hyper: string[];
}
/** 'brawlup-modes' = the pages again, but only when they cover everyone (a partial set would skew the comparison). */
export type SiteSource = 'brawlup-tier' | 'brawlup-page' | 'brawlup-modes' | 'brawlstats-tier';
export interface FactSource {
  site(source: SiteSource): Map<string, any>;
  abilities(key: string): Abilities;
}
const NONE: Abilities = { sp: [], gadget: [], gear: [], hyper: [] };
let source: FactSource = { site: () => new Map(), abilities: () => NONE };
export const provideFacts = (s: FactSource) => {
  source = s;
};
export const siteFacts = (s: SiteSource) => source.site(s);
export const getAbilities = (key: string) => source.abilities(key);
