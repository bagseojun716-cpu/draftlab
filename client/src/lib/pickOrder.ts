/**
 * Reads the pick order that the draft screen shows: the number 1-6 on every card and slot, and
 * which of our cards is the player's own (teammates' cards carry the blue swap icon, yours does not).
 * Coordinates are pixels at a screen height of 900, measured from the left edge.
 */
import '@fontsource/lilita-one';
import type { Side } from '../../../shared/types.ts';
import { type FrameSource, frameSize } from './recognizer.ts';

const DIGITS: Record<'ally' | 'enemy', [number, number][]> = {
  ally: [[645, 241], [634, 411], [622, 582]],
  enemy: [[247, 797], [416, 797], [583, 797]],
};
const SWAP: [number, number][] = [[601, 242], [588, 411], [575, 581]];
const BOX = 40; // side of the area searched for a digit
const W = 20;
const H = 28;
const DIGIT_MIN = 0.72;
const DIGIT_MARGIN = 0.08;

export interface OrderRead {
  /** Pick number of each card/slot, null when hidden (✓ or an icon covers it). */
  ally: (number | null)[];
  enemy: (number | null)[];
  firstPick: Side | null;
  /** Index (0..2) of the player's own card, null when it cannot be told. */
  mySeat: number | null;
}

const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
ctx.imageSmoothingQuality = 'high';

function shape(mask: Uint8Array, w: number, h: number): { v: Float32Array; ratio: number } | null {
  // Largest connected blob whose box is near the middle: the digit, not a frame or an icon edge.
  const seen = new Uint8Array(mask.length);
  let best: { box: number[]; px: number[] } | null = null;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const px: number[] = [];
    const stack = [s];
    seen[s] = 1;
    let [x0, x1, y0, y1] = [w, 0, h, 0];
    while (stack.length) {
      const p = stack.pop()!;
      px.push(p);
      const x = p % w;
      const y = (p / w) | 0;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const q = ny * w + nx;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && mask[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const central = Math.abs((x0 + x1) / 2 - w / 2) < w * 0.22 && Math.abs((y0 + y1) / 2 - h / 2) < h * 0.22;
    const inside = x0 > 0 && y0 > 0 && x1 < w - 1 && y1 < h - 1;
    if (central && inside && bh > h * 0.35 && bh < h * 0.9 && bw > w * 0.12 && (!best || px.length > best.px.length)) best = { box: [x0, y0, bw, bh], px };
  }
  if (!best) return null;
  const [bx, by, bw, bh] = best.box;
  const v = new Float32Array(W * H);
  const n = new Float32Array(W * H);
  const on = new Set(best.px);
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const c = Math.min(H - 1, Math.floor((y / bh) * H)) * W + Math.min(W - 1, Math.floor((x / bw) * W));
      n[c]++;
      if (on.has((by + y) * w + bx + x)) v[c]++;
    }
  let m = 0;
  for (let i = 0; i < v.length; i++) m += v[i] = n[i] ? v[i] / n[i] : 0;
  m /= v.length;
  let q = 0;
  for (let i = 0; i < v.length; i++) q += (v[i] -= m) ** 2;
  q = Math.sqrt(q) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= q;
  return { v, ratio: bw / bh };
}

let templates: { n: number; v: Float32Array; ratio: number }[] = [];
export async function prepareDigits(): Promise<void> {
  if (templates.length) return;
  await document.fonts.load('80px "Lilita One"');
  const out: typeof templates = [];
  for (let n = 1; n <= 6; n++) {
    canvas.width = canvas.height = 120;
    ctx.clearRect(0, 0, 120, 120);
    ctx.font = '90px "Lilita One"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(String(n), 60, 62);
    const d = ctx.getImageData(0, 0, 120, 120).data;
    const mask = new Uint8Array(120 * 120);
    for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3] > 128 ? 1 : 0;
    const s = shape(mask, 120, 120);
    if (s) out.push({ n, ...s });
  }
  templates = out;
}

function readDigit(src: FrameSource, cx: number, cy: number, k: number): number | null {
  const N = 80;
  canvas.width = canvas.height = N;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, (cx - BOX / 2) * k, (cy - BOX / 2) * k, BOX * k, BOX * k, 0, 0, N, N);
  const d = ctx.getImageData(0, 0, N, N).data;
  const lum = new Float32Array(N * N);
  for (let i = 0; i < lum.length; i++) lum[i] = 0.5 * d[i * 4] + 0.35 * d[i * 4 + 1] + 0.15 * d[i * 4 + 2];
  const sorted = Float32Array.from(lum).sort();
  const lo = sorted[Math.floor(sorted.length * 0.05)];
  const hi = sorted[Math.floor(sorted.length * 0.95)];
  if (hi - lo < 25) return null;
  let best: { n: number; s: number } | null = null;
  let second = 0;
  // Digits are dark on light, light on dark or red on dark red, so both polarities are tried.
  for (const t of [0.4, 0.55, 0.7])
    for (const bright of [true, false]) {
      const cut = lo + (hi - lo) * t;
      const mask = new Uint8Array(N * N);
      for (let i = 0; i < mask.length; i++) mask[i] = Number(bright ? lum[i] > cut : lum[i] < lo + (hi - lo) * (1 - t));
      const g = shape(mask, N, N);
      if (!g) continue;
      const scored = templates
        .map((q) => {
          let s = 0;
          for (let i = 0; i < q.v.length; i++) s += q.v[i] * g.v[i];
          return { n: q.n, s: s * Math.exp(-1.5 * Math.abs(Math.log(g.ratio / q.ratio))) };
        })
        .sort((a, b) => b.s - a.s);
      if (!best || scored[0].s > best.s) {
        best = scored[0];
        second = scored[1].s;
      }
    }
  return best && best.s >= DIGIT_MIN && best.s - second >= DIGIT_MARGIN ? best.n : null;
}

function swapIcon(src: FrameSource, cx: number, cy: number, k: number): boolean {
  canvas.width = canvas.height = 26;
  ctx.drawImage(src, (cx - 26) * k, (cy - 26) * k, 52 * k, 52 * k, 0, 0, 26, 26);
  const d = ctx.getImageData(0, 0, 26, 26).data;
  let blue = 0;
  let white = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 100 && d[i + 1] > 110 && d[i + 1] < 200 && d[i + 2] > 195) blue++;
    if (d[i] > 225 && d[i + 1] > 225 && d[i + 2] > 225) white++;
  }
  return blue / 676 > 0.28 && white / 676 > 0.06;
}

export function readOrder(src: FrameSource): OrderRead {
  const k = frameSize(src).h / 900;
  const ally = DIGITS.ally.map(([x, y]) => readDigit(src, x, y, k));
  const enemy = DIGITS.enemy.map(([x, y]) => readDigit(src, x, y, k));
  // The side holding 1, 4 and 5 picks first. Digits vote, so one misread cannot flip it.
  let vote = 0;
  for (const n of ally) if (n) vote += [1, 4, 5].includes(n) ? 1 : -1;
  for (const n of enemy) if (n) vote += [1, 4, 5].includes(n) ? -1 : 1;
  const swap = SWAP.map(([x, y]) => swapIcon(src, x, y, k));
  const without = swap.flatMap((s, i) => (s ? [] : [i]));
  return { ally, enemy, firstPick: Math.abs(vote) >= 2 ? (vote > 0 ? 'ally' : 'enemy') : null, mySeat: without.length === 1 ? without[0] : null };
}
