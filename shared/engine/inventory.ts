/**
 * What one player owns (official API, /players/{tag}) and how ready each brawler is for a ranked match.
 * The point values are DraftLab's own judgement: no match data says what a missing gear costs.
 */
import { t } from '../i18n.ts';
import { freeBrawlers, getAbilities, hasBuffies } from './facts.ts';

export interface OwnedBrawler {
  power: number;
  sp: string[];
  gadget: string[];
  gear: string[];
  hyper: boolean;
  /** Upgrades for the gadgets, star powers and hypercharge; only some brawlers have them in the game. */
  buffies: { gadget: boolean; sp: boolean; hyper: boolean };
  trophies: number;
  /** Not the player's own: lent by ranked this season. */
  lent?: true;
}
/** The player's profile as the game shows it; absent when the collection was marked by hand. */
export interface Profile {
  trophies: number;
  best: number;
  level: number;
  icon: number | null;
  club: string | null;
  wins3v3: number;
  winsSolo: number;
  winsDuo: number;
}
export interface Inventory {
  tag: string;
  name: string;
  /** When it was read. */
  t: number;
  brawlers: Record<string, OwnedBrawler>;
  profile?: Profile;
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
  /** Lent to everybody by ranked this season. */
  lent?: true;
}

const TAG = /^[0289PYLQGRJCUV]{3,15}$/;
/** "#2pp…" as typed by people -> "2PP…", or null when it cannot be a tag. (The letter O does not occur; people mean 0.) */
export function cleanTag(s: string): string | null {
  const c = s.trim().toUpperCase().replace(/^#/, '').replace(/O/g, '0');
  return TAG.test(c) ? c : null;
}

const names = (xs: unknown): string[] => (Array.isArray(xs) ? xs.map((x) => String((x as { name?: unknown })?.name ?? '').toUpperCase()).filter(Boolean) : []);

/** Keeps only what the advice needs from the API's answer. */
export function parsePlayer(json: unknown): Inventory {
  const p = json as { tag?: string; name?: string; brawlers?: any[]; [k: string]: any };
  if (!p || typeof p.tag !== 'string' || !Array.isArray(p.brawlers)) throw new Error(t('플레이어 정보를 읽지 못했어요.', 'Could not read the player.'));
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
  const n = (x: unknown) => Number(x) || 0;
  const profile: Profile = {
    trophies: n(p.trophies),
    best: n(p.highestTrophies),
    level: n(p.expLevel),
    icon: Number(p.icon?.id) || null,
    club: typeof p.club?.name === 'string' && p.club.name ? p.club.name : null,
    wins3v3: n(p['3vs3Victories']),
    winsSolo: n(p.soloVictories),
    winsDuo: n(p.duoVictories),
  };
  return { tag: p.tag.replace(/^#/, ''), name: String(p.name ?? ''), t: Date.now(), brawlers, profile };
}

/** Is the brawler ranked lends this season better than the player's own one? */
export function lent(inv: Inventory, key: string): boolean {
  if (!freeBrawlers().includes(key)) return false;
  const o = inv.brawlers[key];
  const ab = getAbilities(key);
  const has = (mine: string[], all: string[], n = 1) => mine.filter((x) => all.includes(x)).length >= Math.min(n, all.length);
  return !(o && o.power >= 11 && has(o.sp, ab.sp) && has(o.gadget, ab.gadget) && has(o.gear, ab.gear, 2));
}
/**
 * What the player can use in ranked: their own brawlers, and this season's lent ones at full strength where their own
 * is missing, below power 11 or without its parts. Only for advice about a match; what to raise next goes by what is really owned.
 */
export function lend(inv: Inventory): Inventory {
  const brawlers = { ...inv.brawlers };
  for (const k of freeBrawlers()) {
    if (!lent(inv, k)) continue;
    const ab = getAbilities(k);
    brawlers[k] = { power: 11, sp: [...ab.sp], gadget: [...ab.gadget], gear: [...ab.gear], hyper: ab.hyper.length > 0, buffies: { gadget: true, sp: true, hyper: true }, trophies: brawlers[k]?.trophies ?? 0, lent: true };
  }
  return { ...inv, brawlers };
}

/** The loadout the advice would choose if everything were owned. */
export interface Wanted {
  sp?: string;
  gadget?: string;
  gears: string[];
}

export function readiness(inv: Inventory, key: string, want?: Wanted): Readiness {
  const o = inv.brawlers[key];
  if (!o) return { owned: false, percent: 0, delta: 0, missing: [t('미보유', 'Not owned')], familiar: 0 };
  const ab = getAbilities(key);
  const missing: [number, string][] = [];
  // What this brawler could have, and what the player has of it.
  let have = Math.min(11, o.power);
  let all = 11;
  const count = (n: number, of: number) => {
    have += n;
    all += of;
  };
  if (o.power < 11) missing.push([Math.min(14, (11 - o.power) * 4), t(`파워 ${o.power}`, `Power ${o.power}`)]);

  const kind = (owned: string[], possible: string[], wanted: string | undefined, none: string, notWanted: string) => {
    if (!possible.length) return;
    const mine = owned.filter((x) => possible.includes(x));
    count(mine.length * 2, possible.length * 2);
    if (!mine.length) missing.push([6, none]);
    else if (wanted && !mine.includes(wanted)) missing.push([2.5, notWanted]);
  };
  kind(o.sp, ab.sp, want?.sp, t('스타파워 없음', 'No star power'), t('추천 스타파워 없음', 'Not the recommended star power'));
  kind(o.gadget, ab.gadget, want?.gadget, t('가젯 없음', 'No gadget'), t('추천 가젯 없음', 'Not the recommended gadget'));

  if (ab.hyper.length) {
    count(o.hyper ? 3 : 0, 3);
    if (!o.hyper) missing.push([4, t('하이퍼차지 없음', 'No hypercharge')]);
  }
  if (hasBuffies(key)) {
    const b = o.buffies;
    count((Number(b.gadget) + Number(b.sp) + Number(b.hyper)) * 2, 6);
    const lost = [!b.gadget && t('가젯', 'gadget'), !b.sp && t('스타파워', 'star power'), !b.hyper && t('하이퍼차지', 'hypercharge')].filter((x): x is string => !!x);
    // A buffie for a hypercharge that is not owned is no further loss.
    const cost = (b.gadget ? 0 : 2) + (b.sp ? 0 : 2) + (b.hyper || !o.hyper ? 0 : 2);
    if (lost.length) missing.push([cost, lost.length === 3 ? t('버피 없음', 'No buffies') : t(`${lost.join('·')} 버피 없음`, `No ${lost.join(t('·', ' or '))} buffie`)]);
  }
  const gears = want?.gears ?? [];
  const noGear = gears.filter((g) => !o.gear.includes(g)).length;
  count(Math.min(2, o.gear.length), 2);
  if (o.gear.length === 0) missing.push([3, t('기어 없음', 'No gears')]);
  else if (noGear) missing.push([noGear, noGear === 1 ? t('추천 기어 1개 없음', 'One recommended gear missing') : t('추천 기어 없음', 'Recommended gears missing')]);

  const trophies = Object.values(inv.brawlers).map((b) => b.trophies).sort((a, b) => b - a);
  const rank = trophies.findIndex((x) => x <= o.trophies) / (trophies.length || 1);
  const familiar = o.trophies > 0 && trophies.length >= 20 ? (rank < 0.1 ? 2 : rank < 0.3 ? 1 : 0) : 0;
  const cost = Math.min(30, missing.reduce((s, [c]) => s + c, 0));
  return {
    owned: true,
    ...(o.lent ? { lent: true as const } : {}),
    percent: Math.round((100 * have) / all),
    delta: Math.round((familiar - cost) * 10) / 10,
    missing: missing.sort((a, b) => b[0] - a[0]).map(([, text]) => text),
    familiar,
  };
}
