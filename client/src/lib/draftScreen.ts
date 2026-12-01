/**
 * Tells the ranked ban/pick screen apart from everything else (lobby, battle, other apps),
 * so recognition never fills the board from an unrelated screen. Uses parts of the left panel
 * that stay the same during the whole draft: the blue cards, the red area and the "VS" lettering.
 * Coordinates are pixels at a screen height of 900, measured from the left edge.
 */
import { type FrameSource, frameSize } from './recognizer.ts';

const K = 0.5; // working scale
const W = 700 * K;
const H = 900 * K;
const BLUE = [[540, 120], [540, 290], [540, 465], [480, 262], [480, 432]];
const RED = [[100, 760], [285, 760], [455, 760], [100, 880], [285, 880], [450, 880], [605, 870]];
const VS = { x: 335, y: 605, w: 70, h: 50 };

const canvas = document.createElement('canvas');
canvas.width = W;
canvas.height = H;
const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

export interface DraftCheck {
  ok: boolean;
  blue: number;
  red: number;
  vsWhite: number;
  vsBlack: number;
}

export function checkDraftScreen(src: FrameSource): DraftCheck {
  const { w, h } = frameSize(src);
  const none: DraftCheck = { ok: false, blue: 0, red: 0, vsWhite: 0, vsBlack: 0 };
  if (!w || !h || w / h < 1.3) return none; // portrait: never a draft
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(src, 0, 0, (700 * h) / 900, h, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const at = ([x, y]: number[]) => {
    const px = Math.round(x * K);
    const py = Math.round(y * K);
    let r = 0;
    let g = 0;
    let b = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const i = ((py + dy) * W + px + dx) * 4;
        r += d[i];
        g += d[i + 1];
        b += d[i + 2];
      }
    return [r / 9, g / 9, b / 9];
  };
  const blue = BLUE.map(at).filter(([r, g, b]) => b > 215 && r < 130 && g < 180 && b - g > 70).length;
  const red = RED.map(at).filter(([r, g, b]) => r > 115 && r < 200 && g < 50 && b < 50).length;
  let white = 0;
  let black = 0;
  let n = 0;
  for (let y = Math.round(VS.y * K); y < (VS.y + VS.h) * K; y++)
    for (let x = Math.round(VS.x * K); x < (VS.x + VS.w) * K; x++) {
      const i = (y * W + x) * 4;
      const sum = d[i] + d[i + 1] + d[i + 2];
      n++;
      if (sum > 660) white++;
      else if (sum < 120) black++;
    }
  const vsWhite = white / n;
  const vsBlack = black / n;
  const ok = blue >= 4 && red >= 6 && vsWhite > 0.3 && vsWhite < 0.7 && vsBlack > 0.12 && vsBlack < 0.5;
  return { ok, blue, red, vsWhite, vsBlack };
}
