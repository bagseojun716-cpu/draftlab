/** The part of a match the statistics need. */
export interface Played {
  mode: string;
  map: string;
  a: readonly string[];
  b: readonly string[];
  winner: 0 | 1;
}

/** games / wins counter */
export interface GW {
  g: number;
  w: number;
}

export interface Stats {
  matches: number;
  global: Map<string, GW>;
  byMode: Map<string, Map<string, GW>>;
  byMap: Map<string, Map<string, GW>>;
  modeMatches: Map<string, number>;
  mapMatches: Map<string, number>;
  mapMode: Map<string, string>;
  /** vs.get(a).get(b): games where a faced b, w = a's wins. */
  vs: Map<string, Map<string, GW>>;
  /** with.get(a).get(b): games where a and b were teammates, w = their wins. */
  with: Map<string, Map<string, GW>>;
}

const bump = (m: Map<string, GW>, k: string, win: boolean) => {
  let e = m.get(k);
  if (!e) m.set(k, (e = { g: 0, w: 0 }));
  e.g++;
  if (win) e.w++;
};
const sub = <V>(m: Map<string, V>, k: string, make: () => V): V => {
  let e = m.get(k);
  if (!e) m.set(k, (e = make()));
  return e;
};

export const emptyStats = (): Stats => ({
  matches: 0,
  global: new Map(),
  byMode: new Map(),
  byMap: new Map(),
  modeMatches: new Map(),
  mapMatches: new Map(),
  mapMode: new Map(),
  vs: new Map(),
  with: new Map(),
});

export const buildStats = (matches: Iterable<Played>): Stats => addMatches(emptyStats(), matches);

export function addMatches(s: Stats, matches: Iterable<Played>): Stats {
  for (const m of matches) addMatch(s, m);
  return s;
}

export function addMatch(s: Stats, m: Played): void {
  s.matches++;
  s.modeMatches.set(m.mode, (s.modeMatches.get(m.mode) ?? 0) + 1);
  s.mapMatches.set(m.map, (s.mapMatches.get(m.map) ?? 0) + 1);
  s.mapMode.set(m.map, m.mode);
  const modeM = sub(s.byMode, m.mode, () => new Map<string, GW>());
  const mapM = sub(s.byMap, m.map, () => new Map<string, GW>());
  const teams = [m.a, m.b];
  for (let t = 0; t < 2; t++) {
    const team = teams[t];
    const other = teams[1 - t];
    const won = m.winner === t;
    for (const b of team) {
      bump(s.global, b, won);
      bump(modeM, b, won);
      bump(mapM, b, won);
      const vsB = sub(s.vs, b, () => new Map<string, GW>());
      for (const e of other) bump(vsB, e, won);
      const withB = sub(s.with, b, () => new Map<string, GW>());
      for (const mate of team) if (mate !== b) bump(withB, mate, won);
    }
  }
}
