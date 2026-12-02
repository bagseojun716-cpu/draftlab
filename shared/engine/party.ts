/**
 * Friends the player queues with. The official API has no friends list, but every battle in the battle
 * log names the players on each team: whoever was on the player's team in a team ranked game was a
 * friend in the same party (solo ranked teammates are strangers and are left out).
 */

export interface Mate {
  tag: string;
  name: string;
  /** Games on the player's team among the recent battles, and how many of them were team ranked. */
  games: number;
  teamRanked: number;
  wins: number;
  /** When they last played together. */
  last: number;
}
export interface Mates {
  mates: Mate[];
  /** Teammates of the latest team ranked game when it ended a short while ago: most likely still in the party. */
  party: string[];
  /** When the latest team ranked game was played. */
  partyAt: number | null;
}

/** "20261202T085229.000Z" -> ms */
export function battleTime(s: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(s ?? '');
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0;
}
const clean = (tag: unknown) => String(tag ?? '').toUpperCase().replace(/^#/, '');

/** A party is taken to still be together for this long after a team ranked game. */
export const PARTY_MS = 40 * 60_000;

export function matesFromBattles(json: unknown, myTag: string, now = Date.now()): Mates {
  const me = clean(myTag);
  const items = ((json as { items?: unknown[] })?.items ?? []) as {
    battleTime?: string;
    battle?: { type?: string; result?: string; teams?: { tag?: string; name?: string }[][] };
  }[];
  const by = new Map<string, Mate>();
  let partyAt: number | null = null;
  let party: string[] = [];
  for (const it of items) {
    const teams = it.battle?.teams;
    if (!Array.isArray(teams)) continue;
    const mine = teams.find((tm) => Array.isArray(tm) && tm.some((p) => clean(p?.tag) === me));
    if (!mine) continue;
    const type = it.battle?.type ?? '';
    if (type === 'soloRanked') continue;
    const at = battleTime(it.battleTime ?? '');
    const team = type === 'teamRanked';
    const others = mine.filter((p) => clean(p?.tag) && clean(p?.tag) !== me);
    for (const p of others) {
      const tag = clean(p.tag);
      const m = by.get(tag) ?? { tag, name: String(p.name ?? ''), games: 0, teamRanked: 0, wins: 0, last: 0 };
      m.games++;
      if (team) m.teamRanked++;
      if (it.battle?.result === 'victory') m.wins++;
      if (at > m.last) {
        m.last = at;
        if (p.name) m.name = String(p.name);
      }
      by.set(tag, m);
    }
    if (team && at > (partyAt ?? 0)) {
      partyAt = at;
      party = others.map((p) => clean(p.tag));
    }
  }
  // Outside team ranked, a stranger can be on the same team once; a friend comes back.
  const mates = [...by.values()].filter((m) => m.teamRanked > 0 || m.games >= 2).sort((a, b) => b.teamRanked - a.teamRanked || b.games - a.games || b.last - a.last);
  return { mates, party: partyAt !== null && now - partyAt <= PARTY_MS ? party : [], partyAt };
}
