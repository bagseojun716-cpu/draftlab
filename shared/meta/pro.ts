/**
 * Picks and bans from high-level tournaments (Brawl Stars Championship Monthly Finals, World Finals and other
 * top-tier events), read from LiquipediaDB. Liquipedia content is CC-BY-SA 3.0: the source is named wherever
 * these numbers are shown. Only facts are kept per game (map, picks, bans, winner) and only totals are published.
 */

/** One game of one match, as kept between runs. */
export interface ProGame {
  /** match2id + game number */
  id: string;
  date: string;
  tier: number;
  event: string;
  map: string | null;
  mode: string | null;
  picks: [string[], string[]];
  bans: [string[], string[]];
  /** 1 or 2; 0 when unknown */
  winner: 0 | 1 | 2;
}

/** What goes into the published bundle: counts over the last months, no games. */
export interface ProStats {
  made: number;
  from: string;
  to: string;
  games: number;
  events: number;
  /** brawler -> [games picked, games won] */
  pick: Record<string, [number, number]>;
  /** brawler -> games banned */
  ban: Record<string, number>;
  /** map -> brawler -> games picked */
  map: Record<string, Record<string, number>>;
}

const squash = (s: string) =>
  s
    .toUpperCase()
    .replace(/&/g, '')
    .replace(/[^A-Z0-9]/g, '');
const ALIAS: Record<string, string> = { COLONELRUFFS: 'RUFFS', COLRUFFS: 'RUFFS', LARRY: 'LARRY & LAWRIE', LARRYLAWRIE: 'LARRY & LAWRIE', MRP: 'MR. P' };

/** Brawler names as Liquipedia writes them ("Mr. P", "8-Bit", "Colonel Ruffs") -> our keys. */
export function brawlerKeys(keys: string[]): (name: unknown) => string | null {
  const by = new Map(keys.map((k) => [squash(k), k]));
  return (name) => {
    if (typeof name !== 'string' || !name.trim()) return null;
    const s = squash(name);
    return by.get(s) ?? (ALIAS[s] && by.has(squash(ALIAS[s])) ? ALIAS[s] : null);
  };
}

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === 'object' ? (x as Obj) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
const who = (p: unknown): unknown => {
  const o = obj(p);
  return o.brawler ?? o.character ?? o.champion ?? o.hero;
};

/**
 * The games of one LiquipediaDB match. The schema is read loosely: picks may sit in the game's opponents,
 * in its participants ("1_2": {brawler}) or in extradata (t1c1, team1brawler1, t1b1 …).
 */
export function gamesOf(match: unknown, toKey: (name: unknown) => string | null): ProGame[] {
  const m = obj(match);
  const id = String(m.match2id ?? m.objectname ?? m.pagename ?? '');
  const date = String(m.date ?? '').slice(0, 10);
  const tier = Number(m.liquipediatier) || 0;
  const event = String(m.tournament ?? m.parent ?? m.pagename ?? '');
  const out: ProGame[] = [];
  arr(m.match2games).forEach((g, gi) => {
    const game = obj(g);
    const picks: [string[], string[]] = [[], []];
    const bans: [string[], string[]] = [[], []];
    const add = (list: [string[], string[]], side: number, name: unknown) => {
      const k = toKey(name);
      if (k && (side === 0 || side === 1) && !list[side].includes(k)) list[side].push(k);
    };
    arr(game.opponents).forEach((o, side) => arr(obj(o).players).forEach((p) => add(picks, side, who(p))));
    for (const [slot, p] of Object.entries(obj(game.participants))) add(picks, Number(slot.split('_')[0]) - 1, who(p));
    const extra = obj(game.extradata);
    for (const [key, v] of Object.entries(extra)) {
      const pick = /^t(?:eam)?([12])(?:c|p|h|brawler|pick|character|champion|hero)(\d+)$/i.exec(key);
      const ban = /^t(?:eam)?([12])b(?:an)?(\d+)$/i.exec(key);
      if (pick) add(picks, Number(pick[1]) - 1, v);
      else if (ban) add(bans, Number(ban[1]) - 1, v);
    }
    if (picks[0].length === 0 && picks[1].length === 0) return;
    const w = Number(game.winner);
    out.push({
      id: `${id}#${gi + 1}`,
      date: String(game.date ?? date).slice(0, 10) || date,
      tier,
      event,
      map: typeof game.map === 'string' && game.map ? game.map : null,
      mode: typeof (game.mode ?? extra.mode) === 'string' ? String(game.mode ?? extra.mode) : null,
      picks,
      bans,
      winner: w === 1 || w === 2 ? w : 0,
    });
  });
  return out;
}

/** Totals over the games played since `from` (YYYY-MM-DD). */
export function proStats(games: ProGame[], from: string, now = Date.now()): ProStats {
  const recent = games.filter((g) => g.date >= from);
  const pick: ProStats['pick'] = {};
  const ban: ProStats['ban'] = {};
  const map: ProStats['map'] = {};
  for (const g of recent) {
    g.picks.forEach((team, side) => {
      for (const k of team) {
        const p = (pick[k] ??= [0, 0]);
        p[0]++;
        if (g.winner === side + 1) p[1]++;
        if (g.map) {
          const m = (map[g.map] ??= {});
          m[k] = (m[k] ?? 0) + 1;
        }
      }
    });
    for (const k of new Set(g.bans.flat())) ban[k] = (ban[k] ?? 0) + 1;
  }
  const dates = recent.map((g) => g.date).sort();
  return { made: now, from, to: dates[dates.length - 1] ?? from, games: recent.length, events: new Set(recent.map((g) => g.event)).size, pick, ban, map };
}

export function isProStats(x: unknown): x is ProStats {
  const p = x as ProStats;
  return !!p && typeof p.games === 'number' && typeof p.pick === 'object' && typeof p.ban === 'object';
}
