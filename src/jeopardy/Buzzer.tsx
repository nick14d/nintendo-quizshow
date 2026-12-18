import { useCallback, useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { JPublicState } from '../../shared/jeopardy';

/**
 * Buzzer der Teilnehmer. Der Klick wird nur an den Server geschickt; ob er zählt, entscheidet der Server.
 * Pro Freigabe wird höchstens einmal gesendet (Doppelklicks und Tastenwiederholung gehen nicht durch).
 */
export function Buzzer({ socket, j, selfId, isMate }: { socket: Socket | null; j: JPublicState; selfId: string | null; isMate?: (id: string) => boolean }) {
  const [sentRound, setSentRound] = useState<number | null>(null);
  const [rejected, setRejected] = useState<string | null>(null);
  const q = j.question;
  const active = j.phase === 'question' && !!q && !q.resolved;
  const me = selfId ?? '';
  const lockedOut = j.lockedOut.includes(me);
  const mine = j.answeringId === me;
  // Teamspiel: antwortet ein Teamkollege, ist das ganze Team dran
  const mateTurn = !mine && !!j.answeringId && !!isMate?.(j.answeringId);
  const canBuzz = active && j.buzzer === 'open' && !lockedOut && !j.paused && sentRound !== j.buzzerRound;

  useEffect(() => setRejected(null), [j.buzzerRound, q?.openedAt]);

  const buzz = useCallback(() => {
    if (!canBuzz || !socket) return;
    setSentRound(j.buzzerRound);
    socket.timeout(4000).emit('jeopardy:buzz', null, (err: unknown, r: { ok: boolean; error?: string }) => {
      if (err) setRejected('Keine Verbindung');
      else if (!r.ok) setRejected(r.error ?? 'Zu spät');
    });
  }, [canBuzz, socket, j.buzzerRound]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      buzz();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [buzz]);

  if (!active) return null;
  let label = 'Warte auf Freigabe';
  let tone = 'idle';
  if (mine) [label, tone] = ['Du bist dran!', 'mine'];
  else if (mateTurn) [label, tone] = ['Dein Team ist dran!', 'mine'];
  else if (lockedOut) [label, tone] = ['Gesperrt', 'out'];
  else if (j.answeringId && j.answeringBy === 'turn') [label, tone] = ['Warte …', 'idle'];
  else if (j.answeringId) [label, tone] = ['Zu spät', 'late'];
  else if (sentRound === j.buzzerRound && j.buzzer === 'open') [label, tone] = [rejected ?? 'Gesendet …', 'late'];
  else if (j.buzzer === 'open' && !j.paused) [label, tone] = [j.steal ? 'Klauen!' : 'Buzzer', 'ready'];
  return (
    <div className={`jbuzzer tone-${tone}`} data-testid="buzzer-wrap">
      <button type="button" className="jbuzzer-btn" onClick={buzz} disabled={!canBuzz} data-testid="buzzer" data-tone={tone} aria-label="Buzzer">
        <span className="jbuzzer-label display">{label}</span>
      </button>
      {tone === 'ready' && <span className="jbuzzer-key">Leertaste</span>}
    </div>
  );
}
