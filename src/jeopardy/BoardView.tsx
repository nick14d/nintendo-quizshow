import type { CSSProperties, ReactNode } from 'react';
import type { JDesign, JPublicCategory } from '../../shared/jeopardy';
import { SmoothImg } from '../components/SmoothImg';

export function designVars(d: JDesign): CSSProperties {
  return {
    ['--jb-bg' as string]: d.background,
    ['--jb-cat' as string]: d.category,
    ['--jb-tile' as string]: d.tile,
    ['--jb-text' as string]: d.text,
    ['--jb-value' as string]: d.value,
    ['--jb-border' as string]: d.border,
    ['--jb-accent' as string]: d.accent,
  };
}

/** Schriftgröße der Kategorie-Kopfzeile: lange Namen werden kleiner statt abgeschnitten. */
function headerFont(title: string, colW: number, headH: number) {
  const len = Math.max(4, title.length);
  const longest = Math.max(4, ...title.split(/\s+/).map((w) => w.length));
  const byWidth = (colW - 24) / (longest * 0.56);
  const byArea = Math.sqrt(((colW - 24) * (headH - 20)) / (len * 0.62));
  return Math.max(13, Math.min(34, byWidth, byArea));
}

export interface BoardViewProps {
  categories: JPublicCategory[];
  rows: number;
  design: JDesign;
  width: number;
  height: number;
  /** Feld anklicken (Host/Editor). */
  onTile?: (ci: number, ri: number) => void;
  onHeader?: (ci: number) => void;
  /** Hervorgehobenes Feld (geöffnete Frage / Auswahl im Editor). */
  active?: { ci: number; ri: number } | null;
  activeHeader?: number | null;
  /** Zusätzlicher Inhalt pro Feld (Host-Vorschau, Editor-Status). */
  tileExtra?: (ci: number, ri: number) => ReactNode;
  headerExtra?: (ci: number) => ReactNode;
  /** Gespielte Felder dürfen angeklickt werden (Editor). */
  playedClickable?: boolean;
  /** Animationsschlüssel für das Einblenden. */
  animKey?: string | number;
  testId?: string;
  compact?: boolean;
  /** Ohne Einblend-Animation (Editor, Host-Pult). */
  still?: boolean;
}

export function BoardView(p: BoardViewProps) {
  const cols = Math.max(1, p.categories.length);
  const pad = p.compact ? 8 : 14;
  const gap = p.compact ? 6 : cols > 6 ? 8 : 10;
  const innerW = p.width - pad * 2;
  const innerH = p.height - pad * 2;
  const colW = (innerW - gap * (cols - 1)) / cols;
  const headH = Math.round(Math.min(150, Math.max(p.compact ? 44 : 70, innerH * (p.rows <= 3 ? 0.26 : 0.2))));
  const rowH = (innerH - headH - gap * Math.max(1, p.rows)) / Math.max(1, p.rows);
  const valueFont = Math.round(Math.max(14, Math.min(84, rowH * 0.5, colW / 3.6)));
  return (
    <div className={`jb-board ${p.compact ? 'is-compact' : ''} ${p.still ? 'is-still' : ''}`} style={{ ...designVars(p.design), width: p.width, height: p.height, padding: pad }} data-testid={p.testId ?? 'jeopardy-board'}>
      <div
        key={p.animKey}
        className="jb-grid"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `${headH}px repeat(${Math.max(1, p.rows)}, minmax(0, 1fr))`, gap }}
      >
        {p.categories.map((c, ci) => (
          <button
            type="button"
            key={`h${ci}`}
            className={`jb-head ${p.activeHeader === ci ? 'is-selected' : ''}`}
            style={{ gridColumn: ci + 1, gridRow: 1, ...(c.color ? { ['--jb-cat' as string]: c.color } : {}), animationDelay: `${ci * 45}ms` }}
            onClick={p.onHeader ? () => p.onHeader!(ci) : undefined}
            disabled={!p.onHeader}
            data-testid={`jb-head-${ci}`}
          >
            {c.image && <SmoothImg className="jb-head-img" src={c.image} alt="" style={{ height: Math.min(headH * 0.42, 56) }} />}
            <span className="jb-head-title display" style={{ fontSize: headerFont(c.title || 'Kategorie', colW, c.image ? headH * 0.55 : headH) }}>
              {c.title || <span className="jb-head-empty">Ohne Namen</span>}
            </span>
            {p.headerExtra?.(ci)}
          </button>
        ))}
        {p.categories.map((c, ci) =>
          Array.from({ length: p.rows }, (_, ri) => {
            const t = c.tiles[ri];
            if (!t) return <div key={`t${ci}-${ri}`} className="jb-tile is-void" style={{ gridColumn: ci + 1, gridRow: ri + 2 }} />;
            const isActive = p.active?.ci === ci && p.active?.ri === ri;
            const clickable = !!p.onTile && (!t.played || p.playedClickable);
            return (
              <button
                type="button"
                key={`t${ci}-${ri}`}
                className={`jb-tile ${t.played ? 'is-played' : 'is-open'} ${isActive ? 'is-active' : ''} ${clickable ? 'is-clickable' : ''}`}
                style={{ gridColumn: ci + 1, gridRow: ri + 2, animationDelay: `${(ci + ri) * 35}ms` }}
                onClick={clickable ? () => p.onTile!(ci, ri) : undefined}
                disabled={!clickable}
                data-testid={`jb-tile-${ci}-${ri}`}
                data-played={t.played ? '1' : '0'}
              >
                {!t.played && <span className="jb-value display" style={{ fontSize: valueFont }}>{t.value}</span>}
                {p.tileExtra?.(ci, ri)}
              </button>
            );
          }),
        )}
      </div>
    </div>
  );
}
