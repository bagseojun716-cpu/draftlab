// Draws the icon (a sight with a gem in it, flat, three plain colours) and writes every file that uses it.
// node design/make-icon.mjs            write the icons of the web page and of the Android app
// node design/make-icon.mjs out.png    write only a 1024 px picture, to look at
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLACK = '#000000';
const WHITE = '#FFFFFF';
const PURPLE = '#8554F6';

// The mark, with its outermost point at 1.
const RING = [0.535, 0.785]; // inner and outer radius
const TICK = { from: 0.6, to: 1, half: 0.13, round: 0.045 };
const GEM = { w: 0.405, h: 0.45 };

const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const dx = Math.max(x0 + r - x, x - (x1 - r), 0);
  const dy = Math.max(y0 + r - y, y - (y1 - r), 0);
  return dx * dx + dy * dy <= r * r;
};
/** The colour at a point of the mark, or null where the background shows. */
function at(x, y) {
  if (Math.abs(x) / GEM.w + Math.abs(y) / GEM.h <= 1) return PURPLE;
  const d = Math.hypot(x, y);
  if (d >= RING[0] && d <= RING[1]) return WHITE;
  const a = Math.abs(x);
  const b = Math.abs(y);
  const { from, to, half, round } = TICK;
  if (inRound(a, b, from, -half, to, half, round) || inRound(a, b, -half, from, half, to, round)) return WHITE;
  return null;
}

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** A square picture; `size` is how far the mark reaches from the middle (1 = the edge). */
function png(px, size, back) {
  const n = 8;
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
          rgb(c).forEach((k, q) => (sum[q] += k));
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
/** The same mark as paths in a 108 x 108 box, `s` from the middle to the outermost point. */
function paths(s) {
  const c = 54;
  const circle = (r) => `M${f(c - r)},${c} A${f(r)},${f(r)} 0 1 1 ${f(c + r)},${c} A${f(r)},${f(r)} 0 1 1 ${f(c - r)},${c} Z`;
  const box = (x0, y0, x1, y1, r) =>
    `M${f(x0 + r)},${f(y0)} L${f(x1 - r)},${f(y0)} Q${f(x1)},${f(y0)} ${f(x1)},${f(y0 + r)} L${f(x1)},${f(y1 - r)} Q${f(x1)},${f(y1)} ${f(x1 - r)},${f(y1)} L${f(x0 + r)},${f(y1)} Q${f(x0)},${f(y1)} ${f(x0)},${f(y1 - r)} L${f(x0)},${f(y0 + r)} Q${f(x0)},${f(y0)} ${f(x0 + r)},${f(y0)} Z`;
  const { from, to, half, round } = TICK;
  const t = [
    [from, -half, to, half],
    [-to, -half, -from, half],
    [-half, from, half, to],
    [-half, -to, half, -from],
  ].map((b) => box(...b.map((k) => c + k * s), round * s));
  return {
    ring: `${circle(RING[1] * s)} ${circle(RING[0] * s)}`,
    ticks: t.join(' '),
    gem: `M${c},${f(c - GEM.h * s)} L${f(c + GEM.w * s)},${c} L${c},${f(c + GEM.h * s)} L${f(c - GEM.w * s)},${c} Z`,
  };
}

const out = process.argv[2];
if (out) {
  fs.writeFileSync(out, png(1024, 0.8, BLACK));
} else {
  const put = (name, data) => fs.writeFileSync(path.join(root, name), data);
  put('client/public/icon-512.png', png(512, 0.8, BLACK));
  put('client/public/icon-192.png', png(192, 0.8, BLACK));
  put('client/public/icon-maskable-512.png', png(512, 0.62, BLACK));
  put('client/public/emblem.png', png(256, 1, null));
  const p = paths(43.2);
  put(
    'client/public/icon.svg',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108"><rect width="108" height="108" rx="26" fill="${BLACK}"/><path d="${p.ring}" fill="${WHITE}" fill-rule="evenodd"/><path d="${p.ticks}" fill="${WHITE}"/><path d="${p.gem}" fill="${PURPLE}"/></svg>\n`,
  );
  const vector = (s, dp, note, gem) => {
    const q = paths(s);
    const line = (d, color, extra = '') => `    <path android:fillColor="${color}"${extra} android:pathData="${d}" />\n`;
    return `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${note} -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="${dp}dp" android:height="${dp}dp" android:viewportWidth="108" android:viewportHeight="108">\n${line(q.ring, WHITE, ' android:fillType="evenOdd"')}${line(q.ticks, WHITE)}${line(q.gem, gem)}</vector>\n`;
  };
  const res = 'android/app/src/main/res/';
  put(`${res}drawable/ic_emblem.xml`, vector(29, 108, 'The launcher icon: drawn by design/make-icon.mjs.', PURPLE));
  put(`${res}drawable/ic_mono.xml`, vector(29, 108, 'Flat mark for themed icons.', WHITE));
  put(`${res}drawable/ic_stat.xml`, vector(50, 24, 'Flat mark for the notification.', WHITE));
  put(`${res}values/icon.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="icon_base">#FF${BLACK.slice(1)}</color>\n</resources>\n`);
}
