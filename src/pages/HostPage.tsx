import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { Video } from '../components/Video';
import { useToast } from '../components/Toasts';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { useGameConnection } from '../lib/connection';
import { describeCameraError, useMediaMesh } from '../lib/media';
import { storage } from '../lib/storage';
import type { HostCommand } from '../../shared/types';
import { PlayerManager } from '../host/PlayerManager';
import { SpotlightPanel } from '../host/SpotlightPanel';
import { TeamPanel } from '../host/TeamPanel';
import { SettingsPanel } from '../host/SettingsPanel';
import { RoundControl } from '../host/RoundControl';
import { History } from '../host/History';
import { ResultPanel } from '../host/ResultPanel';
import { NotFoundPage } from './NotFoundPage';
import { DiagPanel } from '../components/DiagPanel';
import { DropMenu } from '../components/DropMenu';
import { SoundControls } from '../components/SoundControls';
import { Radio } from '../components/Radio';
import { JeopardyArea, JeopardyLauncher } from '../jeopardy/JeopardyArea';

/** Privates Host-Control-Panel. Nur mit Host-Token (aus dem Browser, der die Session erstellt hat) nutzbar. */
export function HostPage() {
  const { code: rawCode = '' } = useParams();
  const code = rawCode.toUpperCase();
  const creds = storage.getHost(code);
  const conn = useGameConnection(creds ? { role: 'host', code, token: creds.hostToken } : null);
  const media = useMediaMesh(conn.socket, conn.peerId, 'host');
  const toast = useToast();
  const [confirmReset, setConfirmReset] = useState(false);
  const [copied, setCopied] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  // Unterseiten: /host/CODE/jeopardy[/boards | /editor/<id>]
  const sub = location.pathname.split('/').slice(3).filter(Boolean);
  const inJeopardy = sub[0] === 'jeopardy';

  const send = useCallback(
    async (cmd: HostCommand) => {
      const r = await conn.send(cmd);
      if (!r.ok) toast(r.error ?? 'Aktion fehlgeschlagen.');
      return r.ok;
    },
    [conn, toast],
  );
  const fire = (cmd: HostCommand) => void send(cmd);

  // Die Lobby folgt der Seite, auf der der Host ist: Letztes-Herz-Pult = Letztes-Herz-Lobby
  const pub = conn.hostState?.publicState;
  const wantHerz = !inJeopardy && !!pub && pub.phase === 'lobby' && !pub.jeopardy && pub.lobbyMode === 'jeopardy';
  useEffect(() => {
    if (wantHerz) void conn.send({ type: 'setLobbyMode', mode: 'herz' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantHerz]);

  if (!creds || conn.status === 'denied')
    return <NotFoundPage title="Kein Host-Zugriff" text="Das Host-Panel lässt sich nur in dem Browser öffnen, in dem die Show erstellt wurde." />;
  if (conn.status === 'notfound') return <NotFoundPage title="Show nicht gefunden" text="Diese Show existiert nicht mehr. Erstelle eine neue." />;
  const hs = conn.hostState;
  if (!hs) return <div className="page page-narrow"><p className="muted">Verbinde mit der Show …</p></div>;
  const st = hs.publicState;
  const inviteUrl = `${window.location.origin}${hs.inviteUrlPath}`;
  // Kameraverbindung je Teilnehmer (zur Fehlersuche, falls jemand keine Bilder sieht)
  const rtcByPlayer: Record<string, RTCPeerConnectionState> = {};
  for (const p of media.peers) if (p.playerId && media.connectionStates[p.peerId]) rtcByPlayer[p.playerId] = media.connectionStates[p.peerId];
  const streamUrl = `${window.location.origin}${hs.streamUrlPath}`;

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast('Kopieren nicht möglich. Markiere den Link und kopiere ihn von Hand.');
    }
  };

  const phaseLabel = inJeopardy ? 'Jeopardy' : { lobby: 'Lobby', round: `Spiel ${(st.round?.gameIndex ?? 0) + 1} von ${st.totalGames}`, roundResult: `Spiel ${st.gamesPlayed} beendet`, final: 'Gesamtwertung' }[st.phase];
  const nextCatId = hs.settings.categoryPlan[st.gamesPlayed];
  const nextCat = hs.categories.find((c) => c.id === nextCatId);

  return (
    <div className="host" data-testid="host-panel">
      <ConnectionBanner status={conn.status} />
      <header className="host-header">
        <Logo size="sm" />
        <div className="host-phase">
          <span className="host-phase-label">{phaseLabel}</span>
          {st.round && st.phase === 'round' && <span className="muted">{st.round.categoryTitle}</span>}
        </div>
        <div className="host-invite">
          <span className="muted small">Einladungslink</span>
          <div className="invite-box">
            <input className="input" readOnly value={inviteUrl} onFocus={(e) => e.target.select()} data-testid="invite-url" />
            <button className="btn" onClick={copyInvite} data-testid="copy-invite">{copied ? 'Kopiert ✓' : 'Kopieren'}</button>
          </div>
        </div>
        <div className="host-header-actions">
          <a className="btn" href={streamUrl} target="_blank" rel="noopener" data-testid="open-stream">Streamview öffnen</a>
          {media.localStream ? (
            <button className="btn" onClick={media.stopCamera}>Kamera aus</button>
          ) : (
            <button className="btn btn-success" onClick={() => void media.startCamera()} data-testid="host-camera">Meine Kamera an</button>
          )}
          <div className="host-selfcam">{media.localStream ? <Video stream={media.localStream} mirrored={st.hostMirrored} /> : <span>Keine Kamera</span>}</div>
          <DropMenu inline>
            {media.localStream && (
              <button className="btn btn-sm" onClick={() => conn.socket?.emit('camera:mirror', !st.hostMirrored)} data-testid="host-mirror">
                {st.hostMirrored ? 'Spiegeln aus' : 'Spiegeln'}
              </button>
            )}
            <button className="btn btn-sm btn-ghost" onClick={() => setDiagOpen((v) => !v)} data-testid="host-diag">Verbindungstest</button>
            <SoundControls />
            <span className="small muted sound-note">Sounds hörst du über die Streamview. Der Regler gilt für alle Tabs in diesem Browser.</span>
            <Radio />
          </DropMenu>
        </div>
      </header>
      {diagOpen && (
        <DiagPanel
          peers={media.peers}
          names={Object.fromEntries(st.players.map((p) => [p.id, p.name]))}
          diagnostics={media.diagnostics}
          onClose={() => setDiagOpen(false)}
        />
      )}
      {media.cameraError && <div className="host-alert error-text">{describeCameraError(media.cameraError)}</div>}

      {inJeopardy ? (
        <JeopardyArea hs={hs} sub={sub} conn={conn} streamUrl={streamUrl} go={(path) => navigate(`/host/${code}${path}`)} />
      ) : (
      <>
      <JeopardyLauncher hs={hs} onOpen={() => navigate(`/host/${code}/jeopardy`)} />
      <div className={`host-body phase-${st.phase}`}>
        <section className="host-col host-players panel">
          <div className="col-head">
            <h2>Spieler <span className="muted">{st.players.length}</span></h2>
            {st.phase !== 'round' && st.players.length > 1 && (
              <button className="btn btn-sm" onClick={() => fire({ type: 'shuffleOrder' })}>Reihenfolge mischen</button>
            )}
          </div>
          <SpotlightPanel hs={hs} send={fire} />
          <TeamPanel hs={hs} send={fire} />
          <PlayerManager hs={hs} send={fire} rtc={rtcByPlayer} />
        </section>

        <section className="host-col host-center">
          {st.phase === 'lobby' && (
            <div className="panel host-lobby">
              <div className="col-head">
                <h2>Einstellungen</h2>
              </div>
              <SettingsPanel hs={hs} send={fire} />
              <div className="host-start">
                <div>
                  <b>{st.players.length}</b> Spieler, davon <b>{st.players.filter((p) => p.ready).length}</b> bereit.
                  {st.players.length === 0 && <span className="muted"> Ohne Spieler kann das Spiel nicht starten.</span>}
                </div>
                <button className="btn btn-primary btn-lg" disabled={st.players.length === 0} onClick={() => fire({ type: 'startGame' })} data-testid="start-game">
                  Show starten
                </button>
              </div>
            </div>
          )}
          {st.phase === 'round' && <RoundControl hs={hs} send={send} clockOffset={conn.clockOffset} />}
          {(st.phase === 'roundResult' || st.phase === 'final') && (
            <ResultPanel hs={hs} send={fire} nextCategoryTitle={nextCat?.title} />
          )}
        </section>

        <section className="host-col host-side panel">
          {st.phase === 'round' && st.round && (
            <>
              <div className="col-head"><h2>Spiel</h2></div>
              <div className="side-actions">
                <button className="btn" onClick={() => fire({ type: 'pause', paused: !st.paused })} data-testid="pause">{st.paused ? 'Fortsetzen' : 'Pausieren'} <kbd>P</kbd></button>
                {st.round.over ? (
                  <button className="btn btn-primary" onClick={() => fire({ type: 'endRound' })} data-testid="end-round">Ergebnis zeigen</button>
                ) : (
                  <button className="btn btn-danger" onClick={() => fire({ type: 'endRound' })} data-testid="end-round">Spiel beenden</button>
                )}
              </div>
              <label className="check"><input type="checkbox" checked={hs.settings.showPoints} onChange={(e) => fire({ type: 'updateSettings', settings: { showPoints: e.target.checked } })} /> Punkte im Stream</label>
              <div className="col-head"><h2>Verlauf</h2></div>
              <History hs={hs} />
            </>
          )}
          {st.phase !== 'round' && (
            <>
              {st.phase !== 'lobby' && st.round && (
                <>
                  <div className="col-head"><h2>Verlauf</h2></div>
                  <History hs={hs} />
                </>
              )}
              <div className="col-head"><h2>Show</h2></div>
              <p className="muted small">Code <b className="code">{st.code}</b>. Die Streamview kannst du in OBS als Browserquelle mit 1920 × 1080 Pixeln einbinden. Sie zeigt keine Lösungen und keine Host-Steuerung.</p>
              {st.phase !== 'lobby' && (
                <div className="field">
                  <span>Kommende Spiele</span>
                  <SettingsPanel hs={hs} send={fire} />
                </div>
              )}
            </>
          )}
          <div className="side-spacer" />
          <div className="danger-zone">
            {confirmReset ? (
              <div className="confirm">
                <span className="small">Alle Herzen, Punkte und Ergebnisse zurücksetzen? Die Spieler bleiben verbunden.</span>
                <div className="confirm-actions">
                  <button className="btn btn-danger btn-sm" onClick={() => { fire({ type: 'resetSession' }); setConfirmReset(false); }} data-testid="reset-confirm">Ja, zurücksetzen</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setConfirmReset(false)}>Abbrechen</button>
                </div>
              </div>
            ) : (
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirmReset(true)} data-testid="reset-session">Show zurücksetzen</button>
            )}
          </div>
        </section>
      </div>
      </>
      )}
    </div>
  );
}
