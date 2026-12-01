/**
 * Reads the map name in the draft screen's title without any teaching: every known map name is
 * drawn with Lilita One (an open font the game's titles closely resemble) and compared with the
 * white lettering on screen by shape and by width.
 */
import '@fontsource/lilita-one';
import { type FrameSource, frameSize } from './recognizer.ts';

const W = 240;
const H = 24;
/** Title area in pixels at a screen height of 900, from the left edge. */
const AREA = { x: 808, y: 54, w: 318, h: 40 };
// Right names scored 0.58-0.66 on the reference shots; the best wrong name reached 0.41.
export const MAP_MIN = 0.5;
export const MAP_MARGIN = 0.12;

interface Glyphs {
  v: Float32Array;
  /** width / height of the lettering */
  ratio: number;
}
export interface MapRead {
  map: string | null;
  best: string | null;
  score: number;
  second: string | null;
  secondScore: number;
}

const work = document.createElement('canvas');
const wctx = work.getContext('2d', { willReadFrequently: true })!;
const norm = document.createElement('canvas');
norm.width = W;
norm.height = H;
const nctx = norm.getContext('2d', { willReadFrequently: true })!;
nctx.imageSmoothingQuality = 'high';

/** Crops the lettering (alpha mask) tightly and normalises it to W×H, zero-mean, unit length. */
function normalise(mask: Uint8Array, w: number, h: number): Glyphs | null {
  let x0 = w;
  let x1 = -1;
  let y0 = h;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  if (x1 < 0 || bw < 20 || bh < 8) return null;
  const img = new ImageData(w, h);
  for (let i = 0; i < mask.length; i++) {
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = mask[i] ? 255 : 0;
    img.data[i * 4 + 3] = 255;
  }
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  tmp.getContext('2d')!.putImageData(img, 0, 0);
  nctx.fillStyle = '#000';
  nctx.fillRect(0, 0, W, H);
  nctx.drawImage(tmp, x0, y0, bw, bh, 0, 0, W, H);
  const d = nctx.getImageData(0, 0, W, H).data;
  const v = new Float32Array(W * H);
  let m = 0;
  for (let i = 0; i < v.length; i++) m += v[i] = d[i * 4];
  m /= v.length;
  let n = 0;
  for (let i = 0; i < v.length; i++) n += (v[i] -= m) ** 2;
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return { v, ratio: bw / bh };
}

let templates: { name: string; g: Glyphs }[] = [];
let builtFor = '';

/** Prepares the templates; call again when the list of maps grows. */
export async function prepareMapNames(names: string[]): Promise<void> {
  const key = [...names].sort().join('|');
  if (key === builtFor) return;
  await document.fonts.load('64px "Lilita One"');
  const out: typeof templates = [];
  for (const name of names) {
    wctx.font = '64px "Lilita One"';
    const w = Math.ceil(wctx.measureText(name).width) + 20;
    work.width = w;
    work.height = 100;
    wctx.font = '64px "Lilita One"';
    wctx.fillStyle = '#fff';
    wctx.textBaseline = 'alphabetic';
    wctx.fillText(name, 10, 72);
    const d = wctx.getImageData(0, 0, w, 100).data;
    const mask = new Uint8Array(w * 100);
    for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3] > 128 ? 1 : 0;
    const g = normalise(mask, w, 100);
    if (g) out.push({ name, g });
  }
  templates = out;
  builtFor = key;
}

export function readMapName(src: FrameSource): MapRead {
  const none: MapRead = { map: null, best: null, score: 0, second: null, secondScore: 0 };
  if (!templates.length) return none;
  const { h } = frameSize(src);
  const k = h / 900;
  const S = 3;
  work.width = AREA.w * S;
  work.height = AREA.h * S;
  wctx.imageSmoothingQuality = 'high';
  wctx.drawImage(src, AREA.x * k, AREA.y * k, AREA.w * k, AREA.h * k, 0, 0, work.width, work.height);
  const d = wctx.getImageData(0, 0, work.width, work.height).data;
  const mask = new Uint8Array(work.width * work.height);
  for (let i = 0; i < mask.length; i++) mask[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) > 205 ? 1 : 0;
  // Drop rows and columns with only a few stray white pixels (banner edge, compression noise).
  const g = normalise(clean(mask, work.width, work.height), work.width, work.height);
  if (!g) return none;
  const ranked = templates
    .map(({ name, g: t }) => {
      let s = 0;
      for (let i = 0; i < g.v.length; i++) s += g.v[i] * t.v[i];
      return { name, score: s * Math.exp(-3 * Math.abs(Math.log(g.ratio / t.ratio))) };
    })
    .sort((a, b) => b.score - a.score);
  const [a, b] = ranked;
  const ok = a.score >= MAP_MIN && a.score - (b?.score ?? 0) >= MAP_MARGIN;
  return { map: ok ? a.name : null, best: a.name, score: a.score, second: b?.name ?? null, secondScore: b?.score ?? 0 };
}

/** Keeps only connected white blobs large enough to be part of a letter. */
function clean(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const blob: number[] = [];
    stack.push(start);
    seen[start] = 1;
    let touches = false;
    while (stack.length) {
      const p = stack.pop()!;
      blob.push(p);
      const x = p % w;
      const y = (p / w) | 0;
      if (y === 0 || y === h - 1 || x === w - 1) touches = true;
      for (const q of [p - 1, p + 1, p - w, p + w]) {
        if (q < 0 || q >= mask.length || seen[q] || !mask[q]) continue;
        if (Math.abs((q % w) - x) > 1) continue;
        seen[q] = 1;
        stack.push(q);
      }
    }
    if (blob.length >= 40 && !touches) for (const p of blob) out[p] = 1;
  }
  return out;
}
