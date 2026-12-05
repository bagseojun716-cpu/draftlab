/**
 * The DraftLab homepage: live figures from the published data, the newest release, and one short scene of the
 * overlay at work on the draft screen. No framework: the page is static apart from these.
 */
import '@fontsource/black-han-sans';
import '@fontsource/ibm-plex-sans-kr/400.css';
import '@fontsource/ibm-plex-sans-kr/600.css';
import './home.css';

const REPO = import.meta.env.VITE_REPO;
const pic = (id: number) => `https://cdn.brawlify.com/brawlers/borderless/${id}.png`;
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s);
const $$ = <T extends Element = HTMLElement>(s: string) => [...document.querySelectorAll<T>(s)];
const num = (x: number) => x.toLocaleString('ko-KR');

// ---------- where to get the app ----------
if (REPO) {
  for (const a of $$<HTMLAnchorElement>('[data-apk]')) a.href = `https://github.com/${REPO}/releases/latest/download/DraftLab.apk`;
  const src = $<HTMLAnchorElement>('[data-repo]');
  if (src) src.href = `https://github.com/${REPO}`;
  fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
    .then((r) => (r.ok ? r.json() : null))
    .then((r: { tag_name?: string; assets?: { name: string; size: number }[] } | null) => {
      if (!r?.tag_name) return;
      const apk = r.assets?.find((a) => a.name === 'DraftLab.apk');
      const size = apk ? ` · ${(apk.size / 1048576).toFixed(1)}MB` : '';
      for (const p of $$('[data-release]')) p.textContent = `${r.tag_name}${size} · 무료 · 안드로이드 10 이상`;
    })
    .catch(() => {});
} else {
  $('[data-repo]')?.remove();
}

// ---------- the figures the advice runs on, from the published data ----------
interface Published {
  matches: number;
  newest: number | null;
  top?: { matches: number };
  calibration?: { calibrated: boolean; accuracy: number | null; holdout: number };
}
const ago = (ts: number) => {
  const m = Math.max(0, (Date.now() - ts) / 60_000);
  if (m < 90) return `${Math.max(1, Math.round(m))}분 전`;
  if (m < 48 * 60) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
};
async function figures() {
  // The page lives in a folder next to the app; the data sits beside the app.
  for (const url of ['../data/meta.json', './data/meta.json']) {
    try {
      const r = await fetch(url, { cache: 'no-cache' });
      if (!r.ok) continue;
      const b = (await r.json()) as Published;
      if (typeof b.matches !== 'number') continue;
      const put = (k: string, v: string) => {
        const el = $(`dd[data-fig="${k}"]`);
        if (el) el.textContent = v;
      };
      put('matches', `${num(b.matches)}판`);
      if (b.top?.matches) put('top', `${num(b.top.matches)}판`);
      if (b.calibration?.calibrated && b.calibration.accuracy != null) {
        put('accuracy', `${(b.calibration.accuracy * 100).toFixed(1)}%`);
        const note = $('span[data-fig="holdout"]');
        if (note) note.textContent = `가장 최근 ${num(b.calibration.holdout)}판으로 검증했어요`;
      }
      if (b.newest) put('newest', ago(b.newest));
      return;
    } catch {
      /* try the next place */
    }
  }
}
void figures();

// ---------- the scene: the enemy picks Gus, the window changes its advice, Ash goes in ----------
const B = { MORTIS: 16000011, CROW: 16000012, BYRON: 16000042, EDGAR: 16000043, SURGE: 16000038, EMZ: 16000030, GUS: 16000061, ASH: 16000051, MRP: 16000031, FRANK: 16000020, SPIKE: 16000005, AMBER: 16000040 };
for (const img of $$<HTMLImageElement>('.bans img')) img.src = pic(Number(img.dataset.id));
const screen = $('.screen');
screen?.setAttribute('aria-hidden', 'true');

const BEFORE: [number, number][] = [
  [B.MRP, 81],
  [B.SPIKE, 78],
  [B.AMBER, 76],
];
const AFTER: [number, number][] = [
  [B.ASH, 86],
  [B.MRP, 83],
  [B.FRANK, 75],
];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

function fill(slot: string, id: number, name: string) {
  const el = $(`[data-slot="${slot}"]`);
  if (!el) return;
  el.classList.add('filled');
  el.innerHTML = `<img src="${pic(id)}" alt="" /><b>${name}</b>`;
}
function clear(slot: string, n: number) {
  const el = $(`[data-slot="${slot}"]`);
  if (!el) return;
  el.classList.remove('filled', 'chosen');
  el.innerHTML = `<i>${n}</i>`;
}
function advice(list: [number, number][], counting: boolean) {
  list.forEach(([id, score], i) => {
    const img = $<HTMLImageElement>(`[data-ov="${i}"]`);
    const b = $(`[data-score="${i}"]`);
    if (img) img.src = pic(id);
    if (!b) return;
    if (!counting) {
      b.textContent = String(score);
      return;
    }
    const from = Number(b.textContent) || score - 8;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 600);
      b.textContent = String(Math.round(from + (score - from) * (1 - (1 - k) ** 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
const say = (sel: string, text: string) => {
  const el = $(sel);
  if (el) el.textContent = text;
};

function finalState() {
  fill('enemy-0', B.GUS, '거스');
  fill('ally-0', B.ASH, '애쉬');
  $('[data-slot="ally-0"]')?.classList.add('chosen');
  advice(AFTER, false);
  say('[data-turn]', '애쉬를 골랐어요');
  say('[data-why]', 'vs 거스 +6.6%p · 맵 승률 54.7%');
  $('[data-overlay]')?.classList.add('mine');
}

let running = false;
async function play() {
  if (running) return;
  running = true;
  const ov = $('[data-overlay]');
  clear('enemy-0', 1);
  clear('ally-0', 2);
  ov?.classList.remove('mine', 'flash');
  advice(BEFORE, false);
  say('[data-turn]', '상대가 고르는 중');
  say('[data-why]', '맵 승률 · 통산 · 상성');
  await sleep(900);
  fill('enemy-0', B.GUS, '거스');
  say('[data-turn]', '내 차례 · 2명 고르기');
  await sleep(700);
  ov?.classList.add('mine', 'flash');
  advice(AFTER, true);
  say('[data-why]', 'vs 거스 +6.6%p · 맵 승률 54.7%');
  await sleep(1700);
  fill('ally-0', B.ASH, '애쉬');
  $('[data-slot="ally-0"]')?.classList.add('chosen');
  say('[data-turn]', '애쉬를 골랐어요');
  running = false;
}

if (still || !('IntersectionObserver' in window)) finalState();
else {
  advice(BEFORE, false);
  const board = $('.board');
  if (board) {
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) {
        io.disconnect();
        void play();
      }
    }, { threshold: 0.5 });
    io.observe(board);
    // Tapping the scene shows it again.
    board.addEventListener('click', () => void play());
  }
}
