import { useEffect, useRef } from 'react';
import type { PublicState } from '../../shared/types';
import { sfx } from '../lib/sound';
import { useCountdownRemaining } from './useCountdown';

/** Spielt passende Sounds zu Zustandswechseln der Bühne. */
export function useStageSounds(state: PublicState, clockOffset: number) {
  const prev = useRef<{ seq: number | null; phase: string; out: Set<string> } | null>(null);

  useEffect(() => {
    const seq = state.round?.lastEvent?.seq ?? null;
    const out = new Set(state.players.filter((p) => p.eliminated).map((p) => p.id));
    const p = prev.current;
    prev.current = { seq, phase: state.phase, out };
    if (!p) return; // erster Stand nach dem Laden: kein Ton

    if (p.phase !== state.phase) {
      if (state.phase === 'round') sfx.roundStart();
      else if (state.phase === 'roundResult') sfx.roundEnd();
      else if (state.phase === 'final') sfx.final();
      return;
    }
    if (state.phase !== 'round') return;
    const newlyOut = [...out].some((id) => !p.out.has(id));
    const ev = state.round?.lastEvent;
    if (ev && seq !== p.seq) {
      if (ev.type === 'correct') sfx.correct();
      else if (ev.type === 'wrong' || ev.type === 'timeout') (newlyOut ? sfx.eliminated : sfx.wrong)();
    }
  }, [state]);

  // Countdown: leiser Tick bei 3, 2, 1
  const remaining = useCountdownRemaining(state.round?.countdown, clockOffset);
  const running = state.round?.countdown?.status === 'running';
  const sec = Math.ceil(remaining / 1000);
  const lastTick = useRef<number | null>(null);
  useEffect(() => {
    if (!running) {
      lastTick.current = null;
      return;
    }
    if (sec >= 1 && sec <= 3 && lastTick.current !== sec) {
      lastTick.current = sec;
      sfx.tick();
    }
  }, [running, sec]);
}
