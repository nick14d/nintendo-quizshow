import { useState, type ImgHTMLAttributes } from 'react';
import { isImageReady } from '../lib/preload';

/**
 * Bild, das erst erscheint, wenn es komplett geladen ist (kurzes Einblenden statt zeilenweisem Aufbau).
 * Schon vorgeladene Bilder stehen sofort da.
 */
export function SmoothImg({ src, className, onLoad, style, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(() => (isImageReady(src) ? src : null));
  const ready = loadedSrc === src || isImageReady(src);
  return (
    <img
      {...rest}
      src={src}
      decoding="async"
      className={`smooth-img ${ready ? 'is-ready' : ''} ${className ?? ''}`}
      style={style}
      ref={(el) => {
        // Aus dem Browser-Cache sofort fertig: ohne Einblenden zeigen.
        if (el && el.complete && el.naturalWidth > 0 && loadedSrc !== src) setLoadedSrc(src);
      }}
      onLoad={(e) => {
        const el = e.currentTarget;
        const show = () => setLoadedSrc(src);
        el.decode().then(show, show);
        onLoad?.(e);
      }}
    />
  );
}
