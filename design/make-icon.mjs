// Draws the DraftLab icon, "speed": a cyan L whose upright and foot are also the D's, with a purple, sharply
// cut D bowl on top, the whole mark leaning forward. Flat, three colours: page #0B0B10, purple #7C3AED, cyan #22D3EE.
// The other ideas are in design/dl-ideas.mjs.
//   node design/make-icon.mjs            write the icons of the web page and of the Android app
//   node design/make-icon.mjs out.png    only a 1024 px picture, to look at
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const BG = hex('#0B0B10');
const PURPLE = hex('#7C3AED');
const CYAN = hex('#22D3EE');

// ---- the mark, drawn in a 100 x 100 box, then leant forward by 14 degrees around its middle
const LEAN = Math.tan((14 * Math.PI) / 180);
const lean = ([x, y]) => [x - LEAN * (y - 50), y];
/** Front first: the cyan L lies over the foot of the purple bowl. */
const SHAPES = [
  { color: CYAN, pts: [[20, 16], [34, 16], [34, 68], [90, 68], [84, 82], [20, 82]] },
  { color: PURPLE, pts: [[34, 16], [60, 16], [82, 34], [82, 64], [64, 82], [48, 82], [48, 70], [58, 70], [70, 59], [70, 39], [56, 28], [34, 28]] },
].map((s) => ({ ...s, pts: s.pts.map(lean) }));

// Centred on its own bounds, so every size can be placed by how far the mark reaches from the middle.
const all = SHAPES.flatMap((s) => s.pts);
const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
const [y0, y1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
const CX = (x0 + x1) / 2;
const CY = (y0 + y1) / 2;
const HALF = Math.max(x1 - x0, y1 - y0) / 2;
/** Corners of the mark as seen from its middle, in units of its own half-size (the outermost point at 1). */
const norm = SHAPES.map((s) => ({ ...s, pts: s.pts.map(([x, y]) => [(x - CX) / HALF, (y - CY) / HALF]) }));
/** How far the corners reach from the middle at most, for the round safe zone of Android icons. */
const REACH = Math.max(...norm.flatMap((s) => s.pts.map(([x, y]) => Math.hypot(x, y))));

function inside(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const at = (x, y) => norm.find((s) => inside(s.pts, x, y))?.color ?? null;

/** A square picture; `size` is how far the mark reaches from the middle (1 = the edge). */
function png(px, size, back) {
  const n = 5;
  const rows = [];
  for (let j = 0; j < px; j++) {
    const row = Buffer.alloc(1 + px * 4);
    for (let i = 0; i < px; i++) {
      const sum = [0, 0, 0];
      let cover = 0;
      for (let v = 0; v < n; v++)
        for (let u = 0; u < n; u++) {
          const c = at((((i + (u + 0.5) / n) / px) * 2 - 1) / size, (((j + (v + 0.5) / n) / px) * 2 - 1) / size) ?? back;
          if (!c) continue;
          cover++;
          c.forEach((k, q) => (sum[q] += k));
        }
      if (cover) row.set([...sum.map((k) => Math.round(k / cover)), Math.round((cover / (n * n)) * 255)], 1 + i * 4);
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(px, 0);
  head.writeUInt32BE(px, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const f = (x) => String(Math.round(x * 100) / 100);
const pathOf = (pts, s, c = 54) => `M${pts.map(([x, y]) => `${f(c + x * s)},${f(c + y * s)}`).join(' L')} Z`;
/** The mark in one colour, for themed launcher icons and the notification: `s` from the middle to the outermost point. */
const vector = (s, dp, note) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${note} Drawn by design/make-icon.mjs. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="${dp}dp" android:height="${dp}dp" android:viewportWidth="108" android:viewportHeight="108">\n${norm.map((p) => `    <path android:fillColor="#FFFFFF" android:pathData="${pathOf(p.pts, s)}" />\n`).join('')}</vector>\n`;
/** The same mark in colour as SVG, for the browser tab. */
const svg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108"><rect width="108" height="108" rx="24" fill="#0B0B10"/>${[...norm]
    .reverse()
    .map((p) => `<path fill="#${p.color.map((k) => k.toString(16).padStart(2, '0')).join('')}" d="${pathOf(p.pts, 38)}"/>`)
    .join('')}</svg>\n`;

// Inside Android's round safe zone (66 of 108 dp) every corner stays visible.
const SAFE = 33 / 54 / REACH;

const out = process.argv[2];
if (out) {
  fs.writeFileSync(out, png(1024, 0.7, BG));
} else {
  const put = (file, data) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), data);
  };
  put('client/public/icon-512.png', png(512, 0.7, BG));
  put('client/public/icon-192.png', png(192, 0.7, BG));
  // A maskable icon may be cut to a circle of 80% of its width.
  put('client/public/icon-maskable-512.png', png(512, 0.8 / REACH, BG));
  put('client/public/favicon-64.png', png(64, 0.8, BG));
  put('client/public/icon.svg', svg());
  put('client/public/emblem.png', png(256, 0.96, null));
  const res = 'android/app/src/main/res/';
  // The launcher icon: the page colour comes from @color/icon_base, this is the mark inside the safe zone.
  put(`${res}drawable-nodpi/ic_emblem.png`, png(432, SAFE, null));
  put(`${res}drawable/ic_mono.xml`, vector(54 * SAFE, 108, 'Flat mark for themed icons.'));
  put(`${res}drawable/ic_stat.xml`, vector(50, 24, 'Flat mark for the notification.'));
  put(`${res}values/icon.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="icon_base">#FF0B0B10</color>\n</resources>\n`);
}
