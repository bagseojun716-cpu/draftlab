/** Brawler art: from the PC server when there is one, otherwise straight from Brawlify's public CDN. */
import { STANDALONE } from './mode.ts';

const CDN = 'https://cdn.brawlify.com/brawlers';
export const portraitUrl = (id: number) => (STANDALONE ? `${CDN}/borderless/${id}.png` : `/api/portrait/${id}`);
export const emojiUrl = (id: number) => (STANDALONE ? `${CDN}/emoji/${id}.png` : `/api/emoji/${id}`);

const STORE = 'draftlab-art';

async function picture(url: string): Promise<Blob> {
  const hit = STANDALONE ? await caches.open(STORE).then((c) => c.match(url)).catch(() => undefined) : undefined;
  const r = hit ?? (await fetch(url));
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  const copy = r.clone();
  const blob = await r.blob();
  // Only keep real images: an error page must never be cached as art.
  if (!blob.type.startsWith('image/')) throw new Error(`${url} 그림이 아님`);
  if (STANDALONE && !hit) await caches.open(STORE).then((c) => c.put(url, copy)).catch(() => {});
  return blob;
}

/** An image whose pixels may be read. Kept on the device, so recognition works without a connection later. */
export async function loadArt(url: string): Promise<HTMLImageElement> {
  const src = url.startsWith('data:') ? url : URL.createObjectURL(await picture(url));
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
  } finally {
    if (src !== url) URL.revokeObjectURL(src);
  }
  return img;
}
