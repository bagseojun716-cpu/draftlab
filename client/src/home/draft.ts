/**
 * The draft on the homepage: the app's own engine on the published statistics, so a visitor gets the same advice as in
 * the web app for a player whose account is not loaded.
 */
import { type Bundle, isBundle, unpackAbilities, unpackRoster, unpackStats, unpackTop } from '../../../shared/engine/bundle.ts';
import { analyzeDraft } from '../../../shared/engine/draft.ts';
import { provideFacts } from '../../../shared/engine/facts.ts';
import { loadout } from '../../../shared/engine/loadout.ts';
import { MetaModel } from '../../../shared/engine/model.ts';
import { summarise } from '../../../shared/engine/service.ts';
import { gameName, setLang } from '../../../shared/i18n.ts';
import { BUFFIE_BRAWLERS } from '../../../shared/meta/buffies.ts';
import { MODES } from '../../../shared/meta/seed.ts';
import type { Recommendation, ScorePart } from '../../../shared/types.ts';

/** One point of the score per unit, as in shared/engine/scoring.ts and the app's bars. */
const POINTS = 22;

export interface Pick {
  key: string;
  score: number;
  parts: { part: ScorePart; weight: number; points: number }[];
  facts: string[];
}
export interface Build {
  sp: string | null;
  gadget: string | null;
  gears: string[];
  hyper: string | null;
  bush: number | null;
}
export interface Desk {
  bundle: Bundle;
  /** The brawlers met most often, most common first. */
  common: string[];
  maps: { name: string; mode: string }[];
  modes: { id: string; ko: string }[];
  name: (key: string) => string;
  id: (key: string) => number | null;
  picks: (map: string, enemy: string[]) => Pick[];
  build: (key: string, map: string, enemy: string[]) => Build;
}

async function read(): Promise<Bundle> {
  // The page lives in a folder next to the app; the data sits beside the app.
  for (const url of ['../data/meta.json', './data/meta.json']) {
    try {
      const r = await fetch(url, { cache: 'no-cache' });
      const x: unknown = r.ok ? await r.json() : null;
      if (isBundle(x)) return x;
    } catch {
      /* try the next place */
    }
  }
  throw new Error('no data');
}

export async function openDesk(): Promise<Desk> {
  setLang('ko');
  const bundle = await read();
  const roster = unpackRoster(bundle);
  const byKey = new Map(roster.map((b) => [b.key, b]));
  const model = new MetaModel(unpackStats(bundle), roster, bundle.calibration.alpha);
  const topStats = unpackTop(bundle);
  const top = topStats ? new MetaModel(topStats, roster, bundle.calibration.alpha) : null;
  provideFacts({
    site: () => new Map(),
    abilities: (k) => unpackAbilities(bundle, k),
    buffies: (k) => (bundle.buffies?.length ? bundle.buffies : BUFFIE_BRAWLERS).includes(k),
    pro: () => null,
    top: () => top,
  });
  const ctxOf = (map: string) => ({ map, mode: model.stats.mapMode.get(map) ?? null });
  const all = { map: null, mode: null };
  const facts = (r: Recommendation) => r.reasons.filter((x) => x.figure || x.kind === 'counter').map((x) => x.text);

  return {
    bundle,
    common: roster
      .filter((b) => b.id)
      .map((b) => ({ k: b.key, p: model.pickRate(b.key, all) }))
      .sort((a, b) => b.p - a.p)
      .map((x) => x.k),
    maps: [...model.stats.mapMatches]
      .filter(([, n]) => n >= 300)
      .map(([name]) => ({ name, mode: model.stats.mapMode.get(name) ?? '' }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    modes: Object.entries(MODES).map(([id, m]) => ({ id, ko: m.ko })),
    name: (k) => byKey.get(k)?.ko ?? k,
    id: (k) => byKey.get(k)?.id ?? null,
    picks: (map, enemy) => {
      const ctx = ctxOf(map);
      const state = { mode: ctx.mode, map, phase: 'pick' as const, firstPick: 'enemy' as const, bans: [], ally: [], enemy };
      const a = analyzeDraft(model, roster, state, ctx, [], summarise(model, ctx, bundle.matches, bundle.windowDays, bundle.calibration.calibrated));
      return a.pickRecs.slice(0, 3).map((r) => ({
        key: r.brawler,
        score: Math.round(r.score),
        parts: (['enemy', 'map', 'meta'] as const).map((part) => ({ part, weight: r.weights[part], points: r.parts[part] * r.weights[part] * POINTS })),
        facts: facts(r),
      }));
    },
    build: (key, map, enemy) => {
      const l = loadout(roster, key, map, ctxOf(map).mode, [], enemy);
      return {
        sp: l.sp[0] ? gameName(l.sp[0].name) : null,
        gadget: l.gadget[0] ? gameName(l.gadget[0].name) : null,
        gears: l.gears.slice(0, 2).map((g) => g.label),
        hyper: l.hyper ? gameName(l.hyper) : null,
        bush: l.bush?.percent ?? null,
      };
    },
  };
}
