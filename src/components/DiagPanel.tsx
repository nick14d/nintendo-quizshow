import { useEffect, useState } from 'react';
import { probeNetwork, type NetworkProbe, type PeerDiag, type PeerInfo } from '../lib/media';

interface Props {
  peers: PeerInfo[];
  names: Record<string, string>;
  diagnostics: () => Promise<PeerDiag[]>;
  onClose: () => void;
}

const STATE: Record<string, string> = {
  new: 'startet', connecting: 'verbindet …', connected: 'verbunden', disconnected: 'unterbrochen', failed: 'fehlgeschlagen', closed: 'geschlossen',
};

/** Verbindungstest: zeigt, welche Wege dieser Browser nutzen kann und ob Videodaten ankommen. */
export function DiagPanel({ peers, names, diagnostics, onClose }: Props) {
  const [probe, setProbe] = useState<NetworkProbe | null>(null);
  const [rows, setRows] = useState<PeerDiag[]>([]);

  useEffect(() => {
    void probeNetwork().then(setProbe);
    let alive = true;
    const tick = async () => {
      const d = await diagnostics();
      if (alive) setRows(d);
    };
    void tick();
    const t = setInterval(tick, 1500);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [diagnostics]);

  const label = (peerId: string) => {
    const p = peers.find((x) => x.peerId === peerId);
    if (!p) return 'Unbekannt';
    if (p.kind === 'host') return 'Host';
    if (p.kind === 'stream') return 'Streamview';
    return names[p.playerId ?? ''] ?? 'Spieler';
  };
  const ok = (b: boolean | undefined) => (b === undefined ? '…' : b ? '✓' : '✕');

  return (
    <div className="diag" role="dialog" aria-label="Verbindungstest" data-testid="diag-panel">
      <div className="diag-head">
        <b>Verbindungstest</b>
        <button className="btn btn-sm btn-ghost" onClick={onClose}>Schließen</button>
      </div>
      <div className="diag-probe">
        <span>Dein Netzwerk:</span>
        <span className={probe?.host ? 'good' : ''}>{ok(probe?.host)} lokal</span>
        <span className={probe?.srflx ? 'good' : probe ? 'bad' : ''}>{ok(probe?.srflx)} öffentlich (STUN)</span>
        <span className={probe?.relay ? 'good' : probe ? 'bad' : ''}>{ok(probe?.relay)} Vermittler (TURN)</span>
      </div>
      {probe && (
        <p className="diag-hint muted small" data-testid="diag-turn">
          Vermittler: {probe.turnHosts.length ? probe.turnHosts.join(', ') : 'keiner eingerichtet'}
        </p>
      )}
      {probe && !probe.relay && (
        <p className="diag-hint">
          Der Vermittler-Server ist von hier nicht erreichbar. Bei strengen Netzen wie DS-Lite oder Mobilfunk kommen Kameras dann nicht an.
          {probe.candidateErrors.length > 0 && <><br />Fehler: {probe.candidateErrors.slice(0, 4).join(' · ')}</>}
          {probe.error && <><br />{probe.error}</>}
        </p>
      )}
      <table className="diag-table">
        <thead><tr><th>Mit</th><th>Status</th><th>Weg</th><th>Empfangen</th><th>Bilder</th><th>Gesendet</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.peerId}>
              <td>{label(r.peerId)}</td>
              <td className={r.state === 'connected' ? 'good' : r.state === 'failed' ? 'bad' : ''}>{STATE[r.state] ?? r.state}</td>
              <td>{r.route === 'relay' ? 'über Vermittler' : r.route === 'direct' ? 'direkt' : '–'}</td>
              <td>{Math.round(r.bytesIn / 1024)} kB</td>
              <td>{r.framesIn}</td>
              <td>{r.sending ? `${Math.round(r.bytesOut / 1024)} kB` : 'keine Kamera'}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">Noch keine Verbindungen.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
