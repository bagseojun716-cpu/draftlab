// Ideas for a DraftLab monogram: D and L in one mark, flat, in the app's colours.
//   node design/dl-ideas.mjs out.svg   one sheet with every idea, large and at launcher sizes
import fs from 'node:fs';

const BG = '#0B0B10';
const P = '#7C3AED';
const C = '#22D3EE';

/** Each idea is drawn in a 100 x 100 box: its shapes, front last. */
export const IDEAS = [
  {
    id: 'base',
    name: '이어진 바닥',
    about: 'D의 바닥이 곡선 밖으로 길게 뻗어 L이 돼요. 끝만 시안.',
    svg: `
      <path fill="${P}" fill-rule="evenodd" d="M20,22 H46 A28,28 0 0 1 46,78 H20 Z M32,34 H46 A16,16 0 0 1 46,66 H32 Z"/>
      <rect fill="${P}" x="20" y="66" width="64" height="12"/>
      <path fill="${C}" d="M84,66 H96 L92,78 H84 Z"/>`,
  },
  {
    id: 'split',
    name: '두 색 합체',
    about: '시안 L이 D의 기둥과 바닥이 되고, 보라 곡선이 위에서 감싸 D를 완성해요.',
    svg: `
      <path fill="${P}" fill-rule="evenodd" d="M34,18 H48 A32,32 0 0 1 80,50 A32,32 0 0 1 48,82 H46 V70 H48 A20,20 0 0 0 68,50 A20,20 0 0 0 48,30 H34 Z"/>
      <path fill="${C}" d="M22,18 H34 V70 H88 V82 H22 Z"/>`,
  },
  {
    id: 'inside',
    name: '안쪽 L',
    about: '굵은 보라 D 안에 시안 L이 들어가 있어요.',
    svg: `
      <path fill="${P}" fill-rule="evenodd" d="M20,16 H50 A34,34 0 0 1 50,84 H20 Z M32,28 H50 A22,22 0 0 1 50,72 H32 Z"/>
      <path fill="${C}" d="M40,36 H49 V55 H63 V64 H40 Z"/>`,
  },
  {
    id: 'inlay',
    name: '새김 L',
    about: '꽉 찬 보라 D에 L이 새겨져 있어요.',
    svg: `
      <path fill="${P}" d="M20,16 H50 A34,34 0 0 1 50,84 H20 Z"/>
      <path fill="${C}" d="M33,29 H44 V61 H66 V72 H33 Z"/>`,
  },
  {
    id: 'speed',
    name: '스피드 합체',
    about: '앞으로 기운 각진 모양. 시안 L 위로 보라 D가 날카롭게 꺾여 붙어요.',
    svg: `
      <g transform="translate(50 50) skewX(-14) translate(-50 -50)">
        <path fill="${P}" d="M34,16 H60 L82,34 V64 L64,82 H48 V70 H58 L70,59 V39 L56,28 H34 Z"/>
        <path fill="${C}" d="M20,16 H34 V68 H90 L84,82 H20 Z"/>
      </g>`,
  },
  {
    id: 'stencil',
    name: '스텐실',
    about: '보라 하나로, D를 L과 곡선 두 조각으로 나눈 틈이 L을 보여 줘요. 모서리에 시안 점.',
    svg: `
      <path fill="${P}" d="M20,16 H32 V70 H86 V82 H20 Z"/>
      <path fill="${P}" d="M37,16 H48 A33,33 0 0 1 81,49 A33,33 0 0 1 72,65 H58 A21,21 0 0 0 69,49 A21,21 0 0 0 48,28 H37 Z"/>
      <rect fill="${C}" x="74" y="70" width="12" height="12"/>`,
  },
];

const tile = (id, x, y, size) =>
  `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" rx="23" fill="${BG}"/><use href="#${id}"/></svg>`;
const round = (id, x, y, size) =>
  `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="${BG}"/><g transform="translate(50 50) scale(0.78) translate(-50 -50)"><use href="#${id}"/></g></svg>`;

const wrap = (t, n) => {
  const out = [];
  let line = "";
  for (const w of t.split(" ")) {
    if ((line + " " + w).trim().length > n && line) {
      out.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  return [...out, line];
};

export function sheet() {
  const W = 1080;
  const cellW = 360;
  const cellH = 500;
  const rows = Math.ceil(IDEAS.length / 3);
  const cells = IDEAS.map((d, i) => {
    const x = (i % 3) * cellW + 40;
    const y = Math.floor(i / 3) * cellH + 30;
    return `
    ${tile(d.id, x, y, 280)}
    ${round(d.id, x, y + 296, 64)}
    ${tile(d.id, x + 80, y + 300, 56)}
    ${tile(d.id, x + 152, y + 308, 40)}
    ${tile(d.id, x + 208, y + 314, 28)}
    <text x="${x}" y="${y + 400}" font-family="Malgun Gothic, sans-serif" font-size="26" font-weight="700" fill="#FFFFFF">${i + 1}. ${d.name}</text>
    ${wrap(d.about, 21).map((l, k) => `<text x="${x}" y="${y + 428 + k * 22}" font-family="Malgun Gothic, sans-serif" font-size="15" fill="#A6A6B4">${l}</text>`).join("")}`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${rows * cellH + 40}" viewBox="0 0 ${W} ${rows * cellH + 40}">
  <defs>${IDEAS.map((d) => `<symbol id="${d.id}" viewBox="0 0 100 100">${d.svg}</symbol>`).join('')}</defs>
  <rect width="100%" height="100%" fill="#16161D"/>${cells}
</svg>\n`;
}

const out = process.argv[2];
if (out) fs.writeFileSync(out, sheet());
