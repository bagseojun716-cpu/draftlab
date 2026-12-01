/**
 * Ban icons are the brawlers' emoji drawn on the team colour, partly covered by a red ⊘.
 * Each emoji is compared only where it is opaque and not under the ⊘, so the background
 * colour does not matter. Coarse search over every emoji first, then a fine search on the best.
 */
export const WIN = 128; // window side, in pixels at a screen height of 900
const SIZES = [70, 74, 78, 82]; // icon size (longest side) in the same units
const BAN_MARK_R = 25;

interface Samples {
  n: number;
  xy: Int16Array;
  rgb: Float32Array;
}
export interface EmojiTemplate {
  key: string;
  sizes: { coarse: Samples; fine: Samples }[];
}
export interface Ranked {
  key: string;
  score: number;
}

function sample(d: Uint8ClampedArray, w: number, h: number, step: number): Samples {
  const xy: number[] = [];
  const rgb: number[] = [];
  for (let y = step >> 1; y < h; y += step)
    for (let x = step >> 1; x < w; x += step) {
      const i = (y * w + x) * 4;
      if (d[i + 3] < 220) continue;
      xy.push(Math.round(x - w / 2), Math.round(y - h / 2));
      rgb.push(d[i], d[i + 1], d[i + 2]);
    }
  return { n: xy.length / 2, xy: Int16Array.from(xy), rgb: Float32Array.from(rgb) };
}

export function buildEmoji(key: string, img: HTMLImageElement): EmojiTemplate {
  const c = document.createElement('canvas');
  const sizes = SIZES.map((size) => {
    const k = size / Math.max(img.naturalWidth, img.naturalHeight);
    const w = (c.width = Math.max(1, Math.round(img.naturalWidth * k)));
    const h = (c.height = Math.max(1, Math.round(img.naturalHeight * k)));
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    return { coarse: sample(d, w, h, 6), fine: sample(d, w, h, 3) };
  });
  return { key, sizes };
}

/** Correlation of an emoji with the window when its centre is moved by (ox, oy). */
function ncc(s: Samples, win: Uint8ClampedArray, ox: number, oy: number, mx: number, my: number): number {
  const half = WIN / 2;
  let k = 0;
  let used = 0;
  let sa = 0;
  let sb = 0;
  let saa = 0;
  let sbb = 0;
  let sab = 0;
  for (let p = 0; p < s.n; p++) {
    const x = s.xy[p * 2] + ox;
    const y = s.xy[p * 2 + 1] + oy;
    if ((x - mx) * (x - mx) + (y - my) * (y - my) < BAN_MARK_R * BAN_MARK_R) continue;
    const px = x + half;
    const py = y + half;
    if (px < 0 || py < 0 || px >= WIN || py >= WIN) continue;
    const i = (py * WIN + px) * 4;
    if (win[i + 3] === 0) continue; // outside the frame
    used++;
    for (let c = 0; c < 3; c++) {
      const a = s.rgb[p * 3 + c];
      const b = win[i + c];
      k++;
      sa += a;
      sb += b;
      saa += a * a;
      sbb += b * b;
      sab += a * b;
    }
  }
  if (used < s.n * 0.5) return -1;
  const va = saa - (sa * sa) / k;
  const vb = sbb - (sb * sb) / k;
  return va <= 0 || vb <= 0 ? -1 : (sab - (sa * sb) / k) / Math.sqrt(va * vb);
}

/** Ranks every emoji against a WIN×WIN window centred on the ban icon; (mx, my) is the ⊘ centre. */
export function rankEmoji(bank: EmojiTemplate[], win: Uint8ClampedArray, mx: number, my: number): Ranked[] {
  const coarse = bank.map((t) => {
    let score = -1;
    for (const z of t.sizes)
      for (let ox = -8; ox <= 8; ox += 4)
        for (let oy = -8; oy <= 8; oy += 4) score = Math.max(score, ncc(z.coarse, win, ox, oy, mx, my));
    return { t, key: t.key, score };
  });
  coarse.sort((a, b) => b.score - a.score);
  return coarse
    .slice(0, 8)
    .map(({ t, key }) => {
      let score = -1;
      for (const z of t.sizes)
        for (let ox = -10; ox <= 10; ox += 2)
          for (let oy = -10; oy <= 10; oy += 2) score = Math.max(score, ncc(z.fine, win, ox, oy, mx, my));
      return { key, score };
    })
    .sort((a, b) => b.score - a.score);
}
