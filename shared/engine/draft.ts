import { turnInfo } from '../draftOrder.ts';
import type { Brawler, DataSummary, DraftAnalysis, DraftState, MapNote, Reason, Recommendation, TeamNote } from '../types.ts';
import { describeMap, mapFeature } from '../meta/mapFeatures.ts';
import { SOMEONE_NOT_FIRST, WORLD_FINALS } from '../meta/someone.ts';
import { type Inventory, readiness } from './inventory.ts';
import { loadout } from './loadout.ts';
import { type Ctx, type MetaModel, sigmoid } from './model.ts';
import { matchup, metaParts, roleOnMap, type Scored, scorePicks, someoneTier, WEIGHTS, zscores } from './scoring.ts';

const pct = (p: number) => `${(p * 100).toFixed(1)}%`;
/** logit delta -> approx. percentage points around 50% */
const pp = (v: number) => `${v >= 0 ? '+' : ''}${(v * 25).toFixed(1)}%p`;

export function analyzeDraft(model: MetaModel, roster: Brawler[], state: DraftState, ctx: Ctx, mains: string[], summary: DataSummary, inv?: Inventory | null): DraftAnalysis {
  const byKey = new Map(roster.map((b) => [b.key, b]));
  const ko = (k: string) => byKey.get(k)?.ko ?? k;
  const taken = new Set([...state.bans, ...state.ally, ...state.enemy]);
  const available = roster.filter((b) => !taken.has(b.key)).map((b) => b.key);
  const mainSet = new Set(mains);

  const ti = turnInfo(state.firstPick, state.ally.length, state.enemy.length);
  const picksMade = state.ally.length + state.enemy.length;
  const phase: DraftAnalysis['phase'] = ti.turn === null ? 'done' : state.phase === 'ban' && picksMade === 0 ? 'ban' : 'pick';

  const { parts, raw } = model.teamParts(state.ally, state.enemy, ctx);
  const winProbability = sigmoid(model.alpha * raw);
  const meta = metaParts(model, roster);

  const reasonsFor = (s: Scored, team: string[]): Reason[] => {
    const out: Reason[] = [];
    const scope = ctx.map ? '맵' : ctx.mode ? '모드' : '전체';
    out.push({
      kind: 'map',
      text: s.mapGames >= 30 ? `${scope} 승률 ${pct(s.mapRate)} (${s.mapGames.toLocaleString()}판)` : s.mapGames > 0 ? `${scope} 승률 ${pct(s.mapRate)} (${s.mapGames}판 · 표본 적음)` : `${scope} 데이터 없음 · 역할 기반 추정`,
      value: s.z.map * s.weights.map,
    });
    for (const v of s.versus) {
      if (Math.abs(v.value) < 0.06) continue;
      const how = v.named > 0 ? ' · 섬원 대처픽' : v.named < 0 ? ' · 섬원: 불리한 상대' : v.games >= 20 ? ` (${v.games}판)` : ' (추정)';
      out.push({ kind: 'counter', text: `vs ${ko(v.key)} ${v.value > 0 ? '유리' : '불리'} ${pp(v.value)}${how}`, value: v.value });
    }
    const t = someoneTier(s.key);
    if (t !== null) out.push({ kind: 'meta', text: `섬원 ${t}티어`, value: (meta.someone.get(s.key) ?? 0) * s.weights.meta * 0.4 });
    const site = meta.sites.get(s.key);
    if (site !== undefined && Math.abs(site) >= 0.8) out.push({ kind: 'meta', text: site > 0 ? '메타 사이트 상위' : '메타 사이트 하위', value: site * s.weights.meta * 0.35 });
    for (const a of team) {
      const syn = model.synergy(s.key, a);
      if (Math.abs(syn) >= 0.08) out.push({ kind: 'synergy', text: `${ko(a)} 시너지 ${pp(syn)}`, value: syn * 0.3 });
    }
    if (s.threats.length && s.threats[0].value < -0.15) out.push({ kind: 'risk', text: `남은 카운터: ${s.threats.slice(0, 2).map((x) => ko(x.key)).join(', ')}`, value: s.threats[0].value * 0.6 });
    if (picksMade === 0 && SOMEONE_NOT_FIRST.includes(s.key)) out.push({ kind: 'risk', text: '섬원: 선픽 비추천', value: -0.2 });
    if (mainSet.has(s.key)) out.push({ kind: 'mains', text: '★ 내 선호 브롤러', value: 0.001 });
    return out;
  };

  const toRec = (s: Scored, team: string[], expectedWin?: number): Recommendation => ({
    brawler: s.key,
    score: s.score,
    parts: s.z,
    weights: s.weights,
    mapWinRate: s.mapRate,
    pickRate: model.pickRate(s.key, ctx),
    sample: s.mapGames,
    expectedWin,
    reasons: reasonsFor(s, team)
      .sort((x, y) => Math.abs(y.value) - Math.abs(x.value))
      .slice(0, 6),
  });

  // ---------- our picks: 40 / 5 / 35 / 20 ----------
  const scored = scorePicks(model, roster, meta, available, state.ally, state.enemy, ctx);
  const ready = (key: string) => {
    if (!inv) return undefined;
    if (!inv.brawlers[key]) return readiness(inv, key);
    const a = loadout(roster, key, ctx.map, ctx.mode, state.ally, state.enemy);
    return readiness(inv, key, { sp: a.sp[0]?.name, gadget: a.gadget[0]?.name, gears: a.gears.slice(0, 2).map((g) => g.name) });
  };
  // What the player owns moves the score a little, so a few more than are shown have to be looked at.
  const candidates = scored.slice(0, inv ? 60 : 12).map((s) => ({ s, r: ready(s.key) }));
  const pickRecs = candidates
    .filter(({ r }) => !r || r.owned)
    .map(({ s, r }) => {
      const rec = toRec(s, state.ally, model.winProb([...state.ally, s.key], state.enemy, ctx));
      if (!r) return rec;
      const own: Reason[] = r.missing.slice(0, 2).map((text, i) => ({ kind: 'risk', text, value: -1 + i * 0.1 }));
      if (r.familiar) own.push({ kind: 'mains', text: '내가 많이 해 본 브롤러', value: 0.05 });
      return { ...rec, ready: r, score: Math.max(0, Math.min(100, s.score + r.delta)), reasons: [...own, ...rec.reasons].slice(0, 7) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);
  const unowned = candidates.filter(({ r }) => r && !r.owned).slice(0, 3).map(({ s }) => ({ brawler: s.key, score: s.score }));

  // ---------- what the enemy is likely to pick ----------
  const forEnemy = scorePicks(model, roster, meta, available, state.enemy, state.ally, ctx);
  const pops = zscores(new Map(available.map((k) => [k, model.pickRate(k, ctx)])));
  const enemyThreats = forEnemy
    .map((s) => ({ s, v: s.score + 6 * (pops.get(s.key) ?? 0) }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 8)
    .map(({ s }) => {
      const r = toRec(s, state.enemy);
      if ((pops.get(s.key) ?? 0) > 0.8) r.reasons.unshift({ kind: 'meta', text: `인기 픽 (픽률 ${pct(r.pickRate)})`, value: 0.2 });
      return r;
    });

  // ---------- bans: strong here, strong in the meta, often played, or answering our main brawlers ----------
  const zMap = zscores(new Map(available.map((k) => [k, model.adv(k, ctx)])));
  const banRecs = available
    .map((k) => {
      const reasons: Reason[] = [];
      const s = scored.find((x) => x.key === k)!;
      reasons.push(...reasonsFor(s, []).filter((r) => r.kind === 'map' || r.kind === 'meta'));
      const pr = model.pickRate(k, ctx);
      if (pr > 0) reasons.push({ kind: 'meta', text: `픽률 ${pct(pr)}`, value: 0.05 });
      let vsUs = 0;
      for (const m of mains.filter((x) => x !== k && !taken.has(x))) {
        const c = matchup(model, k, m);
        vsUs = Math.max(vsUs, c);
        if (c >= 0.08) reasons.push({ kind: 'mains', text: `내 ${ko(m)} 카운터 ${pp(c)}`, value: c });
      }
      const wf = WORLD_FINALS.bans[k] ?? WORLD_FINALS.globalBans[k];
      if (wf) reasons.push({ kind: 'threat', text: `월드 파이널 밴 ${wf}회`, value: 0.15 });
      const own = mainSet.has(k) ? -1.5 : 0;
      if (own) reasons.push({ kind: 'mains', text: '내 선호 브롤러 (밴 비추천)', value: own });
      const total = 0.4 * (zMap.get(k) ?? 0) + 0.4 * (meta.total.get(k) ?? 0) + 0.2 * (pops.get(k) ?? 0) + vsUs * 1.2 + (wf ? 0.25 : 0) + own;
      return { ...toRec(s, []), score: Math.max(0, Math.min(100, 50 + 18 * total)), reasons: reasons.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 6) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  // ---------- the map itself ----------
  const f = mapFeature(ctx.map);
  const roleRows = [...roleOnMap(model, roster, ctx)].filter(([, r]) => r.games >= 200).sort((a, b) => b[1].edge - a[1].edge);
  const mapNote: MapNote | null = ctx.map
    ? {
        map: ctx.map,
        mode: ctx.mode,
        features: f ? describeMap(f) : [],
        strongRoles: roleRows.filter(([, r]) => r.edge > 0.02).slice(0, 3).map(([role, r]) => ({ role, edge: r.edge, games: r.games })),
        weakRoles: roleRows.filter(([, r]) => r.edge < -0.02).slice(-3).reverse().map(([role, r]) => ({ role, edge: r.edge, games: r.games })),
        best: roster
          .map((b) => ({ key: b.key, rate: model.wrMap(b.key, ctx), games: model.sample(b.key, ctx) }))
          .filter((x) => x.games >= 25)
          .sort((a, b) => b.rate - a.rate)
          .slice(0, 6),
      }
    : null;

  // ---------- team notes ----------
  const notes: TeamNote[] = [];
  const roles = (t: string[]) => t.map((b) => model.role(b));
  const ar = roles(state.ally);
  const er = roles(state.enemy);
  if (ctx.map && summary.confidence === 'heuristic') notes.push({ side: 'ally', level: 'warn', text: '이 맵의 실제 경기 데이터가 부족해 역할 기반으로 추정 중입니다.' });
  if (er.includes('tank') && state.ally.length >= 2 && !ar.some((r) => r === 'damage' || r === 'controller'))
    notes.push({ side: 'ally', level: 'warn', text: '상대 탱커를 녹일 딜러/컨트롤러가 없습니다.' });
  if (er.includes('assassin') && ar.filter((r) => r === 'thrower' || r === 'marksman' || r === 'support').length >= 2)
    notes.push({ side: 'ally', level: 'warn', text: '암살자에게 약한 후방 브롤러가 많습니다. 서로 붙어서 운영하세요.' });
  if (ar.filter((r) => r === 'thrower').length >= 2) notes.push({ side: 'ally', level: 'warn', text: '투척 브롤러 중복 — 벽이 부서지면 크게 약해집니다.' });
  if (state.ally.length && state.enemy.length) {
    if (parts.counters >= 0.08) notes.push({ side: 'ally', level: 'good', text: `상성 우위 ${pp(parts.counters)}` });
    else if (parts.counters <= -0.08) notes.push({ side: 'ally', level: 'warn', text: `상성 열세 ${pp(parts.counters)}` });
  }

  return {
    phase,
    turn: ti.turn,
    picksThisTurn: ti.picksThisTurn,
    pickIndex: ti.pickIndex,
    winProbability,
    winBreakdown: [
      { label: '맵 적합도', value: parts.map },
      { label: '상성', value: parts.counters },
      { label: '시너지', value: parts.synergy },
      { label: '조합', value: parts.comp },
    ],
    pickRecs,
    unowned,
    banRecs,
    enemyThreats,
    notes,
    mapNote,
    weights: WEIGHTS,
    data: summary,
  };
}
