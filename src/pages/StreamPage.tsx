import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Stage } from '../components/Stage';
import { JeopardyStage } from '../jeopardy/JeopardyStage';
import { useGameConnection } from '../lib/connection';
import { useMediaMesh } from '../lib/media';
import { NotFoundPage } from './NotFoundPage';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { setSoundEnabled, soundEnabled } from '../lib/sound';

/** Streamview für OBS / Bildschirmfreigabe. Zeigt nur öffentliche Informationen. */
export function StreamPage() {
  const { code: rawCode = '' } = useParams();
  const code = rawCode.toUpperCase();
  const streamKey = new URLSearchParams(window.location.hash.slice(1)).get('k') ?? '';
  const conn = useGameConnection(streamKey ? { role: 'stream', code, streamKey } : null);
  const media = useMediaMesh(conn.socket, conn.peerId, 'stream');
  const [hint, setHint] = useState<string | null>('Taste F: Vollbild · M: Ton an/aus');

  useEffect(() => {
    let t = setTimeout(() => setHint(null), 4000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen().catch(() => {});
      }
      if (e.key === 'm' || e.key === 'M') {
        const on = !soundEnabled();
        setSoundEnabled(on);
        setHint(on ? 'Ton an' : 'Ton aus');
        clearTimeout(t);
        t = setTimeout(() => setHint(null), 1500);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  if (!streamKey || conn.status === 'denied') return <NotFoundPage title="Kein Zugriff" text="Die Streamview öffnest du über den Button im Host-Panel." />;
  if (conn.status === 'notfound') return <NotFoundPage title="Show beendet" text="Diese Show gibt es nicht mehr." />;
  if (!conn.state) return <div className="page page-narrow"><p className="muted">Verbinde …</p></div>;
  return (
    <>
      {conn.state.mode === 'jeopardy' && conn.state.jeopardy ? (
        <JeopardyStage state={conn.state} clockOffset={conn.clockOffset} streams={media.streams} jStream={conn.jStream} />
      ) : (
        <Stage state={conn.state} clockOffset={conn.clockOffset} streams={media.streams} />
      )}
      <ConnectionBanner status={conn.status} />
      {hint && <div className="stream-hint" key={hint}>{hint}</div>}
    </>
  );
}
