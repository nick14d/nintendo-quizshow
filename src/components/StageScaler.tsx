import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export const STAGE_W = 1920;
export const STAGE_H = 1080;

/** Rendert Inhalte auf einer festen 1920×1080-Bühne und skaliert sie passend ins Fenster (Letterbox). */
/** contained: füllt den Elternblock statt des ganzen Fensters (z. B. Vorschau im Editor). */
export function StageScaler({ children, contained }: { children: ReactNode; contained?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(Math.min(el.clientWidth / STAGE_W, el.clientHeight / STAGE_H));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={`stage-outer ${contained ? 'is-contained' : ''}`} ref={ref}>
      <div className="stage" style={{ width: STAGE_W, height: STAGE_H, transform: `translate(-50%, -50%) scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}
