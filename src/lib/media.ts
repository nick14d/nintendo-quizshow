/**
 * Kameraübertragung per WebRTC (Mesh): Jeder Host/Teilnehmer schickt sein Kamerabild direkt an alle
 * anderen Clients der Session. Signalisierung läuft über Socket.IO. Kein Audio (Kommunikation über Discord).
 * Verhandlung nach dem "Perfect Negotiation"-Muster, damit gleichzeitige Angebote nicht kollidieren.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { ClientRole, RtcSignal } from '../../shared/types';

export interface PeerInfo {
  peerId: string;
  kind: ClientRole;
  playerId?: string;
}

interface PeerConn {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  sender: RTCRtpSender | null;
  /** ICE-Kandidaten, die vor der Remote-Beschreibung eintreffen, werden hier gepuffert. */
  pendingCandidates: RTCIceCandidateInit[];
}

const MAX_BITRATE = 700_000;

let iceServersPromise: Promise<RTCIceServer[]> | null = null;
let iceTransportPolicy: RTCIceTransportPolicy = 'all';
function loadIceServers(): Promise<RTCIceServer[]> {
  iceServersPromise ??= fetch('/api/ice-servers')
    .then((r) => r.json())
    .then((d: { iceServers: RTCIceServer[]; iceTransportPolicy?: RTCIceTransportPolicy }) => {
      if (d.iceTransportPolicy) iceTransportPolicy = d.iceTransportPolicy;
      return d.iceServers;
    })
    .catch(() => [{ urls: 'stun:stun.l.google.com:19302' }]);
  return iceServersPromise;
}

export interface PeerDiag {
  peerId: string;
  state: RTCPeerConnectionState;
  ice: RTCIceConnectionState;
  route: 'direct' | 'relay' | null;
  bytesIn: number;
  framesIn: number;
  bytesOut: number;
  sending: boolean;
}

export interface NetworkProbe {
  host: boolean;
  srflx: boolean;
  relay: boolean;
  turnConfigured: boolean;
  /** Hostnamen der konfigurierten TURN-Server (ohne Zugangsdaten). */
  turnHosts: string[];
  /** Fehler beim Erreichen von STUN/TURN (z. B. 401 = falsche Zugangsdaten, 701 = nicht erreichbar). */
  candidateErrors: string[];
  error?: string;
}

/** Prüft, welche Verbindungswege dieser Browser nutzen kann (lokal, über STUN, über TURN-Vermittler). */
export async function probeNetwork(timeoutMs = 7000): Promise<NetworkProbe> {
  const iceServers = await loadIceServers();
  const turnUrls = iceServers.flatMap((s) => [s.urls].flat().map(String)).filter((u) => /^turns?:/.test(u));
  const turnHosts = [...new Set(turnUrls.map((u) => u.replace(/^turns?:/, '').split('?')[0]))];
  const res: NetworkProbe = { host: false, srflx: false, relay: false, turnConfigured: turnUrls.length > 0, turnHosts, candidateErrors: [] };
  try {
    const pc = new RTCPeerConnection({ iceServers });
    pc.createDataChannel('probe');
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, timeoutMs);
      pc.onicecandidate = (e) => {
        if (!e.candidate) {
          clearTimeout(t);
          resolve();
          return;
        }
        const type = e.candidate.type ?? (/ typ (\w+)/.exec(e.candidate.candidate)?.[1] as RTCIceCandidateType | undefined);
        if (type === 'host') res.host = true;
        if (type === 'srflx' || type === 'prflx') res.srflx = true;
        if (type === 'relay') res.relay = true;
      };
      pc.onicecandidateerror = (ev) => {
        const e = ev as RTCPeerConnectionIceErrorEvent;
        if (!e.url || !/^turns?:/.test(e.url)) return;
        const msg = `${e.url.replace(/^turns?:/, '')}: ${e.errorCode}${e.errorText ? ` ${e.errorText}` : ''}`;
        if (!res.candidateErrors.includes(msg)) res.candidateErrors.push(msg);
      };
      void pc.createOffer().then((o) => pc.setLocalDescription(o));
    });
    pc.close();
  } catch (e) {
    res.error = String(e);
  }
  return res;
}

export class MediaMesh {
  private conns = new Map<string, PeerConn>();
  private local: MediaStream | null = null;
  readonly remote = new Map<string, MediaStream>();
  private peers: PeerInfo[] = [];
  private iceServers: RTCIceServer[] = [];
  private destroyed = false;

  constructor(
    private socket: Socket,
    private myPeerId: string,
    private myRole: ClientRole,
    private onChange: () => void,
  ) {
    socket.on('rtc:signal', this.onSignal);
    socket.on('rtc:peers', this.onPeers);
    void loadIceServers().then((s) => {
      this.iceServers = s;
      // Erst jetzt als empfangsbereit melden – vorher eintreffende Angebote würden verloren gehen.
      if (!this.destroyed) socket.emit('rtc:ready');
    });
  }

  destroy() {
    this.destroyed = true;
    this.socket.off('rtc:signal', this.onSignal);
    this.socket.off('rtc:peers', this.onPeers);
    for (const id of [...this.conns.keys()]) this.closePeer(id);
  }

  setLocalStream(stream: MediaStream | null) {
    this.local = stream;
    const track = stream?.getVideoTracks()[0] ?? null;
    for (const c of this.conns.values()) {
      if (c.sender) void c.sender.replaceTrack(track).catch(() => {});
      else if (track && stream) {
        c.sender = c.pc.addTrack(track, stream);
        this.tuneSender(c.sender);
      }
    }
  }

  private onPeers = (list: PeerInfo[]) => {
    this.peers = list;
    this.syncPeers();
  };

  private shouldConnect(p: PeerInfo) {
    if (p.peerId === this.myPeerId) return false;
    // Zwei reine Zuschauer (Streamview) müssen sich nichts schicken.
    return !(this.myRole === 'stream' && p.kind === 'stream');
  }

  private syncPeers() {
    if (this.destroyed || !this.iceServers.length) return;
    const wanted = new Set(this.peers.filter((p) => this.shouldConnect(p)).map((p) => p.peerId));
    for (const id of [...this.conns.keys()]) if (!wanted.has(id)) this.closePeer(id);
    for (const id of wanted) if (!this.conns.has(id)) this.createPeer(id);
  }

  private createPeer(peerId: string): PeerConn {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers, iceTransportPolicy });
    const conn: PeerConn = { pc, polite: this.myPeerId < peerId, makingOffer: false, ignoreOffer: false, sender: null, pendingCandidates: [] };
    this.conns.set(peerId, conn);

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      this.remote.set(peerId, stream);
      ev.track.onunmute = () => this.onChange();
      this.onChange();
    };
    pc.onicecandidate = (ev) => this.signal({ to: peerId, candidate: ev.candidate ? ev.candidate.toJSON() : null });
    pc.onnegotiationneeded = async () => {
      try {
        conn.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) this.signal({ to: peerId, description: pc.localDescription.toJSON() });
      } catch (e) {
        console.warn('[rtc] Angebot fehlgeschlagen', e);
      } finally {
        conn.makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        console.warn('[rtc] Verbindung fehlgeschlagen, starte ICE neu', peerId);
        pc.restartIce();
      }
      this.onChange();
    };

    const track = this.local?.getVideoTracks()[0];
    if (track && this.local) {
      conn.sender = pc.addTrack(track, this.local);
      this.tuneSender(conn.sender);
    }
    return conn;
  }

  private tuneSender(sender: RTCRtpSender) {
    // Bitrate begrenzen, damit das Mesh auch mit mehreren Teilnehmern im Upload Luft hat.
    setTimeout(() => {
      try {
        const params = sender.getParameters();
        if (!params.encodings || !params.encodings.length) params.encodings = [{}];
        params.encodings[0].maxBitrate = MAX_BITRATE;
        params.encodings[0].maxFramerate = 24;
        void sender.setParameters(params).catch(() => {});
      } catch {
        /* nicht kritisch */
      }
    }, 1500);
  }

  private closePeer(peerId: string) {
    const c = this.conns.get(peerId);
    if (c) {
      c.pc.ontrack = null;
      c.pc.onicecandidate = null;
      c.pc.onnegotiationneeded = null;
      c.pc.onconnectionstatechange = null;
      c.pc.close();
    }
    this.conns.delete(peerId);
    if (this.remote.delete(peerId)) this.onChange();
  }

  private signal(msg: Omit<RtcSignal, 'from'>) {
    this.socket.emit('rtc:signal', { ...msg, from: this.myPeerId });
  }

  /**
   * Signale strikt der Reihe nach verarbeiten. Sonst können ICE-Kandidaten vor dem Angebot
   * verarbeitet werden und gehen verloren – dann bleibt das Bild schwarz.
   */
  private queue: Promise<void> = Promise.resolve();
  private onSignal = (msg: RtcSignal) => {
    this.queue = this.queue.then(() => this.handleSignal(msg)).catch((e) => console.warn('[rtc] Signal', e));
  };

  private async handleSignal(msg: RtcSignal) {
    if (this.destroyed || msg.to !== this.myPeerId) return;
    let conn = this.conns.get(msg.from);
    if (!conn) {
      if (!this.iceServers.length) this.iceServers = await loadIceServers();
      if (this.destroyed) return;
      conn = this.conns.get(msg.from) ?? this.createPeer(msg.from);
    }
    const { pc } = conn;
    try {
      if (msg.description) {
        const offerCollision = msg.description.type === 'offer' && (conn.makingOffer || pc.signalingState !== 'stable');
        conn.ignoreOffer = !conn.polite && offerCollision;
        if (conn.ignoreOffer) return;
        await pc.setRemoteDescription(msg.description);
        // gepufferte Kandidaten nachreichen
        for (const c of conn.pendingCandidates.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        if (msg.description.type === 'offer') {
          await pc.setLocalDescription();
          if (pc.localDescription) this.signal({ to: msg.from, description: pc.localDescription.toJSON() });
        }
      } else if (msg.candidate) {
        if (!pc.remoteDescription) {
          conn.pendingCandidates.push(msg.candidate);
          return;
        }
        try {
          await pc.addIceCandidate(msg.candidate);
        } catch (e) {
          if (!conn.ignoreOffer) console.warn('[rtc] Kandidat abgelehnt', e);
        }
      }
    } catch (e) {
      console.warn('[rtc] Signalisierung fehlgeschlagen', e);
    }
  }

  /** Detaildaten je Verbindung für den Verbindungstest. */
  async diagnostics(): Promise<PeerDiag[]> {
    const out: PeerDiag[] = [];
    for (const [peerId, c] of this.conns) {
      const d: PeerDiag = { peerId, state: c.pc.connectionState, ice: c.pc.iceConnectionState, route: null, bytesIn: 0, framesIn: 0, bytesOut: 0, sending: !!c.sender?.track };
      try {
        const stats = await c.pc.getStats();
        const byId = new Map<string, any>();
        stats.forEach((r: any) => byId.set(r.id, r));
        stats.forEach((r: any) => {
          if (r.type === 'candidate-pair' && (r.selected || (r.state === 'succeeded' && r.nominated))) {
            const l = byId.get(r.localCandidateId);
            const rem = byId.get(r.remoteCandidateId);
            d.route = l?.candidateType === 'relay' || rem?.candidateType === 'relay' ? 'relay' : 'direct';
          }
          if (r.type === 'transport' && r.selectedCandidatePairId) {
            const pair = byId.get(r.selectedCandidatePairId);
            const l = pair && byId.get(pair.localCandidateId);
            const rem = pair && byId.get(pair.remoteCandidateId);
            if (l || rem) d.route = l?.candidateType === 'relay' || rem?.candidateType === 'relay' ? 'relay' : 'direct';
          }
          if (r.type === 'inbound-rtp' && r.kind === 'video') {
            d.bytesIn += r.bytesReceived ?? 0;
            d.framesIn += r.framesDecoded ?? 0;
          }
          if (r.type === 'outbound-rtp' && r.kind === 'video') d.bytesOut += r.bytesSent ?? 0;
        });
      } catch {
        /* ignorieren */
      }
      out.push(d);
    }
    return out;
  }

  connectionStates(): Record<string, RTCPeerConnectionState> {
    const out: Record<string, RTCPeerConnectionState> = {};
    for (const [id, c] of this.conns) out[id] = c.pc.connectionState;
    return out;
  }
}

export type CameraError = 'denied' | 'notfound' | 'busy' | 'insecure' | 'unknown';

export function describeCameraError(e: CameraError): string {
  switch (e) {
    case 'denied':
      return 'Kamerazugriff wurde verweigert. Du kannst ihn in den Browser-Einstellungen (Schloss-Symbol neben der Adresse) erlauben.';
    case 'notfound':
      return 'Es wurde keine Kamera gefunden.';
    case 'busy':
      return 'Die Kamera wird gerade von einem anderen Programm benutzt.';
    case 'insecure':
      return 'Kamerazugriff funktioniert nur über HTTPS oder localhost.';
    default:
      return 'Die Kamera konnte nicht gestartet werden.';
  }
}

export async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw 'insecure' as CameraError;
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' },
    });
  } catch (e) {
    const name = (e as DOMException)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw 'denied' as CameraError;
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw 'notfound' as CameraError;
    if (name === 'NotReadableError' || name === 'AbortError') throw 'busy' as CameraError;
    throw 'unknown' as CameraError;
  }
}

/**
 * React-Hook: verwaltet das Mesh für eine Verbindung. Gibt Remote-Streams nach Spieler-ID bzw. 'host' zurück.
 */
export function useMediaMesh(socket: Socket | null, peerId: string | null, role: ClientRole) {
  const meshRef = useRef<MediaMesh | null>(null);
  const [version, setVersion] = useState(0);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<CameraError | null>(null);
  const localRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!socket || !peerId) return;
    const mesh = new MediaMesh(socket, peerId, role, () => setVersion((v) => v + 1));
    meshRef.current = mesh;
    if (localRef.current) mesh.setLocalStream(localRef.current);
    const onPeers = (list: PeerInfo[]) => setPeers(list);
    socket.on('rtc:peers', onPeers);
    return () => {
      socket.off('rtc:peers', onPeers);
      mesh.destroy();
      meshRef.current = null;
    };
  }, [socket, peerId, role]);

  // Kamera-Status nach (Re-)Connect erneut melden
  useEffect(() => {
    if (!socket || !peerId || role === 'stream') return;
    socket.emit('camera', !!localRef.current);
  }, [socket, peerId, role]);

  // Nach einem Neuladen die Kamera automatisch wieder einschalten, wenn sie vorher an war
  // und der Browser die Erlaubnis bereits erteilt hat (keine neue Abfrage ohne Nutzeraktion).
  const camFlag = `lh:cam:${role}`;
  useEffect(() => {
    if (!socket || !peerId || role === 'stream' || localRef.current) return;
    if (sessionStorage.getItem(camFlag) !== '1') return;
    void navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((p) => {
        if (p.state === 'granted' && !localRef.current) void startCameraRef.current?.();
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, peerId, role]);

  const startCamera = useCallback(async (existing?: MediaStream | null) => {
    setCameraError(null);
    try {
      const stream = existing ?? (await openCamera());
      localRef.current = stream;
      setLocalStream(stream);
      meshRef.current?.setLocalStream(stream);
      socket?.emit('camera', true);
      sessionStorage.setItem(camFlag, '1');
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        localRef.current = null;
        setLocalStream(null);
        meshRef.current?.setLocalStream(null);
        socket?.emit('camera', false);
      });
      return true;
    } catch (e) {
      setCameraError(typeof e === 'string' ? (e as CameraError) : 'unknown');
      return false;
    }
  }, [socket, camFlag]);
  const startCameraRef = useRef<typeof startCamera | null>(null);
  startCameraRef.current = startCamera;

  const stopCamera = useCallback(() => {
    sessionStorage.removeItem(camFlag);
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    setLocalStream(null);
    meshRef.current?.setLocalStream(null);
    socket?.emit('camera', false);
  }, [socket, camFlag]);

  useEffect(() => () => localRef.current?.getTracks().forEach((t) => t.stop()), []);

  /** Stream je Spieler-ID; der Host-Stream unter dem Schlüssel 'host'. */
  const streams = new Map<string, MediaStream>();
  const mesh = meshRef.current;
  if (mesh) {
    for (const p of peers) {
      const st = mesh.remote.get(p.peerId);
      if (!st) continue;
      if (p.kind === 'player' && p.playerId) streams.set(p.playerId, st);
      if (p.kind === 'host' && !streams.has('host')) streams.set('host', st);
    }
  }
  void version;
  const diagnostics = useCallback(async () => (meshRef.current ? meshRef.current.diagnostics() : []), []);
  return { streams, localStream, startCamera, stopCamera, cameraError, peers, connectionStates: mesh?.connectionStates() ?? {}, diagnostics };
}

/** Kamera-Stream, der auf der Beitrittsseite freigegeben wurde und in der Spielansicht übernommen wird. */
let pendingStream: MediaStream | null = null;
export const pendingCamera = {
  set(s: MediaStream | null) {
    pendingStream = s;
  },
  take(): MediaStream | null {
    const s = pendingStream;
    pendingStream = null;
    return s && s.getVideoTracks().some((t) => t.readyState === 'live') ? s : null;
  },
};
