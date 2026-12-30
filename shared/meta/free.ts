/**
 * The brawlers ranked lends to everybody at full strength. There are six and they change with every ranked season.
 * The official API does not list them, but it shows them: ranked takes power 11 only, so a player who used a brawler
 * there without having it at power 11 was lent it. The collector looks for that and publishes the list it finds.
 */
export interface Free {
  /** Brawler keys; fewer than six while a new season is still being read. */
  keys: string[];
  /** First known moment of this season's list. */
  from: number;
  /** Last ranked game in which somebody was seen using a lent brawler. */
  seen: number;
}
/** One player seen in ranked with a brawler they do not have at power 11. `who` only tells players apart; it is not kept. */
export interface Sighting {
  key: string;
  ts: number;
  who: string;
}

export const FREE_COUNT = 6;
const DAY = 86400_000;
/** The last two ranked seasons ran four weeks each (November 19 to December 17, and on to mid-January). */
const SEASON = 28 * DAY;

/** The season of December 17, 2026: named in the season's news and checked against the official API on December 29. */
export const FREE_SEED: Free = { keys: ['CLANCY', 'DRACO', 'EDGAR', 'JANET', 'PAM', 'SANDY'], from: Date.UTC(2026, 11, 17, 10), seen: Date.UTC(2026, 11, 29) };

export function isFree(x: unknown): x is Free {
  const f = x as Free;
  return !!f && Array.isArray(f.keys) && f.keys.length > 0 && f.keys.length <= FREE_COUNT && f.keys.every((k) => typeof k === 'string') && Number.isFinite(f.from) && Number.isFinite(f.seen);
}

/** The list while it can be trusted: for a season's length, longer only if it was seen in use in the last two days. */
export const freeAt = (f: Free | null | undefined, now = Date.now()): string[] => (f && now < Math.max(f.from + SEASON, f.seen + 2 * DAY) ? f.keys : []);

/** Two lists kept in different places: the later season wins, and two halves of the same season are put together. */
export function newerFree(...lists: unknown[]): Free | null {
  let best: Free | null = null;
  for (const x of lists) {
    if (!isFree(x)) continue;
    if (!best) best = x;
    else if (Math.abs(x.from - best.from) > SEASON / 2) best = x.from > best.from ? x : best;
    else {
      const keys = [...new Set([...best.keys, ...x.keys])].sort();
      const last: Free = x.seen > best.seen ? x : best;
      best = keys.length > FREE_COUNT ? last : { keys, from: Math.min(x.from, best.from), seen: last.seen };
    }
  }
  return best;
}

/** Works new sightings into the list. A brawler outside a complete list means that a new season has begun. */
export function updateFree(prev: Free, all: Sighting[]): Free {
  const sightings = all.filter((s) => s.ts >= prev.from);
  const strange = sightings.filter((s) => !prev.keys.includes(s.key));
  const late = strange.filter((s) => s.ts > prev.from + (SEASON * 3) / 4);
  const open = prev.keys.length < FREE_COUNT && !late.length;
  // One odd answer must not throw a good list away: a new season needs two players.
  const fresh = open ? strange : late.length ? late : strange;
  const turned = !open && new Set(fresh.map((s) => s.who)).size >= 2;
  const from = turned ? Math.min(...fresh.map((s) => s.ts)) : prev.from;
  const counted = new Map<string, number>();
  for (const s of turned ? sightings.filter((x) => x.ts >= from) : open ? strange : []) counted.set(s.key, (counted.get(s.key) ?? 0) + 1);
  const found = [...counted].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const keys = [...(turned ? [] : prev.keys), ...found].slice(0, FREE_COUNT).sort();
  const seen = Math.max(turned ? from : prev.seen, ...sightings.filter((s) => keys.includes(s.key)).map((s) => s.ts));
  return { keys, from, seen };
}
