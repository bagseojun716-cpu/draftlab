/**
 * Timers that keep running when the page is in the background. Browsers slow ordinary timers of a
 * hidden page down to one per minute, which would miss most of a draft; a worker's timers are not.
 */
let worker: Worker | null = null;
let next = 1;
const waiting = new Map<number, () => void>();

function start(): Worker | null {
  try {
    const src = 'onmessage=(e)=>setTimeout(()=>postMessage(e.data.id),e.data.ms)';
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = (e: MessageEvent<number>) => {
      waiting.get(e.data)?.();
      waiting.delete(e.data);
    };
    return w;
  } catch {
    return null;
  }
}

export function sleep(ms: number): Promise<void> {
  worker ??= start();
  const w = worker;
  if (!w) return new Promise((r) => setTimeout(r, ms));
  return new Promise((r) => {
    const id = next++;
    waiting.set(id, r);
    w.postMessage({ id, ms });
  });
}
