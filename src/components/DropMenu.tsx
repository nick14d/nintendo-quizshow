import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Kleines V-Menü: Klick auf das V klappt die Leiste aus; Klick daneben oder Escape schließt sie. */
export function DropMenu({ children, badge, inline }: { children: ReactNode; badge?: ReactNode; inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className={`self-menu ${inline ? 'self-menu-inline' : ''} ${open ? 'open' : ''}`} ref={ref}>
      <button
        type="button"
        className="self-menu-toggle"
        aria-expanded={open}
        aria-label={open ? 'Menü schließen' : 'Menü öffnen'}
        onClick={() => setOpen((v) => !v)}
        data-testid="menu-toggle"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {badge}
      </button>
      <div className="self-bar" data-testid="self-bar" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
