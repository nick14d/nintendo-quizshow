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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [diagOpen, setDiagOpen] = useState(false);

  useEffect(() => {
    if (adopted.current || !conn.peerId) return;
    adopted.current = true;
    const s = pendingCamera.take();
    if (s) void media.startCamera(s);
  }, [conn.peerId, media]);

  // Menü schließt bei Klick außerhalb oder Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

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
      <div className={`self-menu ${menuOpen ? 'open' : ''}`} ref={menuRef}>
      <button
        type="button"
        className="self-menu-toggle"
        aria-expanded={menuOpen}
        aria-label={menuOpen ? 'Menü schließen' : 'Menü öffnen'}
        onClick={() => setMenuOpen((v) => !v)}
        data-testid="menu-toggle"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {conn.state.phase === 'lobby' && me && !me.ready && <span className="self-menu-dot" title="Noch nicht bereit" />}
      </button>
      <div className="self-bar" data-testid="self-bar" hidden={!menuOpen}>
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
