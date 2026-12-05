import { useEffect, useState } from 'react';
import type { CountdownState } from '../../shared/types';

/** Restzeit in ms, berechnet aus Server-Endzeit und synchronisierter Uhr. */
export function useCountdownRemaining(cd: CountdownState | undefined | null, clockOffset: number): number {
  const calc = () => {
    if (!cd) return 0;
    if (cd.status === 'running' && cd.endsAt) return Math.min(cd.durationMs, Math.max(0, cd.endsAt - (Date.now() + clockOffset)));
    return cd.remainingMs;
  };
  const [remaining, setRemaining] = useState(calc);
  useEffect(() => {
    setRemaining(calc());
    if (!cd || cd.status !== 'running') return;
    let raf = 0;
    const loop = () => {
      setRemaining(calc());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cd?.status, cd?.endsAt, cd?.remainingMs, clockOffset]);
  return remaining;
}
