import { memo } from 'react';

/**
 * Eigenes Pixel-Herz (inspiriert von klassischen Abenteuer-Spielen, eigene Zeichnung).
 * 9×8-Raster: O = Kontur, F = Füllung, H = Glanzlicht, S = Schatten.
 */
const GRID = [
  '.OO...OO.',
  'OHFO.OFFO',
  'OFFFOFFFO',
  'OFFFFFFSO',
  '.OFFFFSO.',
  '..OFFSO..',
  '...OSO...',
  '....O....',
];

interface Props {
  filled: boolean;
  size?: number;
  className?: string;
}

export const Heart = memo(function Heart({ filled, size = 28, className }: Props) {
  const rects: JSX.Element[] = [];
  GRID.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      let fill: string;
      if (ch === 'O') fill = filled ? '#3a0b0a' : '#59626e';
      else if (!filled) fill = ch === 'H' ? '#2b323b' : '#1d232a';
      else fill = ch === 'H' ? '#ffd2cc' : ch === 'S' ? '#b3201b' : '#ec3a32';
      rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={fill} />);
    }),
  );
  return (
    <svg className={className} width={size} height={(size * 8) / 9} viewBox="0 0 9 8" shapeRendering="crispEdges" aria-hidden="true">
      {rects}
    </svg>
  );
});

interface HeartsProps {
  hearts: number;
  max: number;
  size?: number;
  /** Ändert sich bei jedem Herzwechsel und triggert die Animation. */
  className?: string;
}

export function Hearts({ hearts, max, size = 26, className }: HeartsProps) {
  const total = Math.max(max, hearts);
  return (
    <div className={`hearts ${className ?? ''}`} aria-label={`${hearts} von ${total} Herzen`}>
      {Array.from({ length: total }, (_, i) => (
        <Heart key={i} filled={i < hearts} size={size} className={i < hearts ? 'heart full' : 'heart empty'} />
      ))}
    </div>
  );
}
