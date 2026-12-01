/**
 * What one player owns (official API, /players/{tag}) and how ready each brawler is for a ranked match.
 * The point values are DraftLab's own judgement: no match data says what a missing gear costs.
 */
import { getAbilities, hasBuffies } from './facts.ts';

export interface OwnedBrawler {
  power: number;
  sp: string[];
  gadget: string[];
  gear: string[];
  hyper: boolean;
  /** Upgrades for the gadgets, star powers and hypercharge; only some brawlers have them in the game. */
  buffies: { gadget: boolean; sp: boolean; hyper: boolean };
  trophies: number;
}
export interface Inventory {
  tag: string;
  name: string;
  /** When it was read. */
  t: number;
  brawlers: Record<string, OwnedBrawler>;
}

export interface Readiness {
  owned: boolean;
  /** 0..100, how much of what the game offers for this brawler the player has. */
  percent: number;
  /** Points added to (mostly taken from) the pick score. */
  delta: number;
  /** In plain words, most important first. */
  missing: string[];
  /** +1 / +2 when it is one of the player's most played brawlers. */
  familiar: number;
}

const TAG = /^[0289PYLQGRJCUV]{3,15}$/;
/** "#2pp…" as typed by people -> "2PP…", or null when it cannot be a tag. (The letter O does not occur; people mean 0.) */
export function cleanTag(s: string): string | null {
  const t = s.trim().toUpperCase().replace(/^#/, '').replace(/O/g, '0');
  return TAG.test(t) ? t : null;
}

const names = (xs: unknown): string[] => (Array.isArray(xs) ? xs.map((x) => String((x as { name?: unknown })?.name ?? '').toUpperCase()).filter(Boolean) : []);

/** Keeps only what the advice needs from the API's answer. */
export function parsePlayer(json: unknown): Inventory {
  const p = json as { tag?: string; name?: string; brawlers?: any[] };
  if (!p || typeof p.tag !== 'string' || !Array.isArray(p.brawlers)) throw new Error('플레이어 정보를 읽지 못했어요.');
  const brawlers: Inventory['brawlers'] = {};
  for (const b of p.brawlers) {
    if (typeof b?.name !== 'string') continue;
    brawlers[b.name.toUpperCase()] = {
      power: Number(b.power) || 1,
      sp: names(b.starPowers),
      gadget: names(b.gadgets),
      gear: names(b.gears),
      hyper: Array.isArray(b.hyperCharges) && b.hyperCharges.length > 0,
      buffies: { gadget: !!b.buffies?.gadget, sp: !!b.buffies?.starPower, hyper: !!b.buffies?.hyperCharge },
      trophies: Number(b.trophies) || 0,
    };
  }
  return { tag: p.tag.replace(/^#/, ''), name: String(p.name ?? ''), t: Date.now(), brawlers };
}

/** The loadout the advice would choose if everything were owned. */
export interface Wanted {
  sp?: string;
  gadget?: string;
  gears: string[];
}

export function readiness(inv: Inventory, key: string, want?: Wanted): Readiness {
  const o = inv.brawlers[key];
  if (!o) return { owned: false, percent: 0, delta: 0, missing: ['미보유'], familiar: 0 };
  const ab = getAbilities(key);
  const missing: [number, string][] = [];
  // What this brawler could have, and what the player has of it.
  let have = Math.min(11, o.power);
  let all = 11;
  const count = (n: number, of: number) => {
    have += n;
    all += of;
  };
  if (o.power < 11) missing.push([Math.min(14, (11 - o.power) * 4), `파워 ${o.power}`]);

  const kind = (owned: string[], possible: string[], wanted: string | undefined, word: string) => {
    if (!possible.length) return;
    const mine = owned.filter((x) => possible.includes(x));
    count(mine.length * 2, possible.length * 2);
    if (!mine.length) missing.push([6, `${word} 없음`]);
    else if (wanted && !mine.includes(wanted)) missing.push([2.5, `추천 ${word} 없음`]);
  };
  kind(o.sp, ab.sp, want?.sp, '스타파워');
  kind(o.gadget, ab.gadget, want?.gadget, '가젯');

  if (ab.hyper.length) {
    count(o.hyper ? 3 : 0, 3);
    if (!o.hyper) missing.push([4, '하이퍼차지 없음']);
  }
  if (hasBuffies(key)) {
    const b = o.buffies;
    count((Number(b.gadget) + Number(b.sp) + Number(b.hyper)) * 2, 6);
    const lost = [!b.gadget && '가젯', !b.sp && '스타파워', !b.hyper && '하이퍼차지'].filter((x): x is string => !!x);
    // A buffie for a hypercharge that is not owned is no further loss.
    const cost = (b.gadget ? 0 : 2) + (b.sp ? 0 : 2) + (b.hyper || !o.hyper ? 0 : 2);
    if (lost.length) missing.push([cost, lost.length === 3 ? '버피 없음' : `${lost.join('·')} 버피 없음`]);
  }
  const gears = want?.gears ?? [];
  const noGear = gears.filter((g) => !o.gear.includes(g)).length;
  count(Math.min(2, o.gear.length), 2);
  if (o.gear.length === 0) missing.push([3, '기어 없음']);
  else if (noGear) missing.push([noGear, noGear === 1 ? '추천 기어 1개 없음' : '추천 기어 없음']);

  const trophies = Object.values(inv.brawlers).map((b) => b.trophies).sort((a, b) => b - a);
  const rank = trophies.findIndex((t) => t <= o.trophies) / (trophies.length || 1);
  const familiar = o.trophies > 0 && trophies.length >= 20 ? (rank < 0.1 ? 2 : rank < 0.3 ? 1 : 0) : 0;
  const cost = Math.min(30, missing.reduce((s, [c]) => s + c, 0));
  return {
    owned: true,
    percent: Math.round((100 * have) / all),
    delta: Math.round((familiar - cost) * 10) / 10,
    missing: missing.sort((a, b) => b[0] - a[0]).map(([, text]) => text),
    familiar,
  };
}
