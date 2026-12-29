import { useEffect, useState } from 'react';
import { artUrl, portraitUrl } from '../lib/images.ts';
import { useApp } from '../lib/store.tsx';

/** A brawler's full figure. Brawlers without one (the newest) fall back to the portrait. */
export function Art({ k, className = '', eager = false }: { k: string; className?: string; eager?: boolean }) {
  const { byKey } = useApp();
  const id = byKey.get(k)?.id;
  const [flat, setFlat] = useState(false);
  useEffect(() => setFlat(false), [k]);
  if (!id) return null;
  return <img key={`${k}${flat}`} className={`art${flat ? ' flat' : ''} ${className}`} src={flat ? portraitUrl(id) : artUrl(id)} alt="" loading={eager ? 'eager' : 'lazy'} draggable={false} onError={() => setFlat(true)} />;
}

/** Lettering that fills the width: the longer the word, the smaller it is set. */
export const wordSize = (word: string, width: string, max: string) => {
  // Korean syllables are about as wide as the type is tall, Latin letters about half of that.
  const n = [...word].reduce((s, c) => s + (c === ' ' ? 0.3 : c.charCodeAt(0) > 255 ? 0.94 : 0.62), 0);
  const letters = Math.max(1.6, n).toFixed(2);
  return { '--n': letters, '--word': `min(calc(${width} / ${letters}), ${max})` } as React.CSSProperties;
};
