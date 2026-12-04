import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { Video } from '../components/Video';
import { api } from '../lib/connection';
import { storage } from '../lib/storage';
import { describeCameraError, openCamera, pendingCamera, type CameraError } from '../lib/media';
import type { JoinResponse } from '../../shared/types';
import { NotFoundPage } from './NotFoundPage';

interface SessionInfo { code: string; hostName: string; joinOpen: boolean; playerCount: number; phase: string }

export function JoinPage() {
  const { code: rawCode = '' } = useParams();
  const code = rawCode.toUpperCase();
  const nav = useNavigate();
  const [info, setInfo] = useState<SessionInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [camError, setCamError] = useState<CameraError | null>(null);
  const [camBusy, setCamBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = storage.getPlayer(code);
  const keepStream = useRef(false);

  useEffect(() => {
    api<SessionInfo>(`/api/sessions/${code}`).then(setInfo).catch((e) => setLoadError((e as Error).message));
  }, [code]);

  useEffect(
    () => () => {
      if (!keepStream.current) stream?.getTracks().forEach((t) => t.stop());
    },
    [stream],
  );

  const enableCamera = async () => {
    setCamBusy(true);
    setCamError(null);
    try {
      setStream(await openCamera());
    } catch (e) {
      setCamError(e as CameraError);
    } finally {
      setCamBusy(false);
    }
  };

  const disableCamera = () => {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  };

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<JoinResponse>(`/api/sessions/${code}/join`, { method: 'POST', body: JSON.stringify({ name }) });
      storage.setPlayer(code, { playerId: res.playerId, playerToken: res.playerToken, name: name.trim() });
      keepStream.current = true;
      pendingCamera.set(stream);
      nav(`/play/${code}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  if (loadError) return <NotFoundPage title="Einladung ungültig" text={loadError} />;
  if (!info) return <div className="page page-narrow"><Logo size="sm" /><p className="muted">Einladung wird geprüft …</p></div>;

  return (
    <div className="page join-page">
      <Logo size="md" />
      <div className="join-layout">
        <form className="panel join-form" onSubmit={join}>
          <span className="eyebrow">Einladung von {info.hostName}</span>
          <h1>Mach mit bei der Show</h1>
          {existing && (
            <div className="rejoin">
              <span>Du warst schon als <b>{existing.name}</b> dabei.</span>
              <button type="button" className="btn btn-success" onClick={() => nav(`/play/${code}`)} data-testid="rejoin">Weiter als {existing.name}</button>
            </div>
          )}
          {!info.joinOpen ? (
            <p className="error-text">Der Host hat den Beitritt gerade geschlossen.</p>
          ) : (
            <>
              <label className="field">
                <span>Dein Name</span>
                <span className="muted small">Rausgeflogen? Gib einfach denselben Namen wie vorher ein, dann bekommst du deinen Platz mit Herzen und Punkten zurück.</span>
                <input className="input" autoFocus value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="So erscheinst du unter deiner Kamera" data-testid="join-name" />
              </label>
              <div className="field">
                <span>Kamera</span>
                <p className="muted small">Die Kamera ist freiwillig. Ton wird nicht übertragen, ihr sprecht im Discord-Call.</p>
                {stream ? (
                  <button type="button" className="btn" onClick={disableCamera}>Kamera wieder aus</button>
                ) : (
                  <button type="button" className="btn" onClick={enableCamera} disabled={camBusy} data-testid="join-camera">
                    {camBusy ? 'Warte auf Freigabe …' : 'Kamera freigeben'}
                  </button>
                )}
                {camError && <p className="error-text small">{describeCameraError(camError)}</p>}
              </div>
              <button className="btn btn-primary btn-lg" type="submit" disabled={busy || !name.trim()} data-testid="join-submit">
                {busy ? 'Trete bei …' : 'Beitreten'}
              </button>
              {error && <p className="error-text">{error}</p>}
            </>
          )}
        </form>
        <div className="join-preview">
          <div className="join-preview-frame">
            {stream ? <Video stream={stream} mirrored /> : <span className="muted">Kamera-Vorschau</span>}
          </div>
          <p className="muted small">{info.playerCount} {info.playerCount === 1 ? 'Person ist' : 'Personen sind'} schon in der Lobby.</p>
        </div>
      </div>
    </div>
  );
}
