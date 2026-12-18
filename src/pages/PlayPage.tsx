import { useEffect, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { Stage } from '../components/Stage';
import { JeopardyStage } from '../jeopardy/JeopardyStage';
import { Buzzer } from '../jeopardy/Buzzer';
import { ItemMenuList, ItemPrivatePanels } from '../jeopardy/ItemPanels';
import { useGameConnection } from '../lib/connection';
import { describeCameraError, pendingCamera, useMediaMesh } from '../lib/media';
import { storage } from '../lib/storage';
import { NotFoundPage } from './NotFoundPage';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { DiagPanel } from '../components/DiagPanel';
import { colorFor, COLORS_PER_ROW, PLAYER_COLORS } from '../../shared/colors';
import { Radio } from '../components/Radio';
import { DropMenu } from '../components/DropMenu';
import { sameTeam } from '../lib/teams';
import { SoundControls } from '../components/SoundControls';

/** Teilnehmeransicht: exakt die Streamview plus eine kleine, ausblendbare Leiste für die eigene Kamera. */
export function PlayPage() {
  const { code: rawCode = '' } = useParams();
  const code = rawCode.toUpperCase();
  const creds = storage.getPlayer(code);
  const conn = useGameConnection(creds ? { role: 'player', code, token: creds.playerToken } : null);
  const media = useMediaMesh(conn.socket, conn.peerId, 'player');
  const adopted = useRef(false);
  const [diagOpen, setDiagOpen] = useState(false);

  useEffect(() => {
    if (adopted.current || !conn.peerId) return;
    adopted.current = true;
    const s = pendingCamera.take();
    if (s) void media.startCamera(s);
  }, [conn.peerId, media]);


  if (!creds) return <Navigate to={`/join/${code}`} replace />;
  if (conn.status === 'kicked') {
    storage.clearPlayer(code);
    return <NotFoundPage title="Du wurdest entfernt" text="Der Host hat dich aus dieser Show entfernt." />;
  }
  if (conn.status === 'denied') {
    storage.clearPlayer(code);
    return <Navigate to={`/join/${code}`} replace />;
  }
  if (conn.status === 'notfound') return <NotFoundPage title="Show beendet" text="Diese Show gibt es nicht mehr." />;
  if (!conn.state) return <div className="page page-narrow"><p className="muted">Verbinde …</p></div>;

  const me = conn.state.players.find((p) => p.id === conn.playerId);
  return (
    <>
      {conn.state.mode === 'jeopardy' && conn.state.jeopardy ? (
        <>
          <JeopardyStage state={conn.state} clockOffset={conn.clockOffset} streams={media.streams} selfId={conn.playerId} localStream={media.localStream} jPrivate={conn.jPrivate}
            onUseItem={(target) =>
              new Promise((res) => {
                if (!conn.socket) return res('Keine Verbindung.');
                conn.socket.timeout(5000).emit('jeopardy:use', target ?? null, (err: unknown, r?: { ok: boolean; error?: string }) => res(err ? 'Keine Antwort vom Server.' : r?.ok ? null : r?.error ?? 'Fehler.'));
              })
            }
          />
          <Buzzer socket={conn.socket} j={conn.state.jeopardy} selfId={conn.playerId} isMate={(id) => sameTeam(conn.state!, id, conn.playerId ?? '')} />
          <ItemPrivatePanels j={conn.state.jeopardy} priv={conn.jPrivate} socket={conn.socket} />
        </>
      ) : (
        <Stage state={conn.state} clockOffset={conn.clockOffset} streams={media.streams} selfId={conn.playerId} localStream={media.localStream} />
      )}
      <ConnectionBanner status={conn.status} />
      <DropMenu badge={conn.state.phase === 'lobby' && !conn.state.jeopardy && me && !me.ready ? <span className="self-menu-dot" title="Noch nicht bereit" /> : null}>
        <span className="self-name">{me?.name}</span>
        {media.localStream ? (
          <button className="btn btn-sm" onClick={media.stopCamera}>Kamera aus</button>
        ) : (
          <button className="btn btn-sm btn-success" onClick={() => void media.startCamera()} data-testid="camera-on">Kamera an</button>
        )}
        {conn.state.phase === 'lobby' && !conn.state.jeopardy && me && (
          <button
            className={`btn btn-sm ${me.ready ? 'btn-success' : 'btn-primary'}`}
            onClick={() => conn.socket?.emit('player:ready', !me.ready)}
            data-testid="ready-toggle"
          >
            {me.ready ? 'Bereit ✓' : 'Ich bin bereit'}
          </button>
        )}
        {media.localStream && me && (
          <button className="btn btn-sm" onClick={() => conn.socket?.emit('camera:mirror', !me.mirrored)} data-testid="mirror-toggle">
            {me.mirrored ? 'Spiegeln aus' : 'Spiegeln'}
          </button>
        )}
        <button className="btn btn-sm btn-ghost" onClick={() => setDiagOpen((v) => !v)} data-testid="diag-open">Verbindungstest</button>
        <SoundControls />
        <FullscreenButton />
        {me && me.teamId && (
          <div className="small team-note" data-testid="my-team">
            Du spielst in <b style={{ color: colorFor(me.color).hex }}>{conn.state.teams.find((t) => t.id === me.teamId)?.name}</b>. Deine Kamera trägt die Teamfarbe.
          </div>
        )}
        {me && !me.teamId && conn.state.phase === 'lobby' && !conn.state.jeopardy && (
          <div className="color-pick" role="radiogroup" aria-label="Deine Farbe" data-testid="color-pick">
            <span className="small muted">Deine Farbe</span>
            <div className="color-rows">
              {[0, 1].map((row) => (
                <div className="color-row" key={row}>
                  {PLAYER_COLORS.slice(row * COLORS_PER_ROW, (row + 1) * COLORS_PER_ROW).map((c) => {
                    const takenBy = conn.state!.players.find((o) => o.id !== me.id && o.ownColor === c.id);
                    const mine = me.ownColor === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="radio"
                        aria-checked={mine}
                        className={`swatch ${mine ? 'is-mine' : ''}`}
                        style={{ background: c.hex }}
                        disabled={!!takenBy}
                        title={takenBy ? `${c.name} (vergeben an ${takenBy.name})` : c.name}
                        onClick={() => conn.socket?.emit('player:color', c.id)}
                        data-testid={`color-${c.id}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
        {conn.state.jeopardy && <ItemMenuList items={conn.state.jeopardy.items} />}
        <Radio />
        {media.cameraError && <span className="error-text small">{describeCameraError(media.cameraError)}</span>}
      </DropMenu>
      {diagOpen && (
        <DiagPanel
          peers={media.peers}
          names={Object.fromEntries(conn.state.players.map((p) => [p.id, p.name]))}
          diagnostics={media.diagnostics}
          onClose={() => setDiagOpen(false)}
        />
      )}
    </>
  );
}

export function FullscreenButton() {
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  };
  return <button className="btn btn-sm btn-ghost" onClick={toggle} title="Vollbild (F)">Vollbild</button>;
}
