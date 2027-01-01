/**
 * Reads the title of the draft screen, the mode in large letters and the map name under it, without any teaching:
 * every known name is drawn with Lilita One (an open font the game's titles closely resemble) and laid over the white
 * lettering on screen. The game sets its letters closer together than the font does, so a name may stretch and shrink
 * along its length (dynamic time warping over the columns) instead of having to fit as a whole.
 * The mode settles what the small letters leave open: only its own maps can be the answer.
 *
 * The game can be set to any language, so the names are drawn in every language they are known in (shared/meta/titles.ts).
 * For the others, and for lettering unlike these fonts, the title itself is remembered once the player has chosen its map.
 */
import '@fontsource/lilita-one';
import { MODES } from '../../../shared/meta/seed.ts';
import type { TitleNames } from '../../../shared/meta/titles.ts';
import { type FrameSource, frameSize } from './recognizer.ts';

/** Height the lettering is brought to; its width follows. */
const H = 20;
/** Pixels per unit of a screen 900 high, for cutting the letters out. */
const S = 3;
/** Title areas in pixels at a screen height of 900, from the left edge. */
const MAP_AREA = { x: 808, y: 54, w: 318, h: 40 };
const MODE_AREA = { x: 808, y: 4, w: 290, h: 50 };
// The right names score 0.79 and up on the reference shots at any size down to 400 lines, wrong ones up to 0.54. On titles
// painted for all 24 ranked maps a name missing from the list reached 0.65 with another one's.
export const MAP_MIN = 0.66;
export const MAP_MARGIN = 0.08;
const PAIR_MARGIN = 0.05;
/** A map name must reach this by itself, and a mode this to be thought of at all. */
const MAP_LEAST = 0.6;
const HEAD_LEAST = 0.45;
/** Another language's name for a mode may look much like the one on screen ("BRAWLBALL"), but not better than the right one. */
const HEAD_BEHIND = 0.1;
/** Without a readable mode. */
const ALONE_MIN = 0.72;
const ALONE_MARGIN = 0.1;
export const MODE_MIN = 0.6;
export const MODE_MARGIN = 0.1;
/** How far a name may be stretched locally, as a share of its length. */
const BAND = 0.025;

/** Columns of ink, H values each. */
interface Letters {
  cols: Float32Array;
  n: number;
  /** width / height of the lettering */
  ratio: number;
}
export interface Fit {
  name: string;
  score: number;
}
export interface MapRead {
  map: string | null;
  best: string | null;
  score: number;
  second: string | null;
  secondScore: number;
  /** The mode over the map name, when it could be read. */
  mode: string | null;
  /** The language each was read in; "own" = a title the player has named before. */
  lang: string | null;
  modeLang: string | null;
}

const canvas = () => document.createElement('canvas');
const work = canvas();
const wctx = work.getContext('2d', { willReadFrequently: true })!;
const small = canvas();
const sctx = small.getContext('2d', { willReadFrequently: true })!;

/** Crops the lettering tightly and brings it to H lines. */
function letters(ink: Float32Array, w: number, h: number): Letters | null {
  let x0 = w;
  let x1 = -1;
  let y0 = h;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (ink[y * w + x] > 0.5) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  if (x1 < 0 || bw < 20 || bh < 8) return null;
  const n = Math.max(8, Math.round((bw / bh) * H));
  // Area averages: the letters keep their grey edges, whatever size they came in.
  const cols = new Float32Array(n * H);
  for (let c = 0; c < n; c++)
    for (let r = 0; r < H; r++) {
      const xa = x0 + (c * bw) / n;
      const xb = x0 + ((c + 1) * bw) / n;
      const ya = y0 + (r * bh) / H;
      const yb = y0 + ((r + 1) * bh) / H;
      let s = 0;
      let k = 0;
      for (let y = Math.floor(ya); y < yb; y++)
        for (let x = Math.floor(xa); x < xb; x++) {
          s += ink[Math.min(h - 1, y) * w + Math.min(w - 1, x)];
          k++;
        }
      cols[c * H + r] = k ? s / k : 0;
    }
  return { cols, n, ratio: bw / bh };
}

/** How well two letterings agree when one may stretch along the other: 1 = the same, about 0 = nothing in common. */
function agreement(a: Letters, b: Letters): number {
  const { n } = a;
  const m = b.n;
  const band = Math.max(2, Math.ceil(n * BAND));
  const INF = 1e9;
  let prev = new Float32Array(m).fill(INF);
  let cur = new Float32Array(m).fill(INF);
  for (let i = 0; i < n; i++) {
    const mid = (i * (m - 1)) / Math.max(1, n - 1);
    const from = Math.max(0, Math.floor(mid - band));
    const to = Math.min(m - 1, Math.ceil(mid + band));
    cur.fill(INF);
    for (let j = from; j <= to; j++) {
      let d = 0;
      for (let r = 0; r < H; r++) {
        const x = a.cols[i * H + r] - b.cols[j * H + r];
        d += x * x;
      }
      const back = i === 0 && j === 0 ? 0 : Math.min(j > 0 && i > 0 ? prev[j - 1] : INF, (i > 0 ? prev[j] : INF) + STRETCH, (j > 0 ? cur[j - 1] : INF) + STRETCH);
      cur[j] = back + d;
    }
    [prev, cur] = [cur, prev];
  }
  let ea = 0;
  let eb = 0;
  for (const v of a.cols) ea += v * v;
  for (const v of b.cols) eb += v * v;
  return 1 - prev[m - 1] / ((ea + eb) / 2 + 1e-6);
}
/** What one step off the diagonal costs, in units of a column's ink. */
const STRETCH = 0.35;

type Template = { name: string; lang: string; g: Letters };
let mapNames: (Template & { mode: string | null })[] = [];
let modeNames: Template[] = [];
let builtFor = '';
let turns = 0;

/** Lilita One has the letters of every European language; for the rest the game uses a plain bold face, like these. */
const LATIN = /^[\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\s]+$/u;
const fontOf = (name: string) => (LATIN.test(name) ? '60px "Lilita One"' : '600 60px "IBM Plex Sans KR", sans-serif');

/** One name as the game draws it: each letter with a dark rim over the letter before. */
function draw(name: string): Letters | null {
  const size = 60;
  const font = fontOf(name);
  wctx.font = font;
  const w = Math.ceil(wctx.measureText(name).width) + 40;
  const h = 120;
  work.width = w;
  work.height = h;
  wctx.fillStyle = '#000';
  wctx.fillRect(0, 0, w, h);
  wctx.font = font;
  wctx.textBaseline = 'alphabetic';
  wctx.lineJoin = 'round';
  wctx.lineWidth = size * RIM;
  let x = 20;
  for (const ch of name.normalize('NFC')) {
    wctx.strokeStyle = '#000';
    wctx.strokeText(ch, x, 80);
    wctx.fillStyle = '#fff';
    wctx.fillText(ch, x, 80);
    x += wctx.measureText(ch).width;
  }
  const d = wctx.getImageData(0, 0, w, h).data;
  const ink = new Float32Array(w * h);
  for (let i = 0; i < ink.length; i++) ink[i] = d[i * 4] / 255;
  return letters(ink, w, h);
}
const RIM = 0.1;

const drawn = new Map<string, Letters | null>();
async function drawAll(rows: { name: string; lang: string; text: string }[]): Promise<Template[]> {
  await Promise.all([...new Set(rows.map((r) => r.text))].filter((x) => !drawn.has(x)).map((x) => document.fonts.load(fontOf(x), x)));
  return rows.flatMap(({ name, lang, text }) => {
    if (!drawn.has(text)) drawn.set(text, draw(text));
    const g = drawn.get(text);
    return g ? [{ name, lang, g }] : [];
  });
}

/** Prepares the names; call again when the list of maps or of languages grows. */
export async function prepareMapNames(maps: { name: string; mode: string | null }[], others: TitleNames[] = []): Promise<void> {
  const langs: TitleNames[] = [{ lang: 'en', modes: Object.fromEntries(Object.entries(MODES).map(([id, m]) => [id, m.en])), maps: Object.fromEntries(maps.map((m) => [m.name, m.name])) }, ...others];
  const key = JSON.stringify([maps.map((m) => [m.name, m.mode]).sort(), langs]);
  const turn = ++turns;
  if (key === builtFor) return;
  const modeOf = new Map(maps.map((m) => [m.name, m.mode]));
  const m = await drawAll(langs.flatMap((l) => Object.entries(l.maps).filter(([en]) => modeOf.has(en)).map(([en, text]) => ({ name: en, lang: l.lang, text }))));
  const md = await drawAll(langs.flatMap((l) => Object.entries(l.modes).map(([id, text]) => ({ name: id, lang: l.lang, text: text.toLocaleUpperCase(l.lang) }))));
  // A later call has more names; whichever is ready last must not undo it.
  if (turn !== turns) return;
  mapNames = m.map((x) => ({ ...x, mode: modeOf.get(x.name) ?? null }));
  modeNames = md;
  builtFor = key;
  last = null;
}

// ---------- titles the player has named ----------
interface Taught {
  map: string;
  mode: string | null;
  /** The lettering of the map name and of the mode. */
  g: Letters;
  top: Letters | null;
}
const TAUGHT_KEY = 'draftlab.titlePictures';
/** The same title seen again agrees far better than a drawn name does. */
const TAUGHT_MIN = 0.82;
const MOST_TAUGHT = 60;
type Packed = [number, number, string];
const pack = (l: Letters): Packed => [l.n, Math.round(l.ratio * 1000) / 1000, btoa(String.fromCharCode(...Array.from(l.cols, (v) => Math.round(v * 255))))];
const unpack = ([n, ratio, b]: Packed): Letters => ({ n, ratio, cols: Float32Array.from(atob(b), (c) => c.charCodeAt(0) / 255) });
let taught: Taught[] | null = null;
function taughtTitles(): Taught[] {
  if (taught) return taught;
  taught = [];
  try {
    const rows = JSON.parse(localStorage.getItem(TAUGHT_KEY) ?? '[]') as { map: string; mode: string | null; g: Packed; top: Packed | null }[];
    taught = rows.map((r) => ({ map: r.map, mode: r.mode, g: unpack(r.g), top: r.top && unpack(r.top) }));
  } catch {
    /* nothing kept, or not readable: it is learned anew */
  }
  return taught;
}

/** The title read last: how it was read, and for how many frames it has looked the same. */
let last: { at: number; same: number; g: Letters | null; top: Letters | null; read: MapRead } | null = null;
/** The player chooses while the title is on screen; an older one may belong to another match. */
const TEACH_MS = 6000;

/**
 * The player says which map the title on screen names. It is remembered when the title could not be read, or was only
 * known from an earlier choice (which is then corrected). A mode that was read rules out maps of other modes.
 */
export function teachTitle(map: string, mode: string | null): boolean {
  if (!last?.g || last.same < 2 || performance.now() - last.at > TEACH_MS) return false;
  const { g, top, read } = last;
  if (read.map && read.lang !== 'own') return false;
  if (read.mode && read.modeLang !== 'own' && mode && read.mode !== mode) return false;
  const rest = taughtTitles()
    .filter((x) => fit(g, x.g) < TAUGHT_MIN)
    .map((x) => (top && x.top && x.mode !== mode && fit(top, x.top) >= TAUGHT_MIN ? { ...x, top: null } : x));
  taught = [...rest, { map, mode, g, top }].slice(-MOST_TAUGHT);
  last = null;
  try {
    localStorage.setItem(TAUGHT_KEY, JSON.stringify(taught.map((x) => ({ map: x.map, mode: x.mode, g: pack(x.g), top: x.top && pack(x.top) }))));
  } catch {
    /* full or blocked: it holds until the page closes */
  }
  return true;
}

/** The white lettering in one area of the frame. */
function cut(src: FrameSource, area: typeof MAP_AREA): Letters | null {
  const k = frameSize(src).h / 900;
  const w = (small.width = area.w * S);
  const h = (small.height = area.h * S);
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(src, area.x * k, area.y * k, area.w * k, area.h * k, 0, 0, w, h);
  const d = sctx.getImageData(0, 0, w, h).data;
  const ink = new Float32Array(w * h);
  // White against any banner colour. A dimmed screen has a darker white, so it is measured, not assumed.
  const count = new Uint32Array(256);
  for (let i = 0; i < ink.length; i++) count[Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])]++;
  let white = 255;
  for (let seen = 0; white > 0 && (seen += count[white]) < ink.length * 0.015; ) white--;
  if (white < 120) return null;
  for (let i = 0; i < ink.length; i++) {
    const v = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) / white;
    ink[i] = Math.min(1, Math.max(0, (v - 0.62) / 0.33));
  }
  return letters(clean(ink, w, h), w, h);
}

const lengthFit = (a: Letters, b: Letters) => Math.exp(-2 * Math.abs(Math.log(a.ratio / b.ratio)));
const fit = (a: Letters, b: Letters) => agreement(a, b) * lengthFit(a, b);

/** The best fit for each name, over all languages, best first. */
function fits(g: Letters | null, list: Template[], least: number): (Fit & { lang: string })[] {
  if (!g) return [];
  const best = new Map<string, Fit & { lang: string }>();
  for (const t of list) {
    // Too long or too short to reach the mark, however well the letters agree. English is always measured, for the log.
    if (t.lang !== 'en' && lengthFit(g, t.g) < least) continue;
    const score = fit(g, t.g);
    if (score > (best.get(t.name)?.score ?? -1)) best.set(t.name, { name: t.name, lang: t.lang, score });
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}
const clear = <T extends Fit>([a, b]: T[], min: number, margin: number): T | null => (a && a.score >= min && a.score - (b?.score ?? 0) >= margin ? a : null);

export function readMapName(src: FrameSource): MapRead {
  const none: MapRead = { map: null, best: null, score: 0, second: null, secondScore: 0, mode: null, lang: null, modeLang: null };
  if (!mapNames.length) return none;
  const top = cut(src, MODE_AREA);
  const g = cut(src, MAP_AREA);
  const now = performance.now();
  // The title stands still for a whole draft: it is worked out once, not on every frame.
  if (last && alike(last.g, g) && alike(last.top, top)) {
    last.at = now;
    last.same++;
    return last.read;
  }
  const read = workOut(g, top);
  last = { at: now, same: 1, g, top, read };
  return read;
}
const alike = (a: Letters | null, b: Letters | null) => (a && b ? Math.abs(a.ratio / b.ratio - 1) < 0.02 && agreement(a, b) > 0.97 : !a && !b);

interface Pair extends Fit {
  lang: string;
  mode: string | null;
  /** The map name by itself; `score` counts the mode too. */
  own: number;
}
function workOut(g: Letters | null, top: Letters | null): MapRead {
  const known = taughtTitles();
  const own = (x: Letters | null, rows: { name: string; g: Letters | null }[]) => (x ? clear(fits(x, rows.flatMap((r) => (r.g ? [{ name: r.name, lang: 'own', g: r.g }] : [])), TAUGHT_MIN), TAUGHT_MIN, MAP_MARGIN) : null);
  const mode = clear(fits(top, modeNames, MODE_MIN), MODE_MIN, MODE_MARGIN) ?? own(top, known.flatMap((x) => (x.mode ? [{ name: x.mode, g: x.top }] : [])));
  const named = own(g, known.filter((x) => !mode || !x.mode || x.mode === mode.name).map((x) => ({ name: x.map, g: x.g })));
  if (named) return { map: named.name, best: named.name, score: named.score, second: null, secondScore: 0, mode: known.find((x) => x.map === named.name)?.mode ?? null, lang: 'own', modeLang: 'own' };
  // Mode and map stand in the same language, so they are weighed together: a name that also resembles one in another
  // language is held apart by its mode. Without a readable mode the name alone has to be clearer.
  const heads = top ? new Map(modeNames.map((t) => [`${t.lang}/${t.name}`, t.lang === 'en' || lengthFit(top, t.g) >= HEAD_LEAST ? fit(top, t.g) : 0])) : null;
  const topmost = heads ? Math.max(...heads.values()) : 0;
  const legible = topmost >= MODE_MIN;
  const best = new Map<string, Pair>();
  for (const t of g ? mapNames : []) {
    const head = heads?.get(`${t.lang}/${t.mode}`) ?? 0;
    if (t.lang !== 'en' && (lengthFit(g!, t.g) < MAP_LEAST || (legible && head < topmost - HEAD_BEHIND))) continue;
    const own = fit(g!, t.g);
    const score = legible ? (own + head) / 2 : own;
    if (score > (best.get(t.name)?.score ?? -1)) best.set(t.name, { name: t.name, lang: t.lang, mode: t.mode, own, score });
  }
  const found = [...best.values()].sort((x, y) => y.score - x.score);
  const first = legible ? clear(found, MAP_MIN, PAIR_MARGIN) : clear(found, ALONE_MIN, ALONE_MARGIN);
  const ok = first && first.own >= MAP_LEAST ? first : null;
  const [x, y] = found;
  return {
    map: ok?.name ?? null,
    best: x?.name ?? null,
    score: x?.score ?? 0,
    second: y?.name ?? null,
    secondScore: y?.score ?? 0,
    mode: ok?.mode ?? mode?.name ?? null,
    lang: ok?.lang ?? null,
    modeLang: ok?.lang ?? mode?.lang ?? null,
  };
}

/** Keeps only connected white blobs large enough to be part of a letter. */
function clean(ink: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(ink.length);
  const seen = new Uint8Array(ink.length);
  const stack: number[] = [];
  for (let start = 0; start < ink.length; start++) {
    if (ink[start] < 0.15 || seen[start]) continue;
    const blob: number[] = [];
    stack.push(start);
    seen[start] = 1;
    let touches = false;
    let solid = 0;
    while (stack.length) {
      const p = stack.pop()!;
      blob.push(p);
      if (ink[p] > 0.6) solid++;
      const x = p % w;
      const y = (p / w) | 0;
      if (y === 0 || y === h - 1 || x === w - 1) touches = true;
      for (const q of [p - 1, p + 1, p - w, p + w]) {
        if (q < 0 || q >= ink.length || seen[q] || ink[q] < 0.15) continue;
        if (Math.abs((q % w) - x) > 1) continue;
        seen[q] = 1;
        stack.push(q);
      }
    }
    if (solid >= 24 && !touches) for (const p of blob) out[p] = ink[p];
  }
  return out;
}
