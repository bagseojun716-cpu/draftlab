import './tmpdb.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickOrder, turnInfo } from '../../shared/draftOrder.ts';
import type { Brawler, DataSummary } from '../../shared/types.ts';
import { analyzeDraft } from '../../shared/engine/draft.ts';
import { MetaModel, sigmoid } from '../../shared/engine/model.ts';
import { buildStats } from '../../shared/engine/stats.ts';


const roster: Brawler[] = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...'abcdefghijklmn'].map((k) => ({ key: k, id: null, name: k, ko: k, role: 'damage' }));
const summary: DataSummary = { matches: 0, mapMatches: 0, windowDays: 21, confidence: 'high', calibrated: false };

/** Synthetic world: A is strong on the map, B hard-counters C. */
function synth(n: number, seed = 7) {
  // mulberry32 PRNG + Fisher-Yates shuffle, so team draws are unbiased.
  let s = seed;
  const rnd = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const strength: Record<string, number> = { A: 0.6 };
  const edge = (x: string, y: string) => (x === 'B' && y === 'C' ? 0.9 : x === 'C' && y === 'B' ? -0.9 : 0);
  const matches = [];
  for (let i = 0; i < n; i++) {
    const pool = roster.map((b) => b.key);
    for (let j = pool.length - 1; j > 0; j--) {
      const k = Math.floor(rnd() * (j + 1));
      [pool[j], pool[k]] = [pool[k], pool[j]];
    }
    const a = pool.slice(0, 3) as [string, string, string];
    const b = pool.slice(3, 6) as [string, string, string];
    let x = 0;
    for (const p of a) x += strength[p] ?? 0;
    for (const p of b) x -= strength[p] ?? 0;
    for (const p of a) for (const q of b) x += edge(p, q);
    matches.push({
      id: String(i),
      ts: i,
      source: 'ranked',
      mode: 'gemGrab',
      map: 'M',
      a,
      b,
      winner: (rnd() < sigmoid(x) ? 0 : 1) as 0 | 1,
      avgLevel: null,
    });
  }
  return matches;
}

test('pick order is 1-2-2-1', () => {
  assert.deepEqual(pickOrder('ally'), ['ally', 'enemy', 'enemy', 'ally', 'ally', 'enemy']);
  assert.deepEqual(turnInfo('ally', 0, 0), { turn: 'ally', pickIndex: 0, picksThisTurn: 1 });
  assert.deepEqual(turnInfo('ally', 1, 0), { turn: 'enemy', pickIndex: 1, picksThisTurn: 2 });
  assert.deepEqual(turnInfo('ally', 1, 1), { turn: 'enemy', pickIndex: 2, picksThisTurn: 1 });
  assert.deepEqual(turnInfo('ally', 1, 2), { turn: 'ally', pickIndex: 3, picksThisTurn: 2 });
  assert.deepEqual(turnInfo('enemy', 2, 3), { turn: 'ally', pickIndex: 5, picksThisTurn: 1 });
  assert.equal(turnInfo('ally', 3, 3).turn, null);
});

test('model recovers map strength and counters from match data', () => {
  const model = new MetaModel(buildStats(synth(40000)), roster);
  const ctx = { mode: 'gemGrab', map: 'M' };
  assert.ok(model.wrMap('A', ctx) > 0.6, `A map wr ${model.wrMap('A', ctx)}`);
  assert.ok(Math.abs(model.wrMap('D', ctx) - 0.5) < 0.05);
  assert.ok(model.counter('B', 'C') > 0.4, `B vs C ${model.counter('B', 'C')}`);
  assert.ok(Math.abs(model.counter('D', 'E')) < 0.15);
  assert.ok(model.winProb(['A'], ['D'], ctx) > 0.6);
});

test('draft analysis recommends the counter and the strong pick', () => {
  const model = new MetaModel(buildStats(synth(40000)), roster);
  const ctx = { mode: 'gemGrab', map: 'M' };
  const res = analyzeDraft(
    model,
    roster,
    { mode: 'gemGrab', map: 'M', phase: 'pick', firstPick: 'enemy', bans: [], ally: [], enemy: ['C'] },
    ctx,
    [],
    summary,
  );
  assert.equal(res.turn, 'ally');
  assert.equal(res.picksThisTurn, 2);
  const top2 = res.pickRecs.slice(0, 2).map((r) => r.brawler).sort();
  assert.deepEqual(top2, ['A', 'B']);
  assert.ok(res.banRecs[0].brawler === 'A', 'strongest brawler should be the top ban');
  assert.ok(!res.pickRecs.some((r) => r.brawler === 'C'), 'taken brawlers are never recommended');
});

test('no data: heuristics only, probabilities stay near 50%', () => {
  const model = new MetaModel(buildStats([]), roster);
  const p = model.winProb(['A', 'B', 'C'], ['D', 'E', 'F'], { mode: 'gemGrab', map: 'M' });
  assert.ok(Math.abs(p - 0.5) < 0.05);
});

test('battle log entries become matches only for ranked 3v3 games', async () => {
  const { toMatch } = await import('../src/collector/crawler.ts');
  const team = (p: string, names: string[]) =>
    names.map((n, i) => ({ tag: `#${p}${i}`, name: n, brawler: { id: 1, name: n, trophies: 15 } }));
  const item = {
    battleTime: '20261127T101530.000Z',
    event: { mode: 'gemGrab', map: 'Hard Rock Mine' },
    battle: { type: 'soloRanked', result: 'defeat' as const, teams: [team('A', ['SHELLY', 'BULL', 'POCO']), team('B', ['PIPER', 'BEA', 'GENE'])] },
  };
  const m = toMatch(item, '#B1', false);
  assert.ok(m);
  assert.equal(m.winner, 0, 'owner on team b lost, so team a won');
  assert.equal(m.ts, Date.UTC(2026, 10, 27, 10, 15, 30));
  assert.equal(toMatch({ ...item, battle: { ...item.battle, type: 'ranked' } }, '#B1', false), null);
  assert.equal(toMatch({ ...item, battle: { ...item.battle, result: 'draw' as never } }, '#B1', false), null);
  assert.equal(toMatch({ ...item, event: { mode: 'soloShowdown', map: 'X' } }, '#B1', false), null);
});

test('calibration fits a scale factor on the newest matches', async () => {
  const db = await import('../src/db.ts');
  const { refreshModel } = await import('../src/engine/service.ts');
  const keys = db.getRoster().map((b) => b.key);
  const rename = new Map(roster.map((b, i) => [b.key, keys[i]]));
  const now = Date.now();
  db.tx(() => synth(3000, 11).forEach((m) => {
    db.insertMatch({
      ...m,
      id: `t${m.id}`,
      ts: now - 86400_000 + Number(m.id),
      a: m.a.map((k) => rename.get(k)!) as [string, string, string],
      b: m.b.map((k) => rename.get(k)!) as [string, string, string],
      map: 'Hard Rock Mine',
    });
  }));
  const { calibration, windowMatches } = refreshModel();
  assert.equal(windowMatches, 3000);
  assert.ok(calibration.calibrated);
  assert.equal(calibration.holdout, 600);
  assert.ok(calibration.logLoss! < 0.6931, `log loss ${calibration.logLoss}`);
  assert.ok(calibration.accuracy! > 0.52, `accuracy ${calibration.accuracy}`);
});
