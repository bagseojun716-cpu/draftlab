/**
 * The DraftLab homepage: a draft the visitor plays, answered by the app's own engine, and everything below it told with
 * that same draft (why this pick, its build, the window over the game). No framework: plain elements, one state.
 */
import '@fontsource/black-han-sans';
import '@fontsource/ibm-plex-sans-kr/400.css';
import '@fontsource/ibm-plex-sans-kr/600.css';
import './home.css';
import { type Desk, openDesk, type Pick } from './draft.ts';

const REPO = import.meta.env.VITE_REPO;
const CDN = 'https://cdn.brawlify.com/brawlers';
const face = (id: number | null) => `${CDN}/borderless/${id}.png`;
const figure = (id: number | null) => `${CDN}/model/${id}.png`;
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const $$ = <T extends Element = HTMLElement>(s: string) => [...document.querySelectorAll<T>(s)];
const num = (x: number) => x.toLocaleString('ko-KR');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

type Child = Node | string;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { style?: string } = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  const { style, ...rest } = props;
  Object.assign(e, rest);
  if (style) e.style.cssText = style;
  e.append(...kids);
  return e;
}

// ---------- where to get the app ----------
if (REPO) {
  for (const a of $$<HTMLAnchorElement>('[data-apk]')) a.href = `https://github.com/${REPO}/releases/latest/download/DraftLab.apk`;
  $<HTMLAnchorElement>('[data-repo]').href = `https://github.com/${REPO}`;
  fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
    .then((r) => (r.ok ? r.json() : null))
    .then((r: { tag_name?: string; assets?: { name: string; size: number }[] } | null) => {
      if (!r?.tag_name) return;
      const apk = r.assets?.find((a) => a.name === 'DraftLab.apk');
      const size = apk ? `, ${(apk.size / 1048576).toFixed(1)}MB` : '';
      for (const p of $$('[data-release]')) p.textContent = `무료, 안드로이드 10 이상, 최신 ${r.tag_name.replace('v', '')}${size}`;
    })
    .catch(() => {});
} else $('[data-repo]').remove();

// ---------- the draft ----------
const FACES = 26;
const FIRST = { map: 'Double Swoosh', enemy: ['EDGAR'] };
/** What the page adds by itself while nobody has touched it: each one changes the answer. */
const DEMO = ['SURGE', 'EMZ'];

let desk: Desk;
const state = { map: FIRST.map, enemy: [...FIRST.enemy], at: 0 };
let picks: Pick[] = [];

/** The length of a word in ems of the display type, for setting it as large as its side allows. */
const ems = (word: string) => [...word].reduce((s, c) => s + (c === ' ' ? 0.3 : c.charCodeAt(0) > 255 ? 0.94 : 0.62), 0);

function picture(key: string): HTMLImageElement {
  const img = el('img', { alt: '', draggable: false });
  // The newest brawlers have no figure yet.
  img.onerror = () => {
    img.onerror = null;
    img.classList.add('flat');
    img.src = face(desk.id(key));
  };
  img.src = figure(desk.id(key));
  img.dataset.key = key;
  return img;
}
/** Keeps the figures already standing and lets only the new ones walk in. */
function stand(where: 'foe' | 'own', keys: string[]) {
  const box = $(`[data-figures="${where}"]`);
  const old = new Map([...box.querySelectorAll<HTMLImageElement>('img[data-key]')].map((i) => [i.dataset.key!, i]));
  const next = keys.map((k) => old.get(k) ?? picture(k));
  if (next.length === box.children.length && next.every((n, i) => box.children[i] === n)) return;
  box.replaceChildren(...next);
  box.dataset.n = String(keys.length);
}
function word(where: 'foe' | 'own', text: string) {
  const w = $(`[data-word="${where}"]`);
  w.textContent = text;
  w.style.setProperty('--n', Math.max(1.7, ems(text)).toFixed(2));
}

const PART = {
  enemy: ['상대', '고른 상대에게 강한 정도'],
  map: ['맵', '이 맵에서 잘하는 정도'],
  meta: ['메타', '요즘 전체에서 강한 정도'],
} as Record<string, [string, string]>;
const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`;

function stairs(p: Pick) {
  const rows: HTMLElement[] = [];
  const row = (name: string, note: string, from: number, to: number, value: string, kind: string) => {
    const [a, b] = [Math.max(0, Math.min(from, to)), Math.min(100, Math.max(from, to))];
    rows.push(
      el('li', { className: kind }, el('span', { className: 'step-name' }, el('b', {}, name), el('small', {}, note)), el('span', { className: 'step-track' }, el('i', { style: `left:${a}%;width:${Math.max(0.6, b - a)}%` })), el('span', { className: 'step-value' }, value)),
    );
  };
  row('평균 픽', '모두 여기서 시작해요', 0, 50, '50', 'base');
  let at = 50;
  for (const { part, weight, points } of p.parts) {
    row(`${PART[part][0]} ${Math.round(weight * 100)}%`, PART[part][1], at, at + points, signed(points), points >= 0 ? 'up' : 'down');
    at += points;
  }
  row('점수', '', 0, p.score, `${p.score}`, 'sum');
  $('[data-stairs]').replaceChildren(...rows);
}

function slot(name: string, key: string | undefined) {
  $(`[data-slot="${name}"]`).replaceChildren(...(key ? [el('img', { src: face(desk.id(key)), alt: '' }), el('b', {}, desk.name(key))] : []));
}

function draw() {
  picks = desk.picks(state.map, state.enemy);
  state.at = Math.min(state.at, picks.length - 1);
  const p = picks[state.at];
  if (!p) return;
  const names = state.enemy.map(desk.name);
  const last = state.enemy.at(-1);

  // the stage
  stand('foe', state.enemy);
  stand('own', [p.key]);
  word('foe', last ? desk.name(last) : '누구?');
  $('[data-word="foe"]').classList.toggle('many', state.enemy.length > 1);
  word('own', desk.name(p.key));
  const points = $('[data-points]');
  points.hidden = false;
  points.replaceChildren(el('b', {}, String(p.score)), '점');
  $('[data-chosen]').replaceChildren(
    ...state.enemy.map((k) => {
      const b = el('button', { type: 'button', ariaLabel: `${desk.name(k)} 빼기` }, desk.name(k), el('span', { ariaHidden: 'true' }, '×'));
      b.onclick = () => toggle(k);
      return el('li', {}, b);
    }),
  );
  $('[data-answers]').replaceChildren(
    ...picks.map((x, i) => {
      const b = el('button', { type: 'button', ariaPressed: String(i === state.at) }, el('img', { src: face(desk.id(x.key)), alt: '' }), el('span', { className: desk.name(x.key).length > 4 ? 'long' : '' }, desk.name(x.key)), el('b', {}, String(x.score)));
      b.onclick = () => {
        demo = false;
        state.at = i;
        draw();
      };
      return el('li', {}, b);
    }),
  );
  for (const b of $$<HTMLButtonElement>('[data-faces] button')) b.ariaPressed = String(state.enemy.includes(b.dataset.key!));

  // why, and what to take
  $('[data-why]').hidden = false;
  $('[data-pick]').textContent = desk.name(p.key);
  $('[data-score]').textContent = String(p.score);
  stairs(p);
  $('[data-facts]').replaceChildren(...p.facts.map((f) => el('li', {}, f)));
  const kit = desk.build(p.key, state.map, state.enemy);
  const rows: [string, string | null][] = [['스타파워', kit.sp], ['가젯', kit.gadget], ['기어', kit.gears.join(', ')], ['하이퍼차지', kit.hyper]];
  $('[data-kit]').replaceChildren(...rows.filter(([, v]) => v).map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v!))));
  $('[data-kit-note]').textContent = kit.bush === null ? '' : `이 맵은 부시가 ${kit.bush}%예요. 기어는 부시와 상대를 보고 골라요.`;

  // the window over the game
  const mode = desk.maps.find((m) => m.name === state.map)?.mode;
  $('[data-board-map]').textContent = state.map;
  $('[data-board-mode]').textContent = desk.modes.find((m) => m.id === mode)?.ko ?? '';
  for (const i of [0, 1, 2]) slot(`foe-${i}`, state.enemy[i]);
  slot('own', p.key);
  $('[data-ov]').replaceChildren(...picks.map((x, i) => el('li', { className: i === state.at ? 'first' : '' }, el('img', { src: face(desk.id(x.key)), alt: '' }), el('b', {}, String(x.score)))));

  $('[data-said]').textContent = `${names.length ? `${names.join(', ')} 상대` : '상대 없음'}, 추천은 ${picks.map((x) => `${desk.name(x.key)} ${x.score}점`).join(', ')}`;
}

let demo = !still;
function toggle(key: string) {
  demo = false;
  const has = state.enemy.includes(key);
  // A fourth one takes the place of the first.
  state.enemy = has ? state.enemy.filter((k) => k !== key) : [...state.enemy, key].slice(-3);
  state.at = 0;
  draw();
}

function figures() {
  const { bundle } = desk;
  $('[data-fig="matches"]').textContent = num(bundle.matches);
  if (bundle.top?.matches) $('[data-fig="top"]').textContent = ` 그중 마스터 이상 ${num(bundle.top.matches)}판은 따로 집계해요.`;
  if (bundle.newest) {
    const m = Math.max(1, Math.round((Date.now() - bundle.newest) / 60_000));
    $('[data-fig="newest"]').textContent = ` 가장 최근 경기는 ${m < 90 ? `${m}분` : m < 2880 ? `${Math.round(m / 60)}시간` : `${Math.round(m / 1440)}일`} 전이에요.`;
  }
  const c = bundle.calibration;
  if (c.calibrated && c.accuracy != null) $('[data-fig="accuracy"]').textContent = `최신 ${num(c.holdout)}판의 승패를 밴픽만 보고 맞혀 봤더니 ${(c.accuracy * 100).toFixed(1)}% 맞았어요. 동전 던지기는 50%예요.`;
}

async function start() {
  desk = await openDesk();
  if (!desk.maps.some((m) => m.name === state.map)) state.map = desk.maps[0]?.name ?? state.map;

  const select = $<HTMLSelectElement>('[data-map]');
  select.append(...desk.modes.flatMap(({ id, ko }) => {
    const own = desk.maps.filter((m) => m.mode === id);
    return own.length ? [el('optgroup', { label: ko }, ...own.map((m) => el('option', { value: m.name }, m.name)))] : [];
  }));
  select.value = state.map;
  select.onchange = () => {
    demo = false;
    state.map = select.value;
    state.at = 0;
    draw();
  };

  // The most played brawlers, and always the ones the page itself uses.
  const shown = [...new Set([...FIRST.enemy, ...DEMO, ...desk.common])].slice(0, FACES).sort((a, b) => desk.common.indexOf(a) - desk.common.indexOf(b));
  $('[data-faces]').append(
    ...shown.map((k) => {
      const b = el('button', { type: 'button' }, el('img', { src: face(desk.id(k)), alt: '', loading: 'lazy' }), el('span', {}, desk.name(k)));
      b.dataset.key = k;
      b.onclick = () => toggle(k);
      return b;
    }),
  );
  $('[data-tray]').hidden = false;
  figures();
  draw();

  // While nobody has touched it, the enemy team fills up once and the answer follows.
  for (const k of DEMO) {
    await new Promise((r) => setTimeout(r, 2600));
    if (!demo || document.hidden) return;
    state.enemy = [...state.enemy, k].slice(-3);
    state.at = 0;
    draw();
  }
}
// Without the data the page still explains itself: the still example stays and the parts that need figures stay hidden.
start().catch(() => document.body.classList.add('no-data'));
