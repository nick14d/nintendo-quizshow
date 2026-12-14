import { useEffect } from 'react';

/** Fertig geladene und dekodierte Bilder. Die Referenzen bleiben bestehen, damit der Browser sie im Speicher behält. */
const cache = new Map<string, HTMLImageElement>();
const MAX = 400;

export function isImageReady(url: string | null | undefined): boolean {
  return !!url && cache.get(url)?.dataset.ready === '1';
}

export function preloadImage(url: string): Promise<void> {
  const known = cache.get(url);
  if (known) return known.dataset.ready === '1' ? Promise.resolve() : new Promise((r) => known.addEventListener('load', () => r(), { once: true }));
  const img = new Image();
  img.decoding = 'async';
  cache.set(url, img);
  if (cache.size > MAX) cache.delete(cache.keys().next().value!);
  return new Promise<void>((resolve) => {
    const done = () => {
      img.dataset.ready = '1';
      resolve();
    };
    img.onload = () => void img.decode().then(done, done);
    img.onerror = () => {
      cache.delete(url);
      resolve();
    };
    img.src = url;
  });
}

/** Lädt Bilder im Hintergrund vor (je 4 gleichzeitig), damit sie beim Aufdecken sofort vollständig erscheinen. */
export function usePreloadImages(urls: readonly string[] | null | undefined) {
  const key = urls?.join('|') ?? '';
  useEffect(() => {
    if (!urls?.length) return;
    let stop = false;
    const queue = urls.filter((u) => !isImageReady(u));
    const worker = async () => {
      while (!stop && queue.length) await preloadImage(queue.shift()!);
    };
    for (let i = 0; i < 4; i++) void worker();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
