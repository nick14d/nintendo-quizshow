import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Stage } from '../components/Stage';
import { useGameConnection } from '../lib/connection';
import { useMediaMesh } from '../lib/media';
import { NotFoundPage } from './NotFoundPage';
import { ConnectionBanner } from '../components/ConnectionBanner';

/** Streamview für OBS / Bildschirmfreigabe. Zeigt nur öffentliche Informationen. */
export function StreamPage() {
  const { code: rawCode = '' } = useParams();
  const code = rawCode.toUpperCase();
  const streamKey = new URLSearchParams(window.location.hash.slice(1)).get('k') ?? '';
  const conn = useGameConnection(streamKey ? { role: 'stream', code, streamKey } : null);
  const media = useMediaMesh(conn.socket, conn.peerId, 'stream');
  const [hint, setHint] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setHint(false), 4000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen().catch(() => {});
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  if (!streamKey || conn.status === 'denied') return <NotFoundPage title="Kein Zugriff" text="Die Streamview öffnest du über den Button im Host-Panel." />;
  if (conn.status === 'notfound') return <NotFoundPage title="Session beendet" text="Diese Show gibt es nicht mehr." />;
  if (!conn.state) return <div className="page page-narrow"><p className="muted">Verbinde …</p></div>;
  return (
    <>
      <Stage state={conn.state} clockOffset={conn.clockOffset} streams={media.streams} />
      <ConnectionBanner status={conn.status} />
      {hint && <div className="stream-hint">Taste F: Vollbild</div>}
    </>
  );
}
