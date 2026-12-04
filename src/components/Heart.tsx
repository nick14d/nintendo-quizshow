import { memo } from 'react';

/** Herz im Stil der Vorlage: rotes Herz mit dicker dunkler Kontur und zwei Augen. */
interface Props {
  filled: boolean;
  size?: number;
  className?: string;
}

const PATH = 'M50 22 C42 10 30 5 21 6 C9 7 3 17 3 30 C3 50 25 66 50 82 C75 66 97 50 97 30 C97 17 91 7 79 6 C70 5 58 10 50 22 Z';

export const Heart = memo(function Heart({ filled, size = 28, className }: Props) {
  return (
    <svg className={className} width={size} height={(size * 88) / 100} viewBox="0 0 100 88" aria-hidden="true">
      <path d={PATH} fill={filled ? '#e60012' : '#2b3446'} stroke={filled ? '#1a0505' : '#0b0f18'} strokeWidth="7" strokeLinejoin="round" />
      {filled ? (
        <>
          <ellipse cx="40" cy="44" rx="5.8" ry="13" fill="#1a0505" />
          <ellipse cx="60" cy="44" rx="5.8" ry="13" fill="#1a0505" />
          <ellipse cx="40" cy="37.5" rx="3" ry="5" fill="#fff" />
          <ellipse cx="60" cy="37.5" rx="3" ry="5" fill="#fff" />
        </>
      ) : (
        <>
          <ellipse cx="40" cy="47" rx="4.6" ry="2.4" fill="#141a26" />
          <ellipse cx="60" cy="47" rx="4.6" ry="2.4" fill="#141a26" />
        </>
      )}
    </svg>
  );
});

interface HeartsProps {
  hearts: number;
  max: number;
  size?: number;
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
