import { useState } from 'react';
import { colorFor, COLORS_PER_ROW, PLAYER_COLORS } from '../../shared/colors';
import { MAX_TEAMS } from '../../shared/teams';
import type { HostCommand, HostState } from '../../shared/types';

/**
 * Teams (für beide Spielmodi): Der Host legt Teams mit Namen und Farbe an und teilt die Spieler ein.
 * Die Reihenfolge wechselt automatisch zwischen den Teams (A1, B1, A2, B2 …).
 */
export function TeamPanel({ hs, send }: { hs: HostState; send: (c: HostCommand) => void }) {
  const st = hs.publicState;
  const teams = st.teams;
  const [colorFor_, setColorFor] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const locked = st.phase === 'round' || (!!st.jeopardy && st.jeopardy.phase !== 'final');
  const lockText = st.phase === 'round' ? 'Teams lassen sich nach der Runde wieder ändern.' : 'Teams lassen sich nach dem Jeopardy-Spiel wieder ändern.';
  const anyMembers = teams.some((t) => st.players.some((p) => p.teamId === t.id));

  const saveName = (id: string) => {
    const v = names[id];
    if (v === undefined) return;
    const t = teams.find((x) => x.id === id);
    if (t && v.trim() && v.trim() !== t.name) send({ type: 'teamUpdate', teamId: id, name: v });
    setNames((n) => {
      const { [id]: _, ...rest } = n;
      return rest;
    });
  };

  return (
    <div className="team-panel" data-testid="team-panel">
      <div className="spotlight-head">
        <span className="spotlight-title">Teams</span>
        <span className="muted small">{anyMembers ? 'Teamspiel' : 'Jeder für sich'}</span>
      </div>
      {locked && teams.length > 0 && <p className="muted small team-lock">{lockText}</p>}

      {teams.map((t) => {
        const c = colorFor(t.color);
        const members = st.players.filter((p) => p.teamId === t.id);
        return (
          <div key={t.id} className="team-card" style={{ ['--pc' as string]: c.hex, ['--pc-ink' as string]: c.ink }} data-testid={`team-${t.name}`}>
            <div className="team-card-head">
              <button
                type="button"
                className="team-color-btn"
                onClick={() => setColorFor(colorFor_ === t.id ? null : t.id)}
                title="Teamfarbe ändern"
                aria-label={`Farbe von ${t.name} ändern`}
                data-testid={`team-color-${t.id}`}
              />
              <input
                className="input team-name"
                value={names[t.id] ?? t.name}
                maxLength={20}
                onChange={(e) => setNames((n) => ({ ...n, [t.id]: e.target.value }))}
                onBlur={() => saveName(t.id)}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                aria-label="Teamname"
                data-testid={`team-name-${t.id}`}
              />
              <span className="team-count muted small">{members.length}</span>
              <button className="btn btn-ghost btn-icon btn-sm" disabled={locked} onClick={() => send({ type: 'teamDelete', teamId: t.id })} title="Team löschen" aria-label={`${t.name} löschen`}>✕</button>
            </div>
            {colorFor_ === t.id && (
              <div className="color-rows team-colors" role="radiogroup" aria-label="Teamfarbe">
                {[0, 1].map((row) => (
                  <div className="color-row" key={row}>
                    {PLAYER_COLORS.slice(row * COLORS_PER_ROW, (row + 1) * COLORS_PER_ROW).map((pc) => {
                      const other = teams.find((o) => o.id !== t.id && o.color === pc.id);
                      return (
                        <button
                          key={pc.id}
                          type="button"
                          role="radio"
                          aria-checked={t.color === pc.id}
                          className={`swatch ${t.color === pc.id ? 'is-mine' : ''}`}
                          style={{ background: pc.hex }}
                          disabled={!!other}
                          title={other ? `${pc.name} (hat ${other.name})` : pc.name}
                          onClick={() => {
                            send({ type: 'teamUpdate', teamId: t.id, color: pc.id });
                            setColorFor(null);
                          }}
                          data-testid={`team-swatch-${pc.id}`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {teams.length > 0 && st.players.length > 0 && (
        <div className="team-assign" data-testid="team-assign">
          {st.players.map((p) => (
            <div key={p.id} className="team-assign-row">
              <span className="team-assign-name">{p.name}</span>
              <div className="team-assign-opts" role="radiogroup" aria-label={`Team von ${p.name}`}>
                {teams.map((t) => {
                  const on = p.teamId === t.id;
                  const c = colorFor(t.color);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className={`team-pick ${on ? 'on' : ''}`}
                      style={{ ['--pc' as string]: c.hex, ['--pc-ink' as string]: c.ink }}
                      disabled={locked}
                      onClick={() => send({ type: 'teamAssign', playerId: p.id, teamId: on ? null : t.id })}
                      title={on ? `Aus ${t.name} nehmen` : `In ${t.name}`}
                      data-testid={`assign-${p.name}-${t.name}`}
                    >
                      {t.name.replace(/^Team\s+/i, '')}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {anyMembers && st.players.some((p) => !p.teamId) && (
        <p className="error-text small team-lock" data-testid="team-missing">Noch ohne Team: {st.players.filter((p) => !p.teamId).map((p) => p.name).join(', ')}. Vor dem Start müssen alle in einem Team sein.</p>
      )}
      <div className="team-actions">
        <button className="btn btn-sm" disabled={locked || teams.length >= MAX_TEAMS} onClick={() => send({ type: 'teamCreate' })} data-testid="team-add">Team hinzufügen</button>
        {st.players.length >= 2 && (
          <button className="btn btn-sm" disabled={locked} onClick={() => send({ type: 'teamsRandom', count: Math.max(2, teams.length) })} data-testid="team-random">
            Zufällig auf {Math.max(2, teams.length)} Teams verteilen
          </button>
        )}
        {teams.length > 0 && (
          <button className="btn btn-sm btn-ghost" disabled={locked} onClick={() => send({ type: 'teamsClear' })} data-testid="team-clear">Teams auflösen</button>
        )}
      </div>
      {teams.length === 0 && <p className="muted small">Zum Beispiel 2 gegen 2. Jedes Team spielt mit seiner Farbe, die Punkte der Mitglieder werden zusammengezählt.</p>}
    </div>
  );
}
