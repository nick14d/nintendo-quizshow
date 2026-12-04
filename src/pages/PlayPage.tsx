import { useEffect, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { Stage } from '../components/Stage';
import { useGameConnection } from '../lib/connection';
import { describeCameraError, pendingCamera, useMediaMesh } from '../lib/media';
import { storage } from '../lib/storage';
import { NotFoundPage } from './NotFoundPage';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { DiagPanel } from '../components/DiagPanel';
import { PLAYER_COLORS } from '../../shared/colors';

/** Teilnehmeransicht: exakt die Streamview plus eine kleine, ausblendbare Leiste für die eigene Kamera. */
export function PlayPage() {
  const { code: rawCode = '' } = useParams();
  const code = rawCode.toUpperCase();
  const creds = storage.getPlayer(code);
  const conn = useGameConnection(creds ? { role: 'player', code, token: creds.playerToken } : null);
  const media = useMediaMesh(conn.socket, conn.peerId, 'player');
  const adopted = useRef(false);
  const [barVisible, setBarVisible] = useState(true);
  const [diagOpen, setDiagOpen] = useState(false);

  useEffect(() => {
    if (adopted.current || !conn.peerId) return;
    adopted.current = true;
    const s = pendingCamera.take();
    if (s) void media.startCamera(s);
  }, [conn.peerId, media]);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const show = () => {
      setBarVisible(true);
      clearTimeout(t);
      t = setTimeout(() => setBarVisible(false), 3500);
    };
    show();
    window.addEventListener('mousemove', show);
    window.addEventListener('touchstart', show);
    return () => {
      clearTimeout(t);
      window.removeEventListener('mousemove', show);
      window.removeEventListener('touchstart', show);
    };
  }, []);

  if (!creds) return <Navigate to={`/join/${code}`} replace />;
  if (conn.status === 'kicked') {
    storage.clearPlayer(code);
    return <NotFoundPage title="Du wurdest entfernt" text="Der Host hat dich aus dieser Session entfernt." />;
  }
  if (conn.status === 'denied') {
    storage.clearPlayer(code);
    return <Navigate to={`/join/${code}`} replace />;
  }
  if (conn.status === 'notfound') return <NotFoundPage title="Session beendet" text="Diese Show gibt es nicht mehr." />;
  if (!conn.state) return <div className="page page-narrow"><p className="muted">Verbinde …</p></div>;

  const me = conn.state.players.find((p) => p.id === conn.playerId);
  return (
    <>
      <Stage state={conn.state} clockOffset={conn.clockOffset} streams={media.streams} selfId={conn.playerId} localStream={media.localStream} />
      <ConnectionBanner status={conn.status} />
      <div className={`self-bar ${barVisible ? 'visible' : ''}`} data-testid="self-bar">
        <span className="self-name">{me?.name}</span>
        {media.localStream ? (
          <button className="btn btn-sm" onClick={media.stopCamera}>Kamera aus</button>
        ) : (
          <button className="btn btn-sm btn-success" onClick={() => void media.startCamera()} data-testid="camera-on">Kamera an</button>
        )}
        {conn.state.phase === 'lobby' && me && (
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
        <FullscreenButton />
        {me && conn.state.phase !== 'round' && (
          <div className="color-pick" role="radiogroup" aria-label="Deine Farbe" data-testid="color-pick">
            <span className="small muted">Deine Farbe</span>
            {PLAYER_COLORS.map((c) => {
              const takenBy = conn.state!.players.find((o) => o.id !== me.id && o.color === c.id);
              const mine = me.color === c.id;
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
        )}
        {media.cameraError && <span className="error-text small">{describeCameraError(media.cameraError)}</span>}
      </div>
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
