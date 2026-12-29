/**
 * The light on the holographic surfaces (`.holo`). It follows how the phone is tilted, or the mouse on a computer: two
 * numbers from -1 to 1 go to each surface, and its colours shift with them. Nothing runs while nothing moves.
 */
const LEAN_DEG = 24;
const clamp = (v: number) => Math.max(-1, Math.min(1, v));

export function startLight() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const surfaces = document.getElementsByClassName('holo') as HTMLCollectionOf<HTMLElement>;
  const now = { x: 0, y: 0 };
  const goal = { x: 0, y: 0 };
  let frame = 0;
  const step = () => {
    now.x += (goal.x - now.x) * 0.16;
    now.y += (goal.y - now.y) * 0.16;
    for (const el of surfaces) {
      el.style.setProperty('--lx', now.x.toFixed(3));
      el.style.setProperty('--ly', now.y.toFixed(3));
    }
    frame = Math.abs(goal.x - now.x) + Math.abs(goal.y - now.y) > 0.004 && !document.hidden ? requestAnimationFrame(step) : 0;
  };
  const aim = (x: number, y: number) => {
    goal.x = clamp(x);
    goal.y = clamp(y);
    if (!frame && surfaces.length) frame = requestAnimationFrame(step);
  };

  window.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && aim((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1), { passive: true });

  // How the phone is held counts as level: the middle drifts slowly to wherever it rests.
  let rest: { g: number; b: number } | null = null;
  let tilts = false;
  window.addEventListener('deviceorientation', (e) => {
    if (e.gamma === null || e.beta === null) return;
    tilts = true;
    rest ??= { g: e.gamma, b: e.beta };
    rest.g += (e.gamma - rest.g) * 0.01;
    rest.b += (e.beta - rest.b) * 0.01;
    const x = (e.gamma - rest.g) / LEAN_DEG;
    const y = (e.beta - rest.b) / LEAN_DEG;
    // The sensor never keeps quite still; the hand's own tremble is left out.
    if (Math.abs(x - goal.x) + Math.abs(y - goal.y) > 0.03) aim(x, y);
  });
  // Where no sensor speaks up, scrolling moves the light instead.
  window.addEventListener('scroll', () => !tilts && !matchMedia('(hover: hover)').matches && aim(Math.sin(scrollY / 160), Math.cos(scrollY / 220) - 1), { passive: true });
}
