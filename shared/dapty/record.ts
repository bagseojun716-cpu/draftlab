/**
 * The player's own recent games, read from the battle log (the official API keeps only the last 25). Each reading adds
 * the games not seen yet, so the record grows on the player's device while the app is used.
 */
import { battleTime } from '../engine/party.ts';

export interface PlayedGame {
  t: number;
  /** soloRanked, teamRanked or ranked (trophies) … as the API names them. */
  type: string;
  mode: string;
  map: string;
  brawler: string;
  /** 1 won, 0 drawn, -1 lost. */
  win: 1 | 0 | -1;
  /** Trophies won or lost; 0 when the game has none. */
  change: number;
}
export const MAX_GAMES = 600;
export const isRanked = (g: PlayedGame) => g.type === 'soloRanked' || g.type === 'teamRanked';

const clean = (tag: unknown) => String(tag ?? '').toUpperCase().replace(/^#/, '');

export function gamesFromBattles(json: unknown, myTag: string): PlayedGame[] {
  const me = clean(myTag);
  const items = ((json as { items?: unknown[] })?.items ?? []) as {
    battleTime?: string;
    event?: { mode?: string; map?: string | null };
    battle?: {
      mode?: string;
      type?: string;
      result?: string;
      trophyChange?: number;
      teams?: { tag?: string; brawler?: { name?: string } }[][];
      players?: { tag?: string; brawler?: { name?: string } }[];
    };
  }[];
  const out: PlayedGame[] = [];
  for (const it of items) {
    const b = it.battle;
    const t = battleTime(it.battleTime ?? '');
    if (!b || !t || b.type === 'friendly') continue;
    const mine = [...(Array.isArray(b.teams) ? b.teams.flat() : []), ...(Array.isArray(b.players) ? b.players : [])].find((p) => clean(p?.tag) === me);
    const brawler = mine?.brawler?.name?.toUpperCase();
    if (!brawler) continue;
    const change = Number(b.trophyChange) || 0;
    // Showdown has places instead of a result: trophies gained or lost say how it went.
    const win = b.result === 'victory' ? 1 : b.result === 'defeat' ? -1 : b.result === 'draw' ? 0 : change ? (Math.sign(change) as 1 | -1) : null;
    if (win === null) continue;
    out.push({ t, type: b.type ?? '', mode: it.event?.mode || b.mode || '', map: it.event?.map ?? '', brawler, win, change });
  }
  return out;
}

/** Newest first, each game once. */
export function mergeGames(old: PlayedGame[], fresh: PlayedGame[]): PlayedGame[] {
  const by = new Map([...old, ...fresh].map((g) => [`${g.t}|${g.brawler}`, g]));
  return [...by.values()].sort((a, b) => b.t - a.t).slice(0, MAX_GAMES);
}

export interface Tally {
  games: number;
  wins: number;
  /** Wins among the games that were won or lost. */
  rate: number;
}
export function tally(games: PlayedGame[]): Tally {
  const wins = games.filter((g) => g.win === 1).length;
  const lost = games.filter((g) => g.win === -1).length;
  return { games: games.length, wins, rate: wins + lost ? wins / (wins + lost) : 0 };
}
export function tallyBy(games: PlayedGame[], key: (g: PlayedGame) => string): Map<string, Tally> {
  const groups = new Map<string, PlayedGame[]>();
  for (const g of games) groups.set(key(g), [...(groups.get(key(g)) ?? []), g]);
  return new Map([...groups].map(([k, gs]) => [k, tally(gs)]));
}
/** A win rate pulled towards 50% while the games are few, so three lucky wins do not rank first. */
export const settled = (x: Tally) => (x.wins + 4) / (x.games + 8);
