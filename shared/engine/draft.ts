import { turnInfo } from '../draftOrder.ts';
import { brawlerName, t } from '../i18n.ts';
import type { Brawler, DataSummary, DraftAnalysis, DraftState, MapNote, Reason, Recommendation, TeamNote } from '../types.ts';
import { describeMap, mapFeature } from '../meta/mapFeatures.ts';
import { SOMEONE_NOT_FIRST, WORLD_FINALS } from '../meta/someone.ts';
import { proFacts, topFacts } from './facts.ts';
import { type Inventory, lend, readiness } from './inventory.ts';
import { loadout } from './loadout.ts';
import { type Ctx, type MetaModel, sigmoid } from './model.ts';
import { matchup, metaParts, roleOnMap, type Scored, scorePicks, WEIGHTS, zscores } from './scoring.ts';

const pct = (p: number) => `${(p * 100).toFixed(1)}%`;
/** logit delta -> approx. percentage points around 50% */
const pp = (v: number) => `${v >= 0 ? '+' : ''}${(v * 25).toFixed(1)}%p`;

/** `inv` is the collection of whoever picks next on our team; `owner` names that friend when it is not the player. */
export function analyzeDraft(model: MetaModel, roster: Brawler[], state: DraftState, ctx: Ctx, mains: string[], summary: DataSummary, given?: Inventory | null, owner?: string): DraftAnalysis {
  // This season's lent brawlers can be picked like the player's own.
  const inv = given && lend(given);
  const byKey = new Map(roster.map((b) => [b.key, b]));
  const ko = (k: string) => brawlerName(byKey.get(k), k);
  const taken = new Set([...state.bans, ...state.ally, ...state.enemy]);
  const available = roster.filter((b) => !taken.has(b.key)).map((b) => b.key);
  const mainSet = new Set(mains);

  const ti = turnInfo(state.firstPick, state.ally.length, state.enemy.length);
  const picksMade = state.ally.length + state.enemy.length;
  const phase: DraftAnalysis['phase'] = ti.turn === null ? 'done' : state.phase === 'ban' && picksMade === 0 ? 'ban' : 'pick';

  const { parts, raw } = model.teamParts(state.ally, state.enemy, ctx);
  const winProbability = sigmoid(model.alpha * raw);
  const meta = metaParts(model, roster);
  // Top-tier tournaments, when enough games have been collected; before that the World Finals figures by hand.
  const pro = proFacts();
  const proOk = !!pro && pro.games >= 50;

  // Figures first, as they were added (map, every map, Masters+); then the rest by how much they matter.
  const byFigure = (x: Reason, y: Reason) => Number(!!y.figure) - Number(!!x.figure) || (x.figure ? 0 : Math.abs(y.value) - Math.abs(x.value));
  const reasonsFor = (s: Scored, team: string[]): Reason[] => {
    const out: Reason[] = [];
    const scope = ctx.map ? t('맵', 'Map') : ctx.mode ? t('모드', 'Mode') : t('전체', 'Overall');
    const overall = !ctx.map && !ctx.mode;
    out.push({
      kind: 'map',
      text: overall
        ? t(`통산 ${s.mapGames.toLocaleString()}판 · 승률 ${pct(s.mapRate)}`, `${s.mapGames.toLocaleString()} games · ${pct(s.mapRate)} won`)
        : s.mapGames >= 30
          ? t(`${scope} 승률 ${pct(s.mapRate)} (${s.mapGames.toLocaleString()}판)`, `${scope} win rate ${pct(s.mapRate)} (${s.mapGames.toLocaleString()} games)`)
          : s.mapGames > 0
            ? t(`${scope} 승률 ${pct(s.mapRate)} (${s.mapGames}판 · 표본 적음)`, `${scope} win rate ${pct(s.mapRate)} (${s.mapGames} games, few)`)
            : t(`${scope} 데이터 없음 · 역할 기반 추정`, `${scope}: no data, estimated from the role`),
      value: s.z.map * s.weights.map,
      figure: true,
    });
    // Plain figures rather than whose list a brawler is on: every ranked game we counted, on every map.
    const all = model.stats.global.get(s.key)?.g ?? 0;
    if (!overall && all > 0) {
      const mv = (meta.total.get(s.key) ?? 0) * s.weights.meta * 0.5;
      out.push({
        kind: 'meta',
        text: t(`통산 ${all.toLocaleString()}판 · 승률 ${pct(model.wrGlobal(s.key))}`, `All maps: ${all.toLocaleString()} games · ${pct(model.wrGlobal(s.key))} won`),
        value: mv >= 0 ? Math.max(0.02, mv) : Math.min(-0.02, mv),
        figure: true,
      });
    }
    // Masters and up only: on this map when enough of those games were counted, else on every map.
    const top = topFacts();
    if (top) {
      const onMap = overall ? 0 : top.sample(s.key, ctx);
      const everywhere = top.stats.global.get(s.key)?.g ?? 0;
      const local = onMap >= 50;
      const games = local ? onMap : everywhere;
      if (games >= 50) {
        const rate = local ? top.wrMap(s.key, ctx) : top.wrGlobal(s.key);
        const v = (rate - 0.5) * 0.6;
        out.push({
          kind: 'meta',
          text: local
            ? t(`마스터 이상 · ${scope} 승률 ${pct(rate)} (${games.toLocaleString()}판)`, `Masters+ · ${scope} win rate ${pct(rate)} (${games.toLocaleString()} games)`)
            : t(`마스터 이상 · 통산 ${games.toLocaleString()}판 · 승률 ${pct(rate)}`, `Masters+ · ${games.toLocaleString()} games · ${pct(rate)} won`),
          value: v >= 0 ? Math.max(0.03, v) : Math.min(-0.03, v),
          figure: true,
        });
      }
    }
    if (s.planet && Math.abs(s.planet.z) >= 0.5) {
      const g = s.planet.games >= 10_000 ? t(`${(s.planet.games / 10_000).toFixed(1)}만`, `${Math.round(s.planet.games / 1000)}k`) : s.planet.games.toLocaleString();
      out.push({
        kind: 'map',
        text: t(`Brawl Planet 경쟁전 이 맵 승률 ${pct(s.planet.rate)} (${g}판)`, `Brawl Planet ranked on this map ${pct(s.planet.rate)} (${g} games)`),
        value: s.planet.z * s.weights.map * 0.35,
      });
    }
    for (const v of s.versus) {
      if (Math.abs(v.value) < 0.06) continue;
      const how = v.games >= 20 ? t(` (${v.games.toLocaleString()}판)`, ` (${v.games.toLocaleString()} games)`) : t(' (추정)', ' (estimate)');
      out.push({ kind: 'counter', text: `vs ${ko(v.key)} ${v.value > 0 ? t('유리', 'favoured') : t('불리', 'unfavoured')} ${pp(v.value)}${how}`, value: v.value });
    }
    const proPick = proOk ? pro!.pick[s.key] : undefined;
    if (proPick && proPick[0] >= 5) {
      const onMap = ctx.map ? (pro!.map[ctx.map]?.[s.key] ?? 0) : 0;
      out.push({
        kind: 'meta',
        text: onMap >= 2
          ? t(`프로 대회 ${proPick[0]}픽, 이 맵 ${onMap}픽 · 승률 ${pct(proPick[1] / proPick[0])}`, `Pro play: ${proPick[0]} picks, ${onMap} on this map · ${pct(proPick[1] / proPick[0])} won`)
          : t(`프로 대회 ${proPick[0]}픽 · 승률 ${pct(proPick[1] / proPick[0])}`, `Pro play: ${proPick[0]} picks · ${pct(proPick[1] / proPick[0])} won`),
        value: Math.min(0.2, (proPick[0] / pro!.games) * 0.6),
      });
    }
    for (const a of team) {
      const syn = model.synergy(s.key, a);
      if (Math.abs(syn) >= 0.08) out.push({ kind: 'synergy', text: t(`${ko(a)} 시너지 ${pp(syn)}`, `Synergy with ${ko(a)} ${pp(syn)}`), value: syn * 0.3 });
    }
    if (s.threats.length && s.threats[0].value < -0.15) out.push({ kind: 'risk', text: t(`남은 카운터: ${s.threats.slice(0, 2).map((x) => ko(x.key)).join(', ')}`, `Counters still open: ${s.threats.slice(0, 2).map((x) => ko(x.key)).join(', ')}`), value: s.threats[0].value * 0.6 });
    if (picksMade === 0 && SOMEONE_NOT_FIRST.includes(s.key)) out.push({ kind: 'risk', text: t('선픽으로는 비추천', 'Not a good first pick'), value: -0.2 });
    if (mainSet.has(s.key)) out.push({ kind: 'mains', text: t('★ 내 선호 브롤러', '★ One I like to play'), value: 0.001 });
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
      .sort(byFigure)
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
  // Everything owned is looked at, so a small collection still gets its best picks; the best unowned ones are named.
  const candidates = (inv ? scored.filter((s) => !!inv.brawlers[s.key]).slice(0, 40) : scored.slice(0, 12)).map((s) => ({ s, r: ready(s.key) }));
  const pickRecs = candidates
    .filter(({ r }) => !r || r.owned)
    .map(({ s, r }) => {
      const rec = toRec(s, state.ally, model.winProb([...state.ally, s.key], state.enemy, ctx));
      if (!r) return rec;
      const own: Reason[] = r.missing.slice(0, 2).map((text, i) => ({ kind: 'risk', text, value: -1 + i * 0.1 }));
      if (r.lent) own.unshift({ kind: 'mains', text: t('이번 시즌 무료 만렙', 'Free at power 11 this season'), value: 0.06 });
      if (r.familiar) own.push({ kind: 'mains', text: owner ? t(`${owner}님이 많이 해 본 브롤러`, `One ${owner} has played a lot`) : t('내가 많이 해 본 브롤러', 'One I have played a lot'), value: 0.05 });
      return { ...rec, ready: r, score: Math.max(0, Math.min(100, s.score + r.delta)), reasons: [...own, ...rec.reasons].slice(0, 7) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);
  const unowned = inv ? scored.filter((s) => !inv.brawlers[s.key]).slice(0, 3).filter((s) => s.score >= (pickRecs[2]?.score ?? 0)).map((s) => ({ brawler: s.key, score: s.score })) : [];

  // ---------- what the enemy is likely to pick ----------
  const forEnemy = scorePicks(model, roster, meta, available, state.enemy, state.ally, ctx);
  const pops = zscores(new Map(available.map((k) => [k, model.pickRate(k, ctx)])));
  const enemyThreats = forEnemy
    .map((s) => ({ s, v: s.score + 6 * (pops.get(s.key) ?? 0) }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 8)
    .map(({ s }) => {
      const r = toRec(s, state.enemy);
      if ((pops.get(s.key) ?? 0) > 0.8) r.reasons.unshift({ kind: 'meta', text: t(`인기 픽 (픽률 ${pct(r.pickRate)})`, `Popular pick (pick rate ${pct(r.pickRate)})`), value: 0.2 });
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
      if (pr > 0) reasons.push({ kind: 'meta', text: t(`픽률 ${pct(pr)}`, `Pick rate ${pct(pr)}`), value: 0.05 });
      let vsUs = 0;
      for (const m of mains.filter((x) => x !== k && !taken.has(x))) {
        const c = matchup(model, k, m);
        vsUs = Math.max(vsUs, c);
        if (c >= 0.08) reasons.push({ kind: 'mains', text: t(`내 ${ko(m)} 카운터 ${pp(c)}`, `Counters my ${ko(m)} ${pp(c)}`), value: c });
      }
      const pb = proOk ? (pro!.ban[k] ?? 0) : 0;
      const wf = proOk ? 0 : (WORLD_FINALS.bans[k] ?? WORLD_FINALS.globalBans[k] ?? 0);
      // Banned in a third of the pro games or more: the full bonus.
      const proBan = proOk ? Math.min(0.5, (pb / pro!.games) * 1.5) : wf ? 0.25 : 0;
      if (pb >= 3) reasons.push({ kind: 'threat', text: t(`프로 대회 밴 ${pb}회 (${pro!.games}경기 중)`, `Banned in ${pb} of ${pro!.games} pro games`), value: Math.max(0.1, proBan) });
      else if (wf) reasons.push({ kind: 'threat', text: t(`월드 파이널 밴 ${wf}회`, `Banned ${wf} times at the World Finals`), value: 0.15 });
      const own = mainSet.has(k) ? -1.5 : 0;
      if (own) reasons.push({ kind: 'mains', text: t('내 선호 브롤러 (밴 비추천)', 'One I like to play (better not ban)'), value: own });
      const total = 0.6 * (zMap.get(k) ?? 0) + 0.25 * (meta.total.get(k) ?? 0) + 0.15 * (pops.get(k) ?? 0) + vsUs * 1.2 + proBan + own;
      return { ...toRec(s, []), score: Math.max(0, Math.min(100, 50 + 18 * total)), reasons: reasons.sort(byFigure).slice(0, 6) };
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
  if (ctx.map && summary.confidence === 'heuristic') notes.push({ side: 'ally', level: 'warn', text: t('이 맵의 실제 경기 데이터가 부족해 역할 기반으로 추정 중입니다.', 'Too few real matches on this map: estimating from roles.') });
  if (er.includes('tank') && state.ally.length >= 2 && !ar.some((r) => r === 'damage' || r === 'controller'))
    notes.push({ side: 'ally', level: 'warn', text: t('상대 탱커를 녹일 딜러/컨트롤러가 없습니다.', 'No damage dealer or controller to melt the enemy tank.') });
  if (er.includes('assassin') && ar.filter((r) => r === 'thrower' || r === 'marksman' || r === 'support').length >= 2)
    notes.push({ side: 'ally', level: 'warn', text: t('암살자에게 약한 후방 브롤러가 많습니다. 서로 붙어서 운영하세요.', 'Many back-line brawlers that are weak to assassins. Stay close together.') });
  if (ar.filter((r) => r === 'thrower').length >= 2) notes.push({ side: 'ally', level: 'warn', text: t('투척 브롤러 중복 — 벽이 부서지면 크게 약해집니다.', 'Two throwers: much weaker once the walls break.') });
  if (state.ally.length && state.enemy.length) {
    if (parts.counters >= 0.08) notes.push({ side: 'ally', level: 'good', text: t(`상성 우위 ${pp(parts.counters)}`, `Matchups in your favour ${pp(parts.counters)}`) });
    else if (parts.counters <= -0.08) notes.push({ side: 'ally', level: 'warn', text: t(`상성 열세 ${pp(parts.counters)}`, `Matchups against you ${pp(parts.counters)}`) });
  }

  return {
    phase,
    turn: ti.turn,
    picksThisTurn: ti.picksThisTurn,
    pickIndex: ti.pickIndex,
    winProbability,
    winBreakdown: [
      { label: t('맵 적합도', 'Map fit'), value: parts.map },
      { label: t('상성', 'Matchups'), value: parts.counters },
      { label: t('시너지', 'Synergy'), value: parts.synergy },
      { label: t('조합', 'Team make-up'), value: parts.comp },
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
