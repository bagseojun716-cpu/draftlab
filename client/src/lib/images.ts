/** Brawler art: from the PC server when there is one, otherwise straight from Brawlify's public CDN. */
import { t } from '../../../shared/i18n.ts';
import { STANDALONE } from './mode.ts';

const CDN = 'https://cdn.brawlify.com/brawlers';
export const portraitUrl = (id: number) => (STANDALONE ? `${CDN}/borderless/${id}.png` : `/api/portrait/${id}`);
/** The full figure, only shown, never read. */
export const artUrl = (id: number) => `${CDN}/model/${id}.png`;
export const emojiUrl = (id: number) => (STANDALONE ? `${CDN}/emoji/${id}.png` : `/api/emoji/${id}`);

const STORE = 'draftlab-art';
const ART_WAIT_MS = 12_000;

async function picture(url: string): Promise<Blob> {
  const hit = STANDALONE ? await caches.open(STORE).then((c) => c.match(url)).catch(() => undefined) : undefined;
  // A request that never ends would keep everything else waiting for this one picture.
  const r = hit ?? (await fetch(url, { signal: AbortSignal.timeout?.(ART_WAIT_MS) }));
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  const copy = r.clone();
  const blob = await r.blob();
  // Only keep real images: an error page must never be cached as art.
  if (!blob.type.startsWith('image/')) throw new Error(t(`${url} 그림이 아님`, `${url} is not a picture`));
  if (STANDALONE && !hit) await caches.open(STORE).then((c) => c.put(url, copy)).catch(() => {});
  return blob;
}

/**
 * An image whose pixels may be read. Kept on the device, so recognition works without a connection later.
 * Bitmaps rather than <img>.decode(): browsers put the latter off while a page is in the background,
 * which is where the window over the game starts.
 */
export async function loadArt(url: string): Promise<ImageBitmap> {
  if (!url.startsWith('data:')) return createImageBitmap(await picture(url));
  const img = new Image();
  await new Promise<void>((ok, bad) => {
    img.onload = () => ok();
    img.onerror = () => bad(new Error(t('그림을 읽지 못함', 'Could not read the picture')));
    img.src = url;
  });
  return createImageBitmap(img);
}

/** The game's profile picture of a player, only shown. */
export const profileIconUrl = (id: number) => `https://cdn.brawlify.com/profile-icons/regular/${id}.png`;
