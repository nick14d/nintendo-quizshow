import type { HostState } from '../../shared/types';

export function History({ hs }: { hs: HostState }) {
  const items = [...(hs.publicState.round?.history ?? [])].reverse();
  return (
    <div className="history" data-testid="history">
      {items.length === 0 && <p className="muted small">Noch keine Antworten in diesem Spiel.</p>}
      {items.map((h) => (
        <div key={h.seq} className={`history-row ${h.type}`}>
          <span className="history-icon">{h.type === 'correct' ? '✓' : h.type === 'wrong' ? '✕' : '»'}</span>
          <span className="history-player">{h.playerName}</span>
          <span className="history-what">{h.type === 'correct' ? h.fieldName : h.type === 'wrong' ? h.note ?? 'falsch' : 'übersprungen'}</span>
        </div>
      ))}
    </div>
  );
}
