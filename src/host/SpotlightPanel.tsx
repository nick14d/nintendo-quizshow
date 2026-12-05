import type { HostCommand, HostState } from '../../shared/types';
import { colorFor } from '../../shared/colors';

/** Spotlight: eine Person groß in der Streamview zeigen (statt Spielbrett). Nur Darstellung, ändert nichts am Spiel. */
export function SpotlightPanel({ hs, send }: { hs: HostState; send: (c: HostCommand) => void }) {
  const st = hs.publicState;
  const cur = st.spotlight;
  const pick = (target: string | null) => send({ type: 'spotlight', target: cur === target ? null : target });
  return (
    <div className="spotlight-panel" data-testid="spotlight-panel">
      <div className="spotlight-head">
        <span className="spotlight-title">Spotlight</span>
        <span className="muted small">{cur ? 'Groß in der Streamview' : 'Streamview zeigt das Spiel'}</span>
      </div>
      <div className="spotlight-chips">
        <button className={`spot-chip ${cur === 'host' ? 'on' : ''}`} style={{ ['--pc' as string]: '#e4312b', ['--pc-ink' as string]: '#fff' }} onClick={() => pick('host')} data-testid="spot-host">
          {st.hostName} <span className="spot-chip-role">Host</span>
        </button>
        {st.players.map((p) => (
          <button
            key={p.id}
            className={`spot-chip ${cur === p.id ? 'on' : ''}`}
            style={{ ['--pc' as string]: colorFor(p.color).hex, ['--pc-ink' as string]: colorFor(p.color).ink }}
            onClick={() => pick(p.id)}
            data-testid={`spot-${p.name}`}
          >
            {p.name}
          </button>
        ))}
      </div>
      <button className="btn btn-sm spot-off" disabled={!cur} onClick={() => send({ type: 'spotlight', target: null })} data-testid="spot-off">
        Zurück zum Spiel
      </button>
    </div>
  );
}
