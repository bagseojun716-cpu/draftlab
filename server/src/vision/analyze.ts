import { t } from '../../../shared/i18n.ts';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import type { Brawler, VisionResult } from '../../../shared/types.ts';
import { config } from '../config.ts';
import { MODES } from '../../../shared/meta/seed.ts';
import { getMaps, getRoster } from '../db.ts';

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

export const visionAvailable = () =>
  config.visionEnabled && !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['screen', 'mode', 'map', 'firstPick', 'turn', 'bans', 'ally', 'enemy', 'notes'],
  properties: {
    screen: { type: 'string', enum: ['ban_phase', 'pick_phase', 'map_select', 'result', 'not_draft'] },
    mode: { type: 'string', description: 'Mode id from the list, or "" if unknown.' },
    map: { type: 'string', description: 'Map name, or "" if unknown.' },
    firstPick: { type: 'string', enum: ['ally', 'enemy', 'unknown'] },
    turn: { type: 'string', enum: ['ally', 'enemy', 'unknown'] },
    bans: { type: 'array', items: { type: 'string' } },
    ally: { type: 'array', items: { type: 'string' } },
    enemy: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
} as const;

const Parsed = z.object({
  screen: z.enum(['ban_phase', 'pick_phase', 'map_select', 'result', 'not_draft']),
  mode: z.string(),
  map: z.string(),
  firstPick: z.enum(['ally', 'enemy', 'unknown']),
  turn: z.enum(['ally', 'enemy', 'unknown']),
  bans: z.array(z.string()),
  ally: z.array(z.string()),
  enemy: z.array(z.string()),
  notes: z.string(),
});

function systemPrompt(roster: Brawler[]): string {
  // Kept byte-stable for a given roster so the prefix can be cached.
  const names = roster.map((b) => `${b.key} (${b.ko})`).join(', ');
  const maps = getMaps()
    .map((m) => `${m.name} [${m.mode}]`)
    .join(', ');
  return [
    'You read screenshots of the Brawl Stars ranked draft (ban/pick) screen for a draft-assistant app.',
    'Report only what is actually visible. Never guess a brawler that is not clearly shown.',
    '',
    'Rules:',
    '- "ally" is the team of the player who took the screenshot (normally the blue team, usually on the left or bottom). "enemy" is the other (red) team.',
    '- ally/enemy: brawlers that are LOCKED IN, in pick order. Ignore brawlers that are only hovered/previewed, and empty slots.',
    '- bans: every banned brawler visible (crossed out / in ban slots), from both teams.',
    '- firstPick: which team picks first if it can be inferred (the team with pick #1), else "unknown".',
    '- turn: which team is currently picking or banning, if a timer/highlight shows it, else "unknown".',
    '- Write brawler names using the KEY spelling from the roster below (upper-case English). If a brawler is not in the roster, write its name as it appears.',
    `- mode: one of ${Object.keys(MODES).join(', ')} or "".`,
    '- map: use the spelling from the map list if it matches, else write what is shown, or "".',
    '- If the image is not a draft screen, set screen to "not_draft" and leave the lists empty.',
    '- notes: at most one short sentence about anything uncertain, else "".',
    '',
    `Roster: ${names}`,
    '',
    `Known maps: ${maps}`,
  ].join('\n');
}

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9가-힣]/g, '');

function matcher(roster: Brawler[]) {
  const idx = new Map<string, string>();
  for (const b of roster) {
    idx.set(norm(b.key), b.key);
    idx.set(norm(b.ko), b.key);
    idx.set(norm(b.name), b.key);
  }
  return (raw: string): string | null => {
    const n = norm(raw);
    if (!n) return null;
    if (idx.has(n)) return idx.get(n)!;
    // forgiving: unique prefix match (e.g. "LARRY" -> "LARRY & LAWRIE")
    const hits = [...idx.entries()].filter(([k]) => k.startsWith(n) || n.startsWith(k));
    const uniq = new Set(hits.map(([, v]) => v));
    return uniq.size === 1 ? [...uniq][0] : null;
  };
}

export async function analyzeScreenshot(dataUrl: string): Promise<VisionResult> {
  const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/s.exec(dataUrl);
  if (!m) throw new Error(t('이미지 형식이 올바르지 않습니다 (data URL png/jpeg/webp).', 'The image format is wrong (data URL png/jpeg/webp).'));
  const mediaType = m[1] as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  const roster = getRoster();
  const t0 = Date.now();

  const response = await getClient().beta.messages.create({
    model: config.visionModel,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: config.visionEffort, format: { type: 'json_schema', schema: SCHEMA } },
    system: [{ type: 'text', text: systemPrompt(roster), cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: m[2] } },
          { type: 'text', text: 'Read this draft screen.' },
        ],
      },
    ],
  });

  if (response.stop_reason === 'refusal') throw new Error(t('모델이 이 이미지 분석을 거절했습니다.', 'The model declined to analyse this image.'));
  if (response.stop_reason === 'max_tokens') throw new Error(t('응답이 잘렸습니다. 다시 시도하세요.', 'The answer was cut off. Please try again.'));
  const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  const parsed = Parsed.parse(JSON.parse(text));

  const match = matcher(roster);
  const unmatched: string[] = [];
  const mapList = (xs: string[]) =>
    xs
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => {
        const k = match(x);
        if (!k) unmatched.push(x);
        return k;
      })
      .filter((k): k is string => !!k);

  const side = (v: string) => (v === 'ally' || v === 'enemy' ? v : null);
  return {
    screen: parsed.screen,
    mode: parsed.mode in MODES ? parsed.mode : null,
    map: parsed.map || null,
    firstPick: side(parsed.firstPick),
    turn: side(parsed.turn),
    bans: mapList(parsed.bans),
    ally: mapList(parsed.ally).slice(0, 3),
    enemy: mapList(parsed.enemy).slice(0, 3),
    unmatched,
    notes: parsed.notes,
    model: response.model,
    ms: Date.now() - t0,
  };
}
