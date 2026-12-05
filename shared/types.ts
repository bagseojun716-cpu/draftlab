// Types shared by the server and the web client.

import type { Readiness } from './engine/inventory.ts';

export type Role =
  | 'tank'
  | 'assassin'
  | 'damage'
  | 'marksman'
  | 'thrower'
  | 'support'
  | 'controller'
  | 'unknown';

export type Side = 'ally' | 'enemy';

export interface Brawler {
  /** Upper-case English name, exactly as the official API returns it (e.g. "EL PRIMO"). */
  key: string;
  /** Official API id (16000000 + n) when known; used for portraits. */
  id: number | null;
  /** Display name in English. */
  name: string;
  /** Korean display name (may fall back to English). */
  ko: string;
  role: Role;
}

export interface MapInfo {
  name: string;
  mode: string;
  /** Number of collected matches on this map inside the current stats window. */
  games: number;
}

export interface DraftState {
  mode: string | null;
  map: string | null;
  phase: 'ban' | 'pick';
  /** Side that makes the first pick (pick order 1-2-2-1). */
  firstPick: Side;
  bans: string[];
  ally: string[];
  enemy: string[];
}

export type ReasonKind = 'map' | 'meta' | 'counter' | 'synergy' | 'comp' | 'risk' | 'threat' | 'mains';

/** A brawler worth raising to power 11 next, with the figures behind it. */
export interface UpgradePick {
  brawler: string;
  power: number;
  score: number;
  winRate: number;
  /** Ranked games counted for it, on every map. */
  games: number;
  pickRate: number;
  /** Current ranked maps where it stands out. */
  maps: string[];
  /** One the player likes to play. */
  liked: boolean;
}

export interface Reason {
  kind: ReasonKind;
  text: string;
  /** Effect on the score in logit units (positive = good for the recommended action). */
  value: number;
  /** A plain figure (games and win rate): listed before the other reasons, in the order given. */
  figure?: boolean;
}

export type ScorePart = 'enemy' | 'map' | 'meta' | 'synergy';

export interface Recommendation {
  brawler: string;
  /** 0..100, 50 = an average available pick. */
  score: number;
  /** How far above/below average the brawler is in each part (z-score) and what each part weighs now. */
  parts: Record<ScorePart, number>;
  weights: Record<ScorePart, number>;
  /** Smoothed win rate on the current map (0..1). */
  mapWinRate: number;
  /** Share of matches on this map in which the brawler appears (0..1). */
  pickRate: number;
  /** Real matches behind the map win rate. */
  sample: number;
  /** Estimated win probability for our team if this pick is made (pick recs only). */
  expectedWin?: number;
  reasons: Reason[];
  /** How ready the player's own brawler is; only when the player's collection is known. */
  ready?: Readiness;
}

export interface TeamNote {
  side: Side;
  level: 'good' | 'warn';
  text: string;
}

export interface MapNote {
  map: string;
  mode: string | null;
  /** Measured from the map image. */
  features: string[];
  /** Roles that win more / less here than elsewhere in our ranked games (logits). */
  strongRoles: { role: Role; edge: number; games: number }[];
  weakRoles: { role: Role; edge: number; games: number }[];
  best: { key: string; rate: number; games: number }[];
}

export interface LoadoutOption {
  name: string;
  label: string;
  score: number;
  /** Share of each source in this score, in percent. */
  share: { someone: number; site: number; rule: number };
  why: string[];
  /** false: the player does not have it. Undefined when the collection is not known. */
  owned?: boolean;
}

export interface LoadoutAdvice {
  brawler: string;
  sp: LoadoutOption[];
  gadget: LoadoutOption[];
  gears: LoadoutOption[];
  hyper: string | null;
  /** For the player's own brawler. */
  ready?: Readiness;
  bush: { percent: number; level: string } | null;
  source: { videoId: string; date: string; about: string } | null;
  notes: string[];
}

export interface PhoneStatus {
  available: boolean;
  running: boolean;
  connected: boolean;
  seq: number;
  ms: number;
  ageMs: number | null;
  error: string | null;
  reconnects: number;
  format: string;
}

export interface MetaSources {
  weights: Record<ScorePart, number>;
  mix: { someone: number; sites: number; own: number };
  someone: { channel: string; checked: string; videos: { id: string; date: string; about: string }[]; tiers: number; loadouts: number };
  sites: { running: boolean; message: string; errors: string[]; sources: { source: string; label: string; url: string; t: number | null; n: number; games?: number; maps?: number }[] };
}

export interface DraftAnalysis {
  phase: 'ban' | 'pick' | 'done';
  turn: Side | null;
  /** How many picks the side on turn still makes in its current turn (1 or 2). */
  picksThisTurn: number;
  /** Global pick index (0..5) of the next pick, or null when the draft is done. */
  pickIndex: number | null;
  winProbability: number;
  /** How the win probability is built up, in logit units for our side. */
  winBreakdown: { label: string; value: number }[];
  pickRecs: Recommendation[];
  /** Strong picks left out because the player does not own them. */
  unowned: { brawler: string; score: number }[];
  banRecs: Recommendation[];
  /** What the enemy is likely to pick next. */
  enemyThreats: Recommendation[];
  notes: TeamNote[];
  mapNote: MapNote | null;
  weights: Record<ScorePart, number>;
  data: DataSummary;
}

export interface DataSummary {
  matches: number;
  mapMatches: number;
  windowDays: number;
  /** 'heuristic' until enough real matches exist for this map/mode. */
  confidence: 'heuristic' | 'low' | 'medium' | 'high';
  calibrated: boolean;
}

export interface TierRow {
  brawler: string;
  winRate: number;
  pickRate: number;
  sample: number;
  adv: number;
  tier: 'S' | 'A' | 'B' | 'C' | 'D';
}

export interface MatchupRow {
  brawler: string;
  /** Win rate of the focus brawler against / together with this brawler. */
  winRate: number;
  delta: number;
  sample: number;
}

export interface BrawlerDetail {
  brawler: string;
  winRate: number;
  sample: number;
  bestMaps: { map: string; mode: string; winRate: number; sample: number }[];
  counters: MatchupRow[];
  goodAgainst: MatchupRow[];
  synergies: MatchupRow[];
}

export interface VisionResult {
  screen: 'ban_phase' | 'pick_phase' | 'map_select' | 'result' | 'not_draft';
  mode: string | null;
  map: string | null;
  firstPick: Side | null;
  turn: Side | null;
  bans: string[];
  ally: string[];
  enemy: string[];
  /** Names the model read that could not be matched to the roster. */
  unmatched: string[];
  notes: string;
  model: string;
  ms: number;
}

export interface Status {
  version: string;
  collector: {
    enabled: boolean;
    running: boolean;
    lastRun: { started: number; finished: number | null; players: number; newMatches: number; errors: number; message: string } | null;
    nextRunAt: number | null;
    playersKnown: number;
    intervalMin: number;
  };
  vision: { enabled: boolean; model: string };
  data: {
    totalMatches: number;
    windowMatches: number;
    windowDays: number;
    minLevel: number;
    bySource: Record<string, number>;
    newestMatch: number | null;
    roster: number;
    rosterSynced: boolean;
  };
  model: {
    alpha: number;
    calibrated: boolean;
    holdout: number;
    accuracy: number | null;
    logLoss: number | null;
  };
}

export interface Settings {
  windowDays: number;
  minLevel: number;
  includeTrophy: boolean;
}
