import { useEffect, useState, type DragEvent } from 'react';
import { colorFor, COLORS_PER_ROW, PLAYER_COLORS } from '../../shared/colors';
import { MAX_TEAMS, type Team } from '../../shared/teams';
import type { HostCommand, HostState, PublicPlayer } from '../../shared/types';

type Send = (c: HostCommand) => void;

/**
 * Teams (für beide Spielmodi). Im Pult nur eine kompakte Übersicht mit Knopf;
 * eingerichtet wird in einem großen Fenster mit einer Spalte pro Team (wie Team-Lobbys in Spielen):
 * Spieler aus "Ohne Team" in eine Teamspalte ziehen oder anklicken und dann die Spalte anklicken.
 */
export function TeamPanel({ hs, send }: { hs: HostState; send: Send }) {
  const st = hs.publicState;
  const [open, setOpen] = useState(false);
  const used = st.teams.filter((t) => st.players.some((p) => p.teamId === t.id));
  const solo = st.players.filter((p) => !p.teamId);
  return (
    <div className="team-panel" data-testid="team-panel">
      <div className="spotlight-head">
        <span className="spotlight-title">Teams</span>
        <span className="muted small">{used.length ? `${used.length} Teams` : 'Jeder für sich'}</span>
      </div>
      {st.teams.length > 0 && (
        <div className="team-summary">
          {st.teams.map((t) => {
            const c = colorFor(t.color);
            const m = st.players.filter((p) => p.teamId === t.id);
            return (
              <div key={t.id} className="team-sum-row" style={{ ['--pc' as string]: c.hex, ['--pc-ink' as string]: c.ink }}>
                <span className="team-sum-name">{t.name}</span>
                <span className="team-sum-members">{m.length ? m.map((p) => p.name).join(', ') : 'leer'}</span>
              </div>
            );
          })}
          {used.length > 0 && solo.length > 0 && <p className="error-text small team-lock" data-testid="team-missing">Noch ohne Team: {solo.map((p) => p.name).join(', ')}</p>}
        </div>
      )}
      <button className="btn btn-sm team-open" onClick={() => setOpen(true)} data-testid="team-open">
        {st.teams.length ? 'Teams bearbeiten' : 'Teams erstellen'}
      </button>
      {open && <TeamSetup hs={hs} send={send} onClose={() => setOpen(false)} />}
    </div>
  );
}

function TeamSetup({ hs, send, onClose }: { hs: HostState; send: Send; onClose: () => void }) {
  const st = hs.publicState;
  const teams = st.teams;
  const [picked, setPicked] = useState<string | null>(null);
  const [colorOpen, setColorOpen] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const locked = st.phase === 'round' || (!!st.jeopardy && st.jeopardy.phase !== 'final');
  const solo = st.players.filter((p) => !p.teamId);
  const anyMembers = teams.some((t) => st.players.some((p) => p.teamId === t.id));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const moveTo = (teamId: string | null, playerId = picked) => {
    if (!playerId || locked) return;
    const p = st.players.find((x) => x.id === playerId);
    if (p && p.teamId !== teamId) send({ type: 'teamAssign', playerId, teamId });
    setPicked(null);
  };
  const dropProps = (key: string, teamId: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (locked) return;
      e.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      moveTo(teamId, e.dataTransfer.getData('text/plain'));
    },
    onClick: () => picked && moveTo(teamId),
  });

  const chip = (p: PublicPlayer) => (
    <button
      key={p.id}
      type="button"
      className={`tsetup-chip ${picked === p.id ? 'is-picked' : ''}`}
      draggable={!locked}
      onDragStart={(e) => e.dataTransfer.setData('text/plain', p.id)}
      onClick={(e) => {
        e.stopPropagation();
        if (!locked) setPicked(picked === p.id ? null : p.id);
      }}
      disabled={locked}
      data-testid={`tchip-${p.name}`}
    >
      <span className={`dot ${p.connected ? 'on' : 'off'}`} />
      {p.name}
    </button>
  );

  return (
    <div className="tsetup-back" onClick={onClose}>
      <div className="tsetup" role="dialog" aria-label="Teams einrichten" onClick={(e) => e.stopPropagation()} data-testid="team-setup">
        <div className="tsetup-head">
          <div>
            <h2>Teams einrichten</h2>
            <p className="muted small">
              {locked
                ? 'Während eines laufenden Spiels lassen sich die Teams nicht ändern.'
                : 'Ziehe Spieler in ein Team. Oder klick erst auf einen Spieler und dann auf das Team. Die Farbe änderst du über den Kreis im Teamkopf.'}
            </p>
          </div>
          <div className="tsetup-head-actions">
            {st.players.length >= 2 && (
              <button className="btn btn-sm" disabled={locked} onClick={() => send({ type: 'teamsRandom', count: Math.max(2, teams.length) })} data-testid="team-random">
                Zufällig verteilen
              </button>
            )}
            {teams.length > 0 && (
              <button className="btn btn-sm btn-ghost" disabled={locked} onClick={() => send({ type: 'teamsClear' })} data-testid="team-clear">Alle Teams auflösen</button>
            )}
            <button className="btn btn-primary" onClick={onClose} data-testid="team-done">Fertig</button>
          </div>
        </div>

        <div className={`tsetup-pool ${over === 'pool' ? 'is-over' : ''} ${picked ? 'is-target' : ''}`} {...dropProps('pool', null)} data-testid="team-pool">
          <span className="tsetup-pool-label">Ohne Team</span>
          <div className="tsetup-chips">
            {solo.map(chip)}
            {solo.length === 0 && <span className="muted small">{st.players.length ? 'Alle sind in einem Team.' : 'Noch keine Spieler da.'}</span>}
          </div>
        </div>
        {anyMembers && solo.length > 0 && <p className="error-text small tsetup-warn" data-testid="team-setup-missing">Vor dem Start müssen alle in einem Team sein.</p>}

        <div className="tsetup-teams">
          {teams.map((t) => (
            <TeamColumn
              key={t.id}
              team={t}
              teams={teams}
              members={st.players.filter((p) => p.teamId === t.id)}
              chip={chip}
              locked={locked}
              over={over === t.id}
              target={!!picked}
              colorOpen={colorOpen === t.id}
              onColorToggle={() => setColorOpen(colorOpen === t.id ? null : t.id)}
              onColor={(c) => {
                send({ type: 'teamUpdate', teamId: t.id, color: c });
                setColorOpen(null);
              }}
              onDelete={() => send({ type: 'teamDelete', teamId: t.id })}
              drop={dropProps(t.id, t.id)}
            />
          ))}
          {teams.length < MAX_TEAMS && (
            <button className="tsetup-add" disabled={locked} onClick={() => send({ type: 'teamCreate' })} data-testid="team-add">
              <span className="tsetup-add-plus">+</span>
              Team hinzufügen
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function TeamColumn(p: {
  team: Team;
  teams: Team[];
  members: PublicPlayer[];
  chip: (p: PublicPlayer) => JSX.Element;
  locked: boolean;
  over: boolean;
  target: boolean;
  colorOpen: boolean;
  onColorToggle: () => void;
  onColor: (c: number) => void;
  onDelete: () => void;
  drop: Record<string, unknown>;
}) {
  const c = colorFor(p.team.color);
  return (
    <div
      className={`tsetup-col ${p.over ? 'is-over' : ''} ${p.target ? 'is-target' : ''}`}
      style={{ ['--pc' as string]: c.hex, ['--pc-ink' as string]: c.ink }}
      {...p.drop}
      data-testid={`team-${p.team.name}`}
    >
      <div className="tsetup-col-head">
        <button
          type="button"
          className="tsetup-color"
          onClick={(e) => {
            e.stopPropagation();
            p.onColorToggle();
          }}
          title="Farbe ändern"
          aria-label={`Farbe von ${p.team.name} ändern`}
          data-testid={`team-color-${p.team.id}`}
        />
        <span className="tsetup-col-name display">{p.team.name}</span>
        <span className="tsetup-col-count">{p.members.length}</span>
        <button
          type="button"
          className="tsetup-col-x"
          disabled={p.locked}
          onClick={(e) => {
            e.stopPropagation();
            p.onDelete();
          }}
          title="Team löschen"
          aria-label={`${p.team.name} löschen`}
        >
          ✕
        </button>
      </div>
      {p.colorOpen && (
        <div className="tsetup-colors" onClick={(e) => e.stopPropagation()}>
          {[0, 1].map((row) => (
            <div className="color-row" key={row}>
              {PLAYER_COLORS.slice(row * COLORS_PER_ROW, (row + 1) * COLORS_PER_ROW).map((pc) => {
                const other = p.teams.find((o) => o.id !== p.team.id && o.color === pc.id);
                return (
                  <button
                    key={pc.id}
                    type="button"
                    className={`swatch ${p.team.color === pc.id ? 'is-mine' : ''}`}
                    style={{ background: pc.hex }}
                    disabled={!!other}
                    title={other ? `${pc.name} (hat ${other.name})` : pc.name}
                    onClick={() => p.onColor(pc.id)}
                    data-testid={`team-swatch-${pc.id}`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      )}
      <div className="tsetup-col-body">
        {p.members.map(p.chip)}
        {p.members.length === 0 && <span className="tsetup-empty">Spieler hierher ziehen</span>}
      </div>
    </div>
  );
}
