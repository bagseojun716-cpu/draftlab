/** Small pieces of motion that show what changed. All of them respect "reduce motion". */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Rows glide to their new place when the order changes. Children need data-flip keys. */
export function useFlip<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T>(null);
  const places = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const base = box.getBoundingClientRect().top;
    const next = new Map<string, number>();
    for (const el of box.querySelectorAll<HTMLElement>('[data-flip]')) {
      const key = el.dataset.flip!;
      const top = el.getBoundingClientRect().top - base;
      next.set(key, top);
      const old = places.current.get(key);
      if (still()) continue;
      if (old === undefined) {
        if (places.current.size) el.animate([{ opacity: 0, transform: 'translateX(18px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.22,.8,.2,1)' });
      } else if (Math.abs(old - top) > 1) el.animate([{ transform: `translateY(${old - top}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.22,.8,.2,1)' });
    }
    places.current = next;
  }, [dep]);
  return ref;
}

/** A number that rolls to its new value. */
export function useRoll(value: number, ms = 500): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (still() || document.hidden) {
      from.current = value;
      return setShown(value);
    }
    const a = from.current;
    const t0 = performance.now();
    let id = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const v = a + (value - a) * (1 - (1 - k) ** 3);
      from.current = v;
      setShown(v);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [value, ms]);
  return shown;
}

/** The art leans towards the finger or the mouse, like an object standing on the stage. */
export function useLean<T extends HTMLElement>(strength = 7) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box || still()) return;
    const set = (x: number, y: number) => {
      for (const el of box.querySelectorAll<HTMLElement>('[data-lean]')) {
        const k = Number(el.dataset.lean);
        el.style.translate = `${(-x * strength * k).toFixed(1)}px ${(-y * strength * 0.5 * k).toFixed(1)}px`;
      }
    };
    const move = (e: PointerEvent) => {
      const r = box.getBoundingClientRect();
      set((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
    };
    const scroll = () => {
      const r = box.getBoundingClientRect();
      if (r.bottom > 0) set(0, -Math.min(1.5, Math.max(0, -r.top / r.height)) * 3);
    };
    box.addEventListener('pointermove', move);
    window.addEventListener('scroll', scroll, { passive: true });
    return () => {
      box.removeEventListener('pointermove', move);
      window.removeEventListener('scroll', scroll);
    };
  }, [strength]);
  return ref;
}
