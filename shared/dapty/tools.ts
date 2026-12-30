/**
 * What the AI may look up while it talks as Dapty. Each tool runs the same engine as the built-in answers, so a figure
 * it states is one the app would show. The input comes from a language model: it is checked here, and a wrong one is
 * answered with what would be right.
 */
import { brawlerName, gameName, getLang, LANGS, t } from '../i18n.ts';
import { freeBrawlers } from '../engine/facts.ts';
import type { Inventory } from '../engine/inventory.ts';
import { tierList } from '../engine/service.ts';
import { MODES } from '../meta/seed.ts';
import type { Brawler, Role } from '../types.ts';
import { answerTo, type DaptyWorld, modeOf, questionsAbout } from './answer.ts';
import { BUFFIE_PULL, LEVEL_UP, levelCost, MAX_POWER, money, PRICE, RANKED, UNLOCK } from './costs.ts';
import { lackBuffies, ratings, stepsFor, total } from './growth.ts';
import { isRanked, type PlayedGame, type Tally, tally, tallyBy } from './record.ts';
import type { Block, DaptyReply, Intent, Part, Topic, Understood } from './types.ts';
import { understand } from './understand.ts';

const ROLES = ['tank', 'assassin', 'damage', 'marksman', 'thrower', 'support', 'controller'] as const satisfies Role[];
const PARTS = ['hyper', 'buffie', 'gear', 'gadget', 'sp'] as const satisfies Part[];
const VIEWS = { review: 'account', next_to_max: 'next', missing_parts: 'parts', trophies: 'trophies', unlock: 'unlock', ranked_requirements: 'ranked' } as const satisfies Record<string, Intent>;
const ABOUT = { value: 'brawler', cost: 'cost', build: 'loadout', counters: 'counter', partners: 'synergy', maps: 'maps' } as const satisfies Record<string, Intent>;
const MODE_KEYS = Object.keys(MODES);

const role = { type: 'string', enum: [...ROLES], description: 'Only this role.' };
const mode = { type: 'string', enum: MODE_KEYS, description: 'One of the six ranked modes.' };
const map = { type: 'string', description: 'A current ranked map, by the name in the list you were given.' };
const brawler = { type: 'string', description: 'A brawler, by either name in the list you were given.' };

/** Their order and wording stay the same from one question to the next, so the API can reuse what it has read. */
export const TOOLS: { name: string; description: string; input_schema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false } }[] = [
  {
    name: 'account',
    description:
      "Looks at the player's whole account. review: how many brawlers are at power 11 and finished, gaps in roles and modes, and what to do first. next_to_max: which brawler to raise to power 11 next, with costs. missing_parts: who should get the next hypercharge, buffie, gear, gadget or star power (give part). trophies: where trophies are easiest to gain. unlock: the best brawlers the player does not own. ranked_requirements: whether the account meets what Diamond and Mythic ask for.",
    input_schema: {
      type: 'object',
      properties: { view: { type: 'string', enum: Object.keys(VIEWS) }, part: { type: 'string', enum: [...PARTS], description: 'For missing_parts: which part. sp is star power.' }, role: { ...role, description: 'For next_to_max: only this role.' } },
      required: ['view'],
      additionalProperties: false,
    },
  },
  {
    name: 'my_brawlers',
    description: "Lists the player's own brawlers, strongest in ranked first: power, place among all brawlers, win rate, trophies, what is missing and what finishing costs. Use it for questions about several of their brawlers at once.",
    input_schema: {
      type: 'object',
      properties: { role, power_from: { type: 'integer', minimum: 1, maximum: 11 }, power_to: { type: 'integer', minimum: 1, maximum: 11 }, limit: { type: 'integer', minimum: 1, maximum: 110, description: 'How many rows; 25 when left out.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'spend_plan',
    description: "Plans what to buy first with the coins and power points the player says they have. The game does not share these amounts, so ask the player when they have not said. Leave out the one that is not limited.",
    input_schema: { type: 'object', properties: { coins: { type: 'integer', minimum: 0 }, power_points: { type: 'integer', minimum: 0 } }, additionalProperties: false },
  },
  {
    name: 'my_games',
    description: "The player's own recent games kept on their device: totals, by brawler, mode and map, and the latest results in order.",
    input_schema: { type: 'object', properties: { brawler, mode, map }, additionalProperties: false },
  },
  {
    name: 'brawler_info',
    description:
      'What the ranked matches say about one brawler. value: win rate, pick rate, place among all brawlers, how it stands in the account. cost: what finishing it still takes. build: star power, gadget, gears, hypercharge. counters: who beats it and whom it beats. partners: best teammates. maps: best and worst current maps. Ask for everything you need in one call.',
    input_schema: {
      type: 'object',
      properties: { brawler, about: { type: 'array', items: { type: 'string', enum: Object.keys(ABOUT) }, minItems: 1 }, map: { ...map, description: 'With value: how it does on this map.' }, mode: { ...mode, description: 'With value: how it does in this mode.' } },
      required: ['brawler', 'about'],
      additionalProperties: false,
    },
  },
  {
    name: 'compare_brawlers',
    description: 'Compares two to four brawlers as an investment: win rate, place among all brawlers, strong maps, cost to finish. With two, also how they do against each other.',
    input_schema: { type: 'object', properties: { brawlers: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4 } }, required: ['brawlers'], additionalProperties: false },
  },
  {
    name: 'strong_brawlers',
    description: 'The strongest brawlers in ranked now: on one map, in one mode, or everywhere when both are left out. Says for each whether the player has it at power 11.',
    input_schema: { type: 'object', properties: { map, mode, role }, additionalProperties: false },
  },
];

export interface ToolAsk {
  tool: string;
  input: unknown;
  inventory: Inventory | null;
  mains: string[];
  record: PlayedGame[];
}
export interface ToolReply {
  text: string;
  /** Brawlers the result is about, for the faces under the answer. */
  brawlers: string[];
  next: string[];
  topic: Topic | null;
  error?: boolean;
}

const num = (x: number) => x.toLocaleString('en-US');
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/** An answer as plain lines: what the AI reads, of a tool result and of the earlier talk. */
export function plain(blocks: Block[], name: (k: string) => string): string {
  return blocks
    .map((b) => {
      switch (b.kind) {
        case 'lead':
        case 'text':
        case 'prose':
          return b.text;
        case 'stats':
          return b.items.map((s) => `${s.label} ${s.value}${s.note ? ` (${s.note})` : ''}`).join(' | ');
        case 'brawlers':
          return [b.head && `${b.head}:`, ...b.rows.map((r) => `- ${[name(r.brawler), r.title, ...r.lines, r.value].filter(Boolean).join(' | ')}`)].filter(Boolean).join('\n');
        case 'costs':
          return [...b.rows, b.total].map((r) => `- ${r.label}: ${money(r)}`).join('\n') + (b.note ? `\n${b.note}` : '');
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join('\n');
}
/** The AI's words as a turn of the talk: the brawlers it named can be opened, and the talk goes on from the last look-up. */
export function replyOf(text: string, o: { q: string; topic: Topic | null; roster: Brawler[] }, looked: Pick<ToolReply, 'brawlers' | 'next' | 'topic'>[] = []): DaptyReply {
  const seen = new Set(looked.flatMap((r) => r.brawlers));
  const faces = understand(text, o.roster, []).brawlers.filter((k) => seen.has(k)).slice(0, 6);
  const topic = looked.findLast((r) => r.topic)?.topic ?? o.topic;
  // What to ask next is about the brawler the answer is about, not about the first one that was looked up.
  const first = faces[0] ? o.roster.find((b) => b.key === faces[0]) : undefined;
  const on = first && questionsAbout(brawlerName(first, first.key));
  return {
    blocks: [{ kind: 'prose', text }, ...(faces.length ? [{ kind: 'faces' as const, brawlers: faces }] : [])],
    next: (on ? [on.build, on.cost, on.counter, on.maps] : (looked.findLast((r) => r.next.length)?.next ?? [])).filter((x) => x !== o.q),
    topic: faces[0] ? { ...topic, brawler: faces[0] } : topic,
  };
}
const keysOf = (r: DaptyReply) => [...(r.topic?.brawler ? [r.topic.brawler] : []), ...r.blocks.flatMap((b) => (b.kind === 'brawlers' ? b.rows.map((x) => x.brawler) : []))];

class Wrong extends Error {}

export function runTool(world: DaptyWorld, ask: ToolAsk): ToolReply {
  try {
    return run(world, ask);
  } catch (e) {
    if (e instanceof Wrong) return { text: e.message, brawlers: [], next: [], topic: null, error: true };
    throw e;
  }
}

function run(world: DaptyWorld, ask: ToolAsk): ToolReply {
  const { model, roster } = world;
  const inv = ask.inventory && Object.keys(ask.inventory.brawlers).length ? ask.inventory : null;
  const given = (typeof ask.input === 'object' && ask.input !== null ? ask.input : {}) as Record<string, unknown>;
  const byKey = new Map(roster.map((b) => [b.key, b]));
  const name = (k: string) => brawlerName(byKey.get(k), k);

  // ---------- reading the input ----------
  const oneOf = <T extends string>(key: string, allowed: readonly T[]): T | null => {
    const v = given[key];
    if (v === undefined || v === null || v === '') return null;
    if (!allowed.includes(v as T)) throw new Wrong(`${key} must be one of: ${allowed.join(', ')}`);
    return v as T;
  };
  const whole = (key: string, max: number): number | null => {
    const v = given[key];
    if (v === undefined || v === null || v === '') return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0) throw new Wrong(`${key} must be a whole number of 0 or more`);
    return Math.min(n, max);
  };
  const same = (a: string, b: string) => a.toLowerCase().replace(/[\s.&'-]/g, '') === b.toLowerCase().replace(/[\s.&'-]/g, '');
  const toBrawler = (v: unknown): string => {
    const s = String(v ?? '').trim().slice(0, 60);
    const key = roster.find((b) => same(b.key, s) || same(b.name, s) || same(b.ko, s))?.key ?? (s ? understand(s, roster, []).brawlers[0] : undefined);
    if (!key) throw new Wrong(`No brawler is called "${s}". Use a name from the list you were given.`);
    return key;
  };
  const toMap = (): string | null => {
    const s = String(given.map ?? '').trim().slice(0, 80);
    if (!s) return null;
    const found = world.maps.find((m) => same(m, s) || same(gameName(m), s)) ?? understand(s, roster, world.maps).map;
    if (!found) throw new Wrong(`"${s}" is not a current ranked map. Current maps: ${world.maps.map(gameName).join(', ')}`);
    return found;
  };

  // ---------- shared pieces ----------
  const engine = (read: Partial<Understood> & { intent: Intent }) => answerTo(world, { inventory: inv, mains: ask.mains, record: ask.record }, read);
  const say = (...rs: DaptyReply[]): ToolReply => ({
    text: rs.map((r) => plain(r.blocks, name)).join('\n\n'),
    brawlers: [...new Set(rs.flatMap(keysOf))],
    next: rs.at(-1)?.next ?? [],
    topic: rs.at(-1)?.topic ?? null,
  });
  const list = (text: string, brawlers: string[], topic: Topic | null = null): ToolReply => ({ text, brawlers, next: [], topic });
  const place = (k: string, rate: ReturnType<typeof ratings>) => t(`상위 ${Math.max(1, Math.round((1 - (rate.get(k)?.pct ?? 0)) * 100))}%`, `top ${Math.max(1, Math.round((1 - (rate.get(k)?.pct ?? 0)) * 100))}%`);
  const missing = (k: string) => [...stepsFor(inv!, roster, k).filter((s) => s.kind !== 'level').map((s) => s.label), ...(lackBuffies(inv!, k).length ? [t(`버피 ${lackBuffies(inv!, k).length}개`, `${lackBuffies(inv!, k).length} buffies`)] : [])];

  switch (ask.tool) {
    case 'account': {
      const view = oneOf('view', Object.keys(VIEWS) as (keyof typeof VIEWS)[]);
      if (!view) throw new Wrong(`view must be one of: ${Object.keys(VIEWS).join(', ')}`);
      const part = oneOf('part', PARTS);
      if (view === 'missing_parts' && !part) throw new Wrong(`missing_parts needs part: ${PARTS.join(', ')}`);
      return say(engine({ intent: VIEWS[view], part, role: view === 'next_to_max' ? oneOf('role', ROLES) : null }));
    }
    case 'spend_plan':
      return say(engine({ intent: 'budget', coins: whole('coins', 9_999_999), pp: whole('power_points', 9_999_999) }));
    case 'brawler_info': {
      const k = toBrawler(given.brawler);
      const asked = (Array.isArray(given.about) ? given.about : [given.about]).filter((x): x is keyof typeof ABOUT => typeof x === 'string' && x in ABOUT);
      const about = [...new Set(asked.length ? asked : (['value'] as const))];
      return { ...say(...about.map((a) => engine({ intent: ABOUT[a], brawlers: [k], ...(a === 'value' ? { map: toMap(), mode: oneOf('mode', MODE_KEYS) } : {}) }))), topic: { brawler: k } };
    }
    case 'compare_brawlers': {
      const keys = [...new Set((Array.isArray(given.brawlers) ? given.brawlers : []).slice(0, 4).map(toBrawler))];
      if (keys.length < 2) throw new Wrong('brawlers needs two to four different names');
      return say(...(keys.length === 2 ? [engine({ intent: 'versus', brawlers: keys })] : []), engine({ intent: 'compare', brawlers: keys }));
    }
    case 'my_brawlers': {
      if (!inv) return say(engine({ intent: 'account' }));
      const only = oneOf('role', ROLES);
      const from = whole('power_from', 11) ?? 1;
      const to = whole('power_to', 11) ?? 11;
      const rate = ratings(model, roster, world.maps);
      const mine = Object.entries(inv.brawlers)
        .filter(([k, o]) => byKey.has(k) && o.power >= from && o.power <= to && (!only || byKey.get(k)!.role === only))
        .sort((a, b) => (rate.get(b[0])?.pct ?? 0) - (rate.get(a[0])?.pct ?? 0));
      const shown = mine.slice(0, whole('limit', 110) || 25);
      const rows = shown.map(([k, o]) => {
        const steps = stepsFor(inv, roster, k);
        const lack = missing(k);
        const own = tally(ask.record.filter((g) => g.brawler === k));
        return `- ${[
          name(k),
          t(`파워 ${o.power}`, `power ${o.power}`),
          place(k, rate),
          t(`승률 ${pct(model.wrGlobal(k))}`, `${pct(model.wrGlobal(k))} won`),
          o.trophies > 0 && t(`트로피 ${num(o.trophies)}`, `${num(o.trophies)} trophies`),
          lack.length > 0 && t(`없음: ${lack.join(', ')}`, `lacks: ${lack.join(', ')}`),
          steps.length > 0 && t(`완성까지 ${money(total(steps))}`, `${money(total(steps))} to finish`),
          own.games > 0 && t(`내 전적 ${own.games}판 ${own.wins}승`, `own games ${own.wins} of ${own.games} won`),
        ]
          .filter(Boolean)
          .join(' | ')}`;
      });
      return list([mine.length > shown.length ? t(`조건에 맞는 내 브롤러 ${mine.length}명 중 ${shown.length}명`, `${mine.length} of the player's brawlers match, ${shown.length} shown`) : t(`조건에 맞는 내 브롤러 ${mine.length}명`, `${mine.length} of the player's brawlers match`), ...rows].join('\n'), shown.map(([k]) => k));
    }
    case 'my_games': {
      const k = given.brawler ? toBrawler(given.brawler) : null;
      const m = oneOf('mode', MODE_KEYS);
      const where = toMap();
      const mine = ask.record.filter((g) => (!k || g.brawler === k) && (!m || g.mode === m) && (!where || g.map === where));
      if (!mine.length) return say(engine({ intent: 'record', brawlers: k ? [k] : [], mode: m, map: where }));
      const line = (label: string, x: Tally) => `- ${label}: ${t(`${x.games}판 ${x.wins}승 (${pct(x.rate)})`, `${x.wins} of ${x.games} won (${pct(x.rate)})`)}`;
      const group = (head: string, of: (g: PlayedGame) => string, label: (id: string) => string, most: number) => {
        const rows = [...tallyBy(mine, of)].filter(([id]) => id).sort((a, b) => b[1].games - a[1].games).slice(0, most);
        return rows.length > 1 || (rows.length === 1 && !k && !m && !where) ? [head, ...rows.map(([id, x]) => line(label(id), x))] : [];
      };
      const modeName = (id: string) => modeOf(id);
      const days = Math.max(1, Math.round((Date.now() - mine.at(-1)!.t) / 86400_000));
      const text = [
        t(`최근 ${days}일 동안 이 기기에 모인 전적`, `Games kept on this device over the last ${days} days`),
        line(t('전체', 'All'), tally(mine)),
        ...(mine.some(isRanked) ? [line(t('경쟁전', 'Ranked'), tally(mine.filter(isRanked)))] : []),
        ...group(t('브롤러별', 'By brawler'), (g) => g.brawler, (id) => `${name(id)}${byKey.has(id) ? t(` (전체 평균 ${pct(model.wrGlobal(id))})`, ` (average ${pct(model.wrGlobal(id))})`) : ''}`, 15),
        ...group(t('모드별', 'By mode'), (g) => g.mode, modeName, 10),
        ...group(t('맵별', 'By map'), (g) => g.map, gameName, 12),
        t('최근 판부터', 'Latest first'),
        ...mine.slice(0, 10).map((g) => `- ${name(g.brawler)}, ${modeName(g.mode)}${g.map ? `, ${gameName(g.map)}` : ''}: ${g.win === 1 ? t('승', 'won') : g.win === -1 ? t('패', 'lost') : t('무', 'drawn')}`),
      ].join('\n');
      return list(text, [...tallyBy(mine, (g) => g.brawler).keys()], k ? { brawler: k } : null);
    }
    case 'strong_brawlers': {
      const where = toMap();
      const m = oneOf('mode', MODE_KEYS) ?? (where ? (model.stats.mapMode.get(where) ?? null) : null);
      const only = oneOf('role', ROLES);
      const rows = tierList(model, roster, { map: where, mode: m }).filter((r) => r.sample >= 30 && (!only || byKey.get(r.brawler)?.role === only));
      if (!rows.length) return say(engine({ intent: 'pick', map: where, mode: m, role: only }));
      const matches = where ? model.stats.mapMatches.get(where) : m ? model.stats.modeMatches.get(m) : model.stats.matches;
      const state = (k: string) => {
        const o = inv?.brawlers[k];
        return !inv ? null : !o ? t('미보유', 'not owned') : o.power >= MAX_POWER ? t('내 만렙', 'power 11 in this account') : t(`내 파워 ${o.power}`, `power ${o.power} in this account`);
      };
      const lent = freeBrawlers();
      const shown = rows.slice(0, 15);
      return list(
        [
          `${where ? `${gameName(where)}${m ? ` (${modeOf(m)})` : ''}` : m ? modeOf(m) : t('경쟁전 전체', 'All ranked maps')}: ${t(`최근 ${world.windowDays}일 경쟁전 ${num(matches ?? 0)}판`, `${num(matches ?? 0)} ranked matches of the last ${world.windowDays} days`)}`,
          ...shown.map((r, i) => `${i + 1}. ${[name(r.brawler), t(`승률 ${pct(r.winRate)}`, `${pct(r.winRate)} won`), t(`픽률 ${pct(r.pickRate)}`, `picked ${pct(r.pickRate)}`), t(`${num(r.sample)}판`, `${num(r.sample)} games`), t(`${r.tier}티어`, `Tier ${r.tier}`), state(r.brawler), lent.includes(r.brawler) && t('이번 시즌 무료 만렙', 'Free at power 11 this season')].filter(Boolean).join(' | ')}`),
        ].join('\n'),
        shown.map((r) => r.brawler),
        where || m ? { map: where ?? undefined, mode: m ?? undefined } : null,
      );
    }
    default:
      throw new Wrong(`There is no tool called ${String(ask.tool).slice(0, 40)}.`);
  }
}

export type BriefAsk = Pick<ToolAsk, 'inventory' | 'mains'>;
/**
 * What the AI is told before the talk. It names nobody: neither the player's name nor the tag is in it. The free plan
 * allows few tokens a minute, so the names are given in the player's language only.
 */
export function brief(world: DaptyWorld, ask: BriefAsk): string {
  const { model, roster } = world;
  const ko = getLang() === 'ko';
  const inv = ask.inventory && Object.keys(ask.inventory.brawlers).length ? ask.inventory : null;
  const byKey = new Map(roster.map((b) => [b.key, b]));
  const owned = inv ? Object.values(inv.brawlers) : [];
  const mapsOf = (m: string) => world.maps.filter((x) => model.stats.mapMode.get(x) === m).map(gameName);
  const liked = ask.mains.filter((k) => byKey.has(k)).slice(0, 20);
  const steps = Object.entries(LEVEL_UP).filter(([l]) => Number(l) >= 7).map(([l, [c, p]]) => `${Number(l) - 1}→${l}: ${num(c)} coins, ${num(p)} power points`);
  return `You are Dapty (댑티), the helper inside DraftLab, an app for people who play ranked in Brawl Stars. You talk with one player about growing their account: whom to raise next, where coins and power points go, what to play on which map, what their own games show.

<figures>
Every number, ranking, price or build you state comes from a tool result in this conversation or from the facts below. The game changes with every update, so what you remember about it (stats, abilities, tiers, prices, new brawlers) may be wrong: look it up, and when no tool has it, say you do not know. Look things up before you answer; call several tools at once when one does not depend on another.
The tools count official ranked matches of the last ${world.windowDays} days: ${num(model.stats.matches)} so far.${model.stats.matches < 5000 ? ' That is few, so tell the player that the order can still change.' : ''} They cover six modes only, nothing from Showdown or Duels. A win rate over few games says little; say so when it matters.
"${ko ? '상위 8%' : 'top 8%'}" beside a brawler is its place among all brawlers in ranked now, from meta, maps and win rate together.
</figures>

<facts>
Prices: ${steps.join('; ')}. Power 1 to 11 in all: ${num(levelCost(1).coins)} coins and ${num(levelCost(1).pp)} power points. Gadget ${num(PRICE.gadget)} coins (from power ${UNLOCK.gadget}), gear ${num(PRICE.gear)} (from power ${UNLOCK.gear}), star power ${num(PRICE.sp)} (from power ${UNLOCK.sp}), hypercharge ${num(PRICE.hyper)} (at power ${UNLOCK.hyper}). A pull at the buffie machine: ${num(BUFFIE_PULL.coins)} coins and ${num(BUFFIE_PULL.pp)} power points, and which buffie comes out is luck. As of December 2026.
Ranked: since November 2026 every rank takes only power 11 brawlers. Diamond and Mythic ask for ${RANKED.brawlers} of them; ${RANKED.free} maxed brawlers are lent to everybody each season${freeBrawlers().length ? ` (now: ${freeBrawlers().map((k) => brawlerName(byKey.get(k), k)).join(', ')}; usable in ranked without owning them, only until the season ends)` : ''}; ranked opens at ${num(RANKED.trophies)} trophies.
A brawler is finished for ranked with power 11, a gadget, a star power, two gears and its hypercharge.
Unknown to you: how many coins the player has (ask when it matters), what quests, passes and shop offers pay, and coming updates.
</facts>

<player>
${inv ? `The account is loaded: ${owned.length} brawlers, ${owned.filter((o) => o.power >= MAX_POWER).length} at power 11.` : 'No account is loaded, so tools about the account have nothing to show. For advice about their own brawlers, tell them to load it with their player tag in the profile tab.'}${liked.length ? ` Marked as favourites: ${liked.map((k) => brawlerName(byKey.get(k), k)).join(', ')}.` : ''}
</player>

<writing>
Answer in ${ko ? 'Korean, in a warm and plain 해요체. Use the Korean names of brawlers, maps and modes from the lists' : LANGS.find((l) => l.id === getLang())!.english}${ko || getLang() === 'en' ? '' : ', and keep the names of brawlers and maps in English as they are listed'}. The player reads on a phone: say the answer in the first sentence, then the few figures and reasons that carry it. Two to five short sentences are enough for most questions; use a short list when you name several brawlers. Lines that start with "- " and **bold** are shown as such; headings, tables, links and emoji are not.
Explain the reason in the player's terms, not where it came from: no tool names and no talk of data sources. Write the names of brawlers exactly as the list and the tools do. The player may be young: keep it fit for all ages and never ask for personal details. If a question has nothing to do with Brawl Stars, say in one friendly sentence what you can help with.
</writing>

<names>
Brawlers: ${roster.map((b) => (ko ? b.ko : b.name)).join(', ')}
Current ranked maps: ${Object.keys(MODES)
    .map((m) => [modeOf(m), mapsOf(m)] as const)
    .filter(([, xs]) => xs.length)
    .map(([m, xs]) => `${m}: ${xs.join(', ')}`)
    .join('; ')}
</names>`;
}
