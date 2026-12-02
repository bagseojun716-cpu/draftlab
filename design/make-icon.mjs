// Draws the icon (a white sight with a purple gem in it, on black; an upright on the left joins the top and
// bottom ticks, so the sight also reads as a D) and writes every file that uses it.
// The shapes are lit softly from the upper left, so they have light and shade without any drop shadow.
// node design/make-icon.mjs            write the icons of the web page and of the Android app
// node design/make-icon.mjs out.png    write only a 1024 px picture, to look at
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLACK = [0, 0, 0];

// The mark, with its outermost point at 1. y grows downwards, as in the picture.
const RING = [0.5, 0.8]; // inner and outer radius
const TICK = { from: 0.6, to: 1, half: 0.15, round: 0.13 };
const GEM = { w: 0.37, h: 0.41 };
/** The upright of the D, on the left, as tall as the ring; its top and bottom flow into the ring where the top and
 * bottom ticks stand, so a line runs from the top tick round to the bottom tick (it takes the left tick's place). */
const STEM = { x0: -0.86, x1: -0.56, round: 0.14 };
/** The D reaches further left than the right tick reaches right: shifted so the whole mark stays centred. */
const OX = (STEM.x0 + TICK.to) / 2;

const smax = (a, b, k = 0.03) => {
  const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (a - b)) / k));
  return b + (a - b) * h + k * h * (1 - h);
};
// ---- shapes as distances: positive inside, the distance to the nearest edge
function boxIn(x, y, cx, cy, hx, hy, r) {
  const qx = Math.abs(x - cx) - hx + r;
  const qy = Math.abs(y - cy) - hy + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  return -out;
}
function sight(px, y) {
  const x = px + OX;
  const ring = (RING[1] - RING[0]) / 2 - Math.abs(Math.hypot(x, y) - (RING[0] + RING[1]) / 2);
  const { from, to, half, round } = TICK;
  const c = (from + to) / 2;
  const h = (to - from) / 2;
  const b = Math.abs(y);
  const right = boxIn(x, y, c, 0, h, half, round);
  const upDown = boxIn(x, b, 0, c, half, h, round);
  // The D's left part as one frame: a rounded box from the upright to the middle, with the opening cut out,
  // so its edges run straight into the ring without bumps.
  const outer = boxIn(x, y, STEM.x0 / 2, 0, -STEM.x0 / 2, RING[1], STEM.round);
  const opening = boxIn(x, y, (STEM.x1 + 0.5) / 2, 0, (0.5 - STEM.x1) / 2, RING[1] - 2 * half, 0.1);
  const frame = Math.min(outer, -opening);
  return smax(smax(smax(ring, right), upDown), frame, 0.03);
}
const gem = (px, y) => (1 - Math.abs(px + OX) / GEM.w - Math.abs(y) / GEM.h) / Math.hypot(1 / GEM.w, 1 / GEM.h);

// ---- relief: how high the surface stands at a point inside a shape
/** The sight is a soft rounded bar. */
const sightHeight = (d) => {
  const B = 0.115;
  const k = 1 - Math.min(d / B, 1);
  return B * Math.sqrt(1 - k * k) * 0.55;
};
/** The gem has a flat table in the middle and four facets around it. */
const gemHeight = (d) => {
  const T = 0.1;
  const s = 0.025; // the facet edges are slightly rounded
  const h = 0.5 * (d + T - Math.sqrt((d - T) ** 2 + s * s));
  return h * 0.9;
};

const LIGHT = (() => {
  const v = [-0.5, -0.68, 0.72];
  const l = Math.hypot(...v);
  return v.map((k) => k / l);
})();
const HALF = (() => {
  const v = [LIGHT[0], LIGHT[1], LIGHT[2] + 1];
  const l = Math.hypot(...v);
  return v.map((k) => k / l);
})();
const mix = (a, b, t) => a.map((k, i) => k + (b[i] - k) * Math.min(1, Math.max(0, t)));
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** How a point of the surface is lit: 1 on a flat face, more where it turns to the light. */
function light(field, height, x, y) {
  const e = 0.002;
  const hx = (height(field(x + e, y)) - height(field(x - e, y))) / (2 * e);
  const hy = (height(field(x, y + e)) - height(field(x, y - e))) / (2 * e);
  const l = Math.hypot(hx, hy, 1);
  const n = [-hx / l, -hy / l, 1 / l];
  const diffuse = (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / LIGHT[2];
  const spec = Math.max(0, n[0] * HALF[0] + n[1] * HALF[1] + n[2] * HALF[2]);
  return [diffuse, spec];
}
// Where the light falls along the whole mark: upper left bright, lower right a little darker.
const fall = (x, y) => Math.min(1, Math.max(0, (x + y + 1.4) / 2.8));

const W = { top: hex('#FFFFFF'), low: hex('#E6E6EE'), shade: hex('#A6A8B8') };
const P = { top: hex('#9C74FF'), low: hex('#7646EE'), shade: hex('#4A22B4'), light: hex('#FFFFFF') };

/** The colour at a point of the mark, or null where the background shows. */
function at(x, y, flat) {
  const g = gem(x, y);
  if (g >= 0) {
    if (flat) return P.top;
    const [d, s] = light(gem, gemHeight, x, y);
    let c = mix(P.top, P.low, fall(x, y));
    c = d < 1 ? mix(P.shade, c, d ** 1.4) : mix(c, P.light, (d - 1) * 0.75);
    return mix(c, P.light, s ** 70 * 0.85);
  }
  const t = sight(x, y);
  if (t >= 0) {
    if (flat) return W.top;
    const [d, s] = light(sight, sightHeight, x, y);
    let c = mix(W.top, W.low, fall(x, y));
    c = d < 1 ? mix(W.shade, c, d ** 1.6) : mix(c, W.top, (d - 1) * 1.5);
    return mix(c, W.top, s ** 50 * 0.6);
  }
  return null;
}

/** A square picture; `size` is how far the mark reaches from the middle (1 = the edge). */
function png(px, size, back, flat = false) {
  const n = 6;
  const rows = [];
  for (let j = 0; j < px; j++) {
    const row = Buffer.alloc(1 + px * 4);
    for (let i = 0; i < px; i++) {
      const sum = [0, 0, 0];
      let cover = 0;
      for (let v = 0; v < n; v++)
        for (let u = 0; u < n; u++) {
          const c = at((((i + (u + 0.5) / n) / px) * 2 - 1) / size, (((j + (v + 0.5) / n) / px) * 2 - 1) / size, flat) ?? back;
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

// ---- one-colour outlines for the themed icon and the notification (these cannot have shading)
const f = (x) => String(Math.round(x * 100) / 100);
function paths(s) {
  const cy = 54;
  const cx = 54 - OX * s;
  const X = (k) => cx + k * s;
  const Y = (k) => cy + k * s;
  const circle = (r) => `M${f(cx - r)},${cy} A${f(r)},${f(r)} 0 1 1 ${f(cx + r)},${cy} A${f(r)},${f(r)} 0 1 1 ${f(cx - r)},${cy} Z`;
  const box = (x0, y0, x1, y1, r) =>
    `M${f(x0 + r)},${f(y0)} L${f(x1 - r)},${f(y0)} Q${f(x1)},${f(y0)} ${f(x1)},${f(y0 + r)} L${f(x1)},${f(y1 - r)} Q${f(x1)},${f(y1)} ${f(x1 - r)},${f(y1)} L${f(x0 + r)},${f(y1)} Q${f(x0)},${f(y1)} ${f(x0)},${f(y1 - r)} L${f(x0)},${f(y0 + r)} Q${f(x0)},${f(y0)} ${f(x0 + r)},${f(y0)} Z`;
  const rect = (x0, y0, x1, y1, r) => box(X(x0), Y(y0), X(x1), Y(y1), r * s);
  const { from, to, half, round } = TICK;
  const parts = [
    rect(from, -half, to, half, round),
    rect(-half, from, half, to, round),
    rect(-half, -to, half, -from, round),
    rect(STEM.x0, -RING[1], STEM.x1, RING[1], STEM.round),
    rect(STEM.x0, -RING[1], 0, -RING[1] + 2 * half, round),
    rect(STEM.x0, RING[1] - 2 * half, 0, RING[1], round),
  ];
  return {
    ring: `${circle(RING[1] * s)} ${circle(RING[0] * s)}`,
    ticks: parts.join(' '),
    gem: `M${f(cx)},${f(cy - GEM.h * s)} L${f(cx + GEM.w * s)},${cy} L${f(cx)},${f(cy + GEM.h * s)} L${f(cx - GEM.w * s)},${cy} Z`,
  };
}
const vector = (s, dp, note) => {
  const q = paths(s);
  const line = (d, extra = '') => `    <path android:fillColor="#FFFFFF"${extra} android:pathData="${d}" />\n`;
  return `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${note} Drawn by design/make-icon.mjs. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="${dp}dp" android:height="${dp}dp" android:viewportWidth="108" android:viewportHeight="108">\n${line(q.ring, ' android:fillType="evenOdd"')}${line(q.ticks)}${line(q.gem)}</vector>\n`;
};

const out = process.argv[2];
if (out) {
  fs.writeFileSync(out, png(1024, 0.8, BLACK));
} else {
  const put = (name, data) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), data);
  };
  put('client/public/icon-512.png', png(512, 0.8, BLACK));
  put('client/public/icon-192.png', png(192, 0.8, BLACK));
  put('client/public/icon-maskable-512.png', png(512, 0.62, BLACK));
  put('client/public/favicon-64.png', png(64, 0.86, BLACK));
  put('client/public/emblem.png', png(256, 1, null));
  const res = 'android/app/src/main/res/';
  // The launcher icon: the black comes from @color/icon_base, this is the mark in the safe zone.
  put(`${res}drawable-nodpi/ic_emblem.png`, png(432, 29 / 54, null));
  put(`${res}drawable/ic_mono.xml`, vector(29, 108, 'Flat mark for themed icons.'));
  put(`${res}drawable/ic_stat.xml`, vector(50, 24, 'Flat mark for the notification.'));
  put(`${res}values/icon.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="icon_base">#FF000000</color>\n</resources>\n`);
}
