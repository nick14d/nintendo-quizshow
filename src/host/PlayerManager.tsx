import { useState } from 'react';
import { colorFor } from '../../shared/colors';
import type { HostCommand, HostState } from '../../shared/types';
import { Hearts } from '../components/Heart';

interface Props {
  hs: HostState;
  send: (cmd: HostCommand) => void;
  rtc?: Record<string, RTCPeerConnectionState>;
}

const RTC_LABEL: Record<string, string> = {
  new: 'Video: verbindet …',
  connecting: 'Video: verbindet …',
  connected: 'Video: verbunden',
  disconnected: 'Video: unterbrochen',
  failed: 'Video: fehlgeschlagen',
  closed: 'Video: getrennt',
};

/** Teilnehmerliste mit allen Verwaltungsaktionen. */
export function PlayerManager({ hs, send, rtc = {} }: Props) {
  const st = hs.publicState;
  const inRound = st.phase === 'round';
  const [confirmKick, setConfirmKick] = useState<string | null>(null);
  const [editPoints, setEditPoints] = useState<{ id: string; value: string } | null>(null);

  return (
    <div className="pm" data-testid="player-manager">
      {st.players.length === 0 && <p className="muted pm-empty">Noch niemand da. Schick den Einladungslink an deine Freunde.</p>}
      {st.players.map((p, i) => {
        const isTurn = inRound && st.round?.turnPlayerId === p.id;
        return (
          <div key={p.id} className={`pm-row ${isTurn ? 'is-turn' : ''} ${p.eliminated && st.phase !== 'lobby' ? 'is-out' : ''}`} data-testid={`pm-${p.name}`}>
            <div className="pm-order">
              <button className="btn btn-ghost btn-icon" disabled={i === 0} onClick={() => send({ type: 'movePlayer', playerId: p.id, direction: -1 })} title="Nach oben" aria-label={`${p.name} nach oben`}>↑</button>
              <button className="btn btn-ghost btn-icon" disabled={i === st.players.length - 1} onClick={() => send({ type: 'movePlayer', playerId: p.id, direction: 1 })} title="Nach unten" aria-label={`${p.name} nach unten`}>↓</button>
            </div>
            <div className="pm-main">
              <div className="pm-name-line">
                <span className={`dot ${p.connected ? 'on' : 'off'}`} title={p.connected ? 'Verbunden' : 'Getrennt'} />
                <span className="pm-dot" style={{ background: colorFor(p.color).hex }} aria-hidden="true" />
                <span className="pm-name">{p.name}</span>
                {isTurn && <span className="pm-tag turn">Am Zug</span>}
                {st.phase === 'lobby' && <span className={`pm-tag ${p.ready ? 'ready' : ''}`}>{p.ready ? 'Bereit' : 'Wartet'}</span>}
                {p.eliminated && st.phase !== 'lobby' && <span className="pm-tag out">Raus</span>}
                <span className={`pm-cam rtc-${rtc[p.id] ?? 'none'}`} title="Status der direkten Videoverbindung zwischen dir und diesem Spieler">
                  {p.hasCamera ? 'Kamera an' : 'Kamera aus'}
                  {p.connected && rtc[p.id] ? ` · ${RTC_LABEL[rtc[p.id]]}` : ''}
                </span>
              </div>
              {st.phase !== 'lobby' && (
                <div className="pm-stats">
                  <div className="pm-stat">
                    <button className="btn btn-sm btn-icon" onClick={() => send({ type: 'adjustHearts', playerId: p.id, delta: -1 })} aria-label={`${p.name} Herz abziehen`} data-testid={`heart-minus-${p.name}`}>−</button>
                    <Hearts hearts={p.hearts} max={p.maxHearts} size={18} />
                    <button className="btn btn-sm btn-icon" onClick={() => send({ type: 'adjustHearts', playerId: p.id, delta: 1 })} aria-label={`${p.name} Herz hinzufügen`} data-testid={`heart-plus-${p.name}`}>+</button>
                  </div>
                  <div className="pm-stat">
                    <button className="btn btn-sm btn-icon" onClick={() => send({ type: 'adjustPoints', playerId: p.id, delta: -1 })} aria-label={`${p.name} Punkt abziehen`}>−</button>
                    {editPoints?.id === p.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const v = parseInt(editPoints.value, 10);
                          if (!Number.isNaN(v)) send({ type: 'setPoints', playerId: p.id, points: v });
                          setEditPoints(null);
                        }}
                      >
                        <input className="input pm-points-input" autoFocus value={editPoints.value} onChange={(e) => setEditPoints({ id: p.id, value: e.target.value })} onBlur={() => setEditPoints(null)} inputMode="numeric" />
                      </form>
                    ) : (
                      <button className="pm-points" onClick={() => setEditPoints({ id: p.id, value: String(p.points) })} title="Punktestand direkt bearbeiten" data-testid={`points-${p.name}`}>{p.points} P</button>
                    )}
                    <button className="btn btn-sm btn-icon" onClick={() => send({ type: 'adjustPoints', playerId: p.id, delta: 1 })} aria-label={`${p.name} Punkt hinzufügen`} data-testid={`points-plus-${p.name}`}>+</button>
                  </div>
                </div>
              )}
              <div className="pm-actions">
                {inRound && !p.eliminated && !isTurn && (
                  <button className="btn btn-sm" onClick={() => send({ type: 'setTurn', playerId: p.id })}>Ist dran</button>
                )}
                {inRound && (
                  <button className="btn btn-sm" onClick={() => send({ type: 'setEliminated', playerId: p.id, eliminated: !p.eliminated })} data-testid={`elim-${p.name}`}>
                    {p.eliminated ? 'Wieder aktivieren' : 'Eliminieren'}
                  </button>
                )}
                {confirmKick === p.id ? (
                  <>
                    <button className="btn btn-sm btn-danger" onClick={() => { send({ type: 'kickPlayer', playerId: p.id }); setConfirmKick(null); }} data-testid={`kick-confirm-${p.name}`}>Wirklich entfernen</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => setConfirmKick(null)}>Abbrechen</button>
                  </>
                ) : (
                  <button className="btn btn-sm btn-ghost" onClick={() => setConfirmKick(p.id)} data-testid={`kick-${p.name}`}>Entfernen</button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
