/**
 * Facts read by hand from the YouTube channel "SOMEONE" (섬원, @Someone_BS) on 2026-11-30.
 * Only facts (tiers, loadouts, matchups) are kept; no wording from the videos.
 * YouTube's robots.txt forbids automated fetching of feeds and transcripts, so this file is
 * updated by reading the newest videos again, not by a crawler.
 */
import { t } from '../i18n.ts';

export const SOMEONE_CHECKED = '2026-11-30';
/** Day of the tier list below. The meta moves with every season, so an older list no longer counts in the pick score. */
export const SOMEONE_TIERS_DATE = '2026-11-16';
const FRESH_DAYS = 21;
export const someoneFresh = (now = Date.now()): boolean => now - Date.parse(SOMEONE_TIERS_DATE) < FRESH_DAYS * 86400_000;
export const SOMEONE_VIDEOS = [
  { id: 'p-PPYojeMBo', date: '2026-11-30', about: '경쟁전 대처픽', en: 'Ranked counter picks' },
  { id: 'cG1l6WGXLi4', date: '2026-11-28', about: '미스터 P 강의', en: 'Mr. P guide' },
  { id: 'd_lkNZtsIuU', date: '2026-11-26', about: '월드 파이널 통계', en: 'World Finals statistics' },
  { id: 'A3ZnDAvMNoE', date: '2026-11-21', about: '스퀴크 강의', en: 'Squeak guide' },
  { id: '0km9JSBa1og', date: '2026-11-19', about: '멜로디 강의', en: 'Melodie guide' },
  { id: 'Blbw2avCOts', date: '2026-11-16', about: '56시즌 티어리스트', en: 'Season 56 tier list' },
  { id: '536ADTK5oeo', date: '2026-08-07', about: '세팅 질문 답변', en: 'Loadout questions answered' },
  { id: 'd-_7M5n1iD8', date: '2026-07-31', about: '브롤러 올 세팅', en: 'Loadouts for every brawler' },
];
/** The videos with their topic in the chosen language. */
export const someoneVideos = () => SOMEONE_VIDEOS.map((v) => ({ id: v.id, date: v.date, about: t(v.about, v.en) }));

/** Season 56 tier list chart (2026-11-16), best first inside each tier. Not yet rated: Thunder Frogs, Rey, Ruby. */
export const SOMEONE_TIERS: Record<number, string[]> = {
  1: ['LOU', 'MELODIE', 'AMBER', 'COLETTE', 'RICO', 'MR. P', 'CHESTER', 'MANDY', 'GALE'],
  2: ['BERRY', 'NORI', 'SIRIUS', 'MAX', 'VINCE', 'SQUEAK', 'EMZ', 'GUS', '8-BIT', 'ASH', 'LUMI', 'SPIKE', 'MINA'],
  3: [
    'BROCK', 'PIPER', 'ANGELO', 'PIERCE', 'NAJIA', 'MORTIS', 'STU', 'STARR NOVA', 'GRIFF', 'MAISIE', 'GENE', 'EDGAR', 'GRAY', 'BELLE', 'WILLOW',
    'LARRY & LAWRIE', 'GLOWY', 'BARLEY', 'HANK', 'EL PRIMO', 'COLT', 'PEARL', 'CARL', 'MOE', 'FINX', 'CHARLIE', 'COSMO', 'KAZE', 'SURGE', 'RUFFS',
    'BYRON', 'OTIS', 'SPROUT', 'LEON', 'PENNY', 'KIT', 'EVE', 'MEEPLE', 'CORDELIUS', 'KENJI', 'ALLI', 'JAE-YONG', 'ZIGGY', 'R-T',
  ],
  4: [
    'ROSA', 'GIGI', 'BUZZ', 'BOLT', 'JUJU', 'SHADE', 'DAMIAN', 'TRUNK', 'CHUCK', 'OLLIE', 'CROW', 'DRACO', 'LILY',
    'POCO', 'NITA', 'DARRYL', 'LOLA', 'BO', 'JANET', 'TICK', 'BUSTER', 'TARA', 'SANDY', 'NANI', 'MEG',
  ],
  5: ['DOUG', 'BIBI', 'WENDY', 'PAM', 'FANG', 'BULL', 'FRANK', 'BEA', 'CLANCY', 'SHELLY', 'BONNIE', 'DYNAMIKE'],
  6: ['SAM', 'JESSIE', 'JACKY', 'GROM', 'MICO'],
};

/** World Finals 2026 counts (2026-11-26 video): bans and picks that stood out. */
export const WORLD_FINALS = {
  globalBans: { MELODIE: 17, RICO: 10, AMBER: 9, SURGE: 7 } as Record<string, number>,
  bans: { LOU: 63, AMBER: 35, NAJIA: 25, MANDY: 24 } as Record<string, number>,
  picks: { RUFFS: 24, CHESTER: 23, GUS: 22, SURGE: 18 } as Record<string, number>,
};

/** target -> brawlers named as structurally good answers to it. */
export const SOMEONE_COUNTERS: Record<string, string[]> = {
  HANK: ['CHESTER', 'EMZ', 'SURGE', 'GRIFF', 'BIBI', 'LARRY & LAWRIE', 'BARLEY', 'DYNAMIKE'],
  SURGE: ['MR. P', 'CHESTER', 'RUFFS'],
  NORI: ['SURGE', 'GRIFF', 'CORDELIUS', 'AMBER'],
  MOE: ['SPIKE', 'MR. P', 'SQUEAK'],
  MELODIE: ['CORDELIUS', 'COLETTE', 'AMBER', 'BUZZ'],
  EMZ: ['STU', 'SQUEAK', 'LOU'],
  GRAY: ['LOU'],
  AMBER: ['EDGAR', 'MAX'],
  EDGAR: ['GUS'],
  'MR. P': ['EDGAR', 'MORTIS', 'ALLI', 'NORI', 'ROSA'],
  SQUEAK: ['KENJI', 'EDGAR', 'ROSA'],
  BOLT: ['FINX'],
};

/** Modes where the channel rates a brawler clearly above (+1) or below (-1) its usual level. */
export const SOMEONE_MODES: Record<string, Record<string, number>> = {
  MELODIE: { heist: 1, hotZone: 0.5, gemGrab: 0.5, brawlBall: 0.5, knockout: -1 },
  'MR. P': { bounty: 1, gemGrab: 0.5, hotZone: 0.5, heist: 0.3, knockout: -0.5, brawlBall: -0.5 },
  SQUEAK: { knockout: 1, bounty: 1 },
  LOU: { hotZone: 1, bounty: -0.5, knockout: -0.5 },
  BOLT: { bounty: 1 },
  DRACO: { hotZone: 0.7 },
  'R-T': { bounty: 0.7, knockout: 0.7 },
  GENE: { bounty: 0.7, knockout: 0.7 },
  NAJIA: { bounty: 0.7, knockout: 0.7 },
  MANDY: { bounty: 0.7, knockout: 0.7 },
  GUS: { bounty: 0.5, knockout: 0.5, gemGrab: 0.5 },
};
/** Not recommended as the very first pick (2026-11-21). */
export const SOMEONE_NOT_FIRST = ['SQUEAK', 'MOE'];

/**
 * Loadouts: "star powers | gadgets | gears on maps with few bushes | gears on bushy maps".
 * "12" = both are used, "1>2" = usually 1, sometimes 2.
 * Gears: S shield, D damage, V vision, P speed, H health, C super charge, R reload, G gadget cooldown, M mythic.
 */
const RAW: Record<string, string> = {
  SHELLY: '2|1|SD|SV', NITA: '1>2|2|DS|PV', COLT: '12|12|DS|SV', BULL: '2|12|DS|DP', BROCK: '2|12|DS|DS', 'EL PRIMO': '2|1|CD|CP',
  BARLEY: '1|2|SD|SV', POCO: '12|12|SD|SD', ROSA: '12|2>1|PD|PD', JESSIE: '1|1|SD|SV', DYNAMIKE: '2|2|SD|SV', TICK: '1|2|MS|MS',
  '8-BIT': '12|2>1|HD|HV', RICO: '2|12|SD|SV', DARRYL: '1|12|DS|DS', PENNY: '12|1>2|DS|PV', CARL: '2|12|SD|SV', JACKY: '1|1|DS|DS',
  GUS: '12|12|SD|SV', BO: '2|1|SD|SV', EMZ: '12|12|DS|PV', STU: '2|12|SD|SV', PIPER: '2|12|SD|SV', PAM: '2|2|MH|MV',
  FRANK: '2|12|DH|DH', BIBI: '1|1|DS|DS', BEA: '2|12|SD|SV', NANI: '2|12|SD|SV', EDGAR: '12|1>2|DS|DS', GRIFF: '12|1>2|SD|SV',
  GROM: '2|12|SD|SV', BONNIE: '1|1|CH|CH', GALE: '12|2|DS|PV', COLETTE: '12|12|SD|SV', BELLE: '1|12|SR|SV', ASH: '1|12|DS|DP',
  LOLA: '12|12|RS|RV', SAM: '1|1|DS|DS', MANDY: '1|12|SD|SV', MAISIE: '2|1|SD|SV', HANK: '1|12|HD|HV', PEARL: '2|1|SD|SV',
  'LARRY & LAWRIE': '2|2|SD|SV', ANGELO: '1>2|12|SH|SV', BERRY: '1|12|SD|SD', SHADE: '2|1|DS|DS', MEEPLE: '12|12|SD|SV', TRUNK: '1|2|DS|DS',
  BOLT: '12|1|DH|DH', MORTIS: '2|12|DS|DS', TARA: '2>1|2|DS|PV', GENE: '1|12|MS|MV', MAX: '12|1|SD|SV', 'MR. P': '1|12|SD|SV',
  SPROUT: '1|2|CS|CV', BYRON: '1>2|12|SD|SV', SQUEAK: '1>2|12|SD|SV', LOU: '2|12|SC|SV', RUFFS: '1|12|SD|SV', BUZZ: '2|12|DS|DS',
  FANG: '12|2|DS|DS', EVE: '12|1|SR|SV', JANET: '2|12|SD|SV', OTIS: '2|2|SD|SV', BUSTER: '12|2|DS|DP', GRAY: '1|12|SD|SD',
  'R-T': '2|12|SH|SV', WILLOW: '2|2|SD|SV', DOUG: '2|12|DH|DP', CHUCK: '12|12|DH|DH', CHARLIE: '2|12|SD|SV', MICO: '12|12|DS|DS',
  MELODIE: '1|2|SD|SV', LILY: '2|1|DS|DS', CLANCY: '1|12|SD|SV', MOE: '1|1|SD|SV', JUJU: '12|2|SD|SV', OLLIE: '2|12|DH|DH',
  LUMI: '2|2|HS|HS', FINX: '1|12|SD|SV', 'JAE-YONG': '12|1|SD|SV', ALLI: '2|2|DS|DS', MINA: '1|12|SD|SV', ZIGGY: '12|12|SD|SV',
  GIGI: '2|1|DS|DS', GLOWY: '2|1|HS|HS', NAJIA: '2>1|12|SD|SV', 'STARR NOVA': '1|1|SD|SV', DAMIAN: '2|2>1|DS|DP', SPIKE: '2|12|SD|SV',
  CROW: '2|12|DS|DS', LEON: '1|2|SD|SV', SANDY: '1|2|SD|PV', AMBER: '1|1|SD|SV', MEG: '1|2>1|SD|SV', SURGE: '2|2|SD|SV',
  CHESTER: '1|12|SD|SV', CORDELIUS: '12|1>2|DS|DP', KIT: '2|1>2|DS|DS', DRACO: '2>1|2|DH|DH', KENJI: '2|2|DS|DS', PIERCE: '1|12|SD|SV',
  KAZE: '2|12|DS|DS', SIRIUS: '2|1|SD|SV', NORI: '2|1|DS|DS',
};

/** Source video per loadout when it is newer than the all-loadout video. */
export const LOADOUT_SOURCE: Record<string, string> = {
  'MR. P': 'cG1l6WGXLi4', SQUEAK: 'A3ZnDAvMNoE', MELODIE: '0km9JSBa1og', GUS: 'Blbw2avCOts', CHESTER: 'd_lkNZtsIuU',
  LEON: '536ADTK5oeo', ASH: '536ADTK5oeo', FRANK: '536ADTK5oeo', EVE: '536ADTK5oeo', CROW: '536ADTK5oeo', MAX: '536ADTK5oeo',
  DAMIAN: '536ADTK5oeo', LILY: '536ADTK5oeo', GRAY: '536ADTK5oeo', NANI: '536ADTK5oeo',
};

export interface LoadoutRule {
  /** Preference 0..1 for star power / gadget 1 and 2. */
  sp: [number, number];
  gadget: [number, number];
  few: string;
  many: string;
}
const pref = (s: string): [number, number] =>
  s === '1' ? [1, 0] : s === '2' ? [0, 1] : s === '12' ? [0.5, 0.5] : s === '1>2' ? [0.75, 0.25] : [0.25, 0.75];

export function someoneLoadout(key: string): LoadoutRule | null {
  const raw = RAW[key];
  if (!raw) return null;
  const [sp, g, few, many] = raw.split('|');
  return { sp: pref(sp), gadget: pref(g), few, many };
}
export const SOMEONE_LOADOUT_COUNT = Object.keys(RAW).length;

/**
 * Situational choices the channel explains. `when` names a condition computed from the draft
 * (see engine/loadout.ts); the choice then counts as the channel's recommendation.
 */
export const SOMEONE_SITUATIONS: { brawler: string; when: string; kind: 'sp' | 'gadget'; pick: 1 | 2; why: string; en: string }[] = [
  { brawler: 'NITA', when: 'mode:heist', kind: 'sp', pick: 2, why: '하이스트', en: 'Heist' },
  { brawler: 'DRACO', when: 'mode:heist', kind: 'sp', pick: 1, why: '하이스트', en: 'Heist' },
  { brawler: 'EDGAR', when: 'mode:knockout', kind: 'gadget', pick: 2, why: '녹아웃', en: 'Knockout' },
  { brawler: 'NANI', when: 'mode:heist', kind: 'gadget', pick: 1, why: '하이스트 금고 딜', en: 'Heist safe damage' },
  { brawler: 'ANGELO', when: 'map:water', kind: 'sp', pick: 2, why: '물이 많은 맵', en: 'map with much water' },
  { brawler: 'MAX', when: 'enemy:close', kind: 'sp', pick: 2, why: '상대에 근접 브롤러가 많음', en: 'many close-range enemies' },
  { brawler: 'MAX', when: 'enemy:ranged', kind: 'sp', pick: 1, why: '상대가 원거리 위주', en: 'mostly long-range enemies' },
  { brawler: 'MR. P', when: 'enemy:assassin', kind: 'gadget', pick: 1, why: '상대에 암살자가 있음', en: 'an assassin on the enemy team' },
  { brawler: 'SQUEAK', when: 'enemy:tank', kind: 'sp', pick: 2, why: '상대에 느린 탱커가 있음', en: 'a slow tank on the enemy team' },
  { brawler: 'SQUEAK', when: 'map:open', kind: 'gadget', pick: 1, why: '열린 맵', en: 'open map' },
  { brawler: 'CHESTER', when: 'enemy:close', kind: 'gadget', pick: 2, why: '상대에 근접 브롤러가 많음', en: 'many close-range enemies' },
  { brawler: 'CHESTER', when: 'enemy:ranged', kind: 'gadget', pick: 1, why: '상대가 원거리 위주', en: 'mostly long-range enemies' },
  { brawler: 'FINX', when: 'vs:BOLT', kind: 'gadget', pick: 2, why: '볼트 상대', en: 'against Bolt' },
  { brawler: 'AMBER', when: 'vs:MELODIE', kind: 'gadget', pick: 2, why: '멜로디 상대', en: 'against Melodie' },
  { brawler: 'AMBER', when: 'vs:NORI', kind: 'gadget', pick: 2, why: '노리 상대', en: 'against Nori' },
  { brawler: 'EMZ', when: 'vs:HANK', kind: 'gadget', pick: 2, why: '행크 상대', en: 'against Hank' },
];
/** Star power + gadget pairs the channel advises against. */
export const SOMEONE_AVOID: { brawler: string; sp: 1 | 2; gadget: 1 | 2 }[] = [{ brawler: 'SQUEAK', sp: 2, gadget: 1 }];
/** Pairs that are meant to be used together. */
export const SOMEONE_PAIRS: { brawler: string; sp: 1 | 2; gadget: 1 | 2 }[] = [
  { brawler: 'GUS', sp: 1, gadget: 2 },
  { brawler: 'GUS', sp: 2, gadget: 1 },
];
