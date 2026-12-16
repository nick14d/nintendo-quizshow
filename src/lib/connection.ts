import { io, type Socket } from 'socket.io-client';
import { useEffect, useRef, useState } from 'react';
import { usePreloadImages } from './preload';
import type { JPrivateState, JStreamState } from '../../shared/jeopardy';
import type { ClientRole, CommandResult, HostCommand, HostState, PublicState } from '../../shared/types';

export type ConnStatus = 'connecting' | 'online' | 'offline' | 'denied' | 'kicked' | 'notfound';

export interface Auth {
  role: ClientRole;
  code: string;
  token?: string;
  streamKey?: string;
}

export interface GameConnection {
  socket: Socket | null;
  status: ConnStatus;
  state: PublicState | null;
  hostState: HostState | null;
  peerId: string | null;
  playerId: string | null;
  /** Differenz Serverzeit − lokale Zeit in ms. */
  clockOffset: number;
  /** Nur Host/Streamview: Bilder der laufenden Runde zum Vorladen. */
  preload: string[];
  /** Nur Teilnehmer: eigenes Jeopardy-Item (sieht sonst niemand). */
  jPrivate: JPrivateState | null;
  /** Nur Host/Streamview: Minen und Auge der Wahrheit. */
  jStream: JStreamState | null;
  send: (cmd: HostCommand) => Promise<CommandResult>;
}

/** Baut die Socket-Verbindung auf, synchronisiert die Uhr und hält den Spielstand aktuell. */
export function useGameConnection(auth: Auth | null): GameConnection {
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [state, setState] = useState<PublicState | null>(null);
  const [hostState, setHostState] = useState<HostState | null>(null);
  const [peerId, setPeerId] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [preload, setPreload] = useState<string[]>([]);
  const [jPrivate, setJPrivate] = useState<JPrivateState | null>(null);
  const [jStream, setJStream] = useState<JStreamState | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const authKey = auth ? `${auth.role}|${auth.code}|${auth.token ?? ''}|${auth.streamKey ?? ''}` : '';

  useEffect(() => {
    if (!auth) return;
    const s = io({ auth: { ...auth }, transports: ['websocket', 'polling'], reconnectionDelay: 500, reconnectionDelayMax: 4000 });
    socketRef.current = s;
    setSocket(s);
    setStatus('connecting');

    const syncClock = async () => {
      const samples: { offset: number; rtt: number }[] = [];
      for (let i = 0; i < 5; i++) {
        const t0 = Date.now();
        const server = await new Promise<number>((resolve) => s.timeout(3000).emit('time', null, (err: unknown, t: number) => resolve(err ? NaN : t)));
        const t1 = Date.now();
        if (!Number.isNaN(server)) samples.push({ offset: server - (t0 + t1) / 2, rtt: t1 - t0 });
      }
      if (samples.length) {
        samples.sort((a, b) => a.rtt - b.rtt);
        setClockOffset(samples[0].offset);
      }
    };

    s.on('connect', () => {
      setStatus('online');
      void syncClock();
    });
    s.on('hello', (h: { peerId: string; playerId: string | null }) => {
      setPeerId(h.peerId);
      setPlayerId(h.playerId);
    });
    s.on('state', (st: PublicState) => setState(st));
    s.on('hostState', (hs: HostState) => setHostState(hs));
    s.on('jPrivate', (p: JPrivateState | null) => setJPrivate(p ?? null));
    s.on('jStream', (p: JStreamState | null) => setJStream(p ?? null));
    s.on('preload', (urls: string[]) => setPreload(Array.isArray(urls) ? urls : []));
    s.on('kicked', () => {
      setStatus('kicked');
      s.disconnect();
    });
    s.on('disconnect', (reason) => {
      if (reason === 'io client disconnect') return;
      setStatus((cur) => (cur === 'kicked' ? cur : 'offline'));
    });
    s.on('connect_error', (err) => {
      if (err.message === 'kicked') setStatus('kicked');
      else if (err.message === 'unauthorized' || err.message === 'unknown_player') setStatus('denied');
      else if (err.message === 'session_not_found') setStatus('notfound');
      else setStatus('offline');
      if (['kicked', 'unauthorized', 'unknown_player', 'session_not_found'].includes(err.message)) s.disconnect();
    });

    // Leichtes HTTP-Keepalive, damit kostenlose Hoster die Instanz während des Spiels nicht schlafen legen.
    const keepAlive = setInterval(() => void fetch('/api/health').catch(() => {}), 4 * 60_000);
    const resync = setInterval(() => void syncClock(), 60_000);

    return () => {
      clearInterval(keepAlive);
      clearInterval(resync);
      s.removeAllListeners();
      s.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authKey]);

  const send = (cmd: HostCommand) =>
    new Promise<CommandResult>((resolve) => {
      const s = socketRef.current;
      if (!s || !s.connected) return resolve({ ok: false, error: 'Keine Verbindung zum Server.' });
      s.timeout(5000).emit('host:cmd', cmd, (err: unknown, r: CommandResult) => resolve(err ? { ok: false, error: 'Zeitüberschreitung.' } : r));
    });

  usePreloadImages(preload);

  return { socket, status, state, hostState, peerId, playerId, clockOffset, preload, jPrivate, jStream, send };
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Fehler ${res.status}`);
  return body as T;
}
