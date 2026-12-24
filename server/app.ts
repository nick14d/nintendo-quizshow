import express from 'express';
import { createServer, type Server as HttpServer } from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { Server, type Socket } from 'socket.io';
import { Game, sanitizeName } from './game';
import { getIceServers } from './ice';
import { categorySummaries } from '../shared/categories/index';
import { createCustomCategories, UserError } from './customCategories';
import { createStore } from './storage';
import { JeopardyBoards } from './jeopardyBoards';
import { JeopardyGame } from './jeopardy';
import { boardProblems, type JBoard, type JeopardyCommand } from '../shared/jeopardy';
import { boardItems, itemProblem } from '../shared/items';
import { RateLimiter, isValidCodeFormat, newSessionCode, newToken, safeEqual } from './security';
import type { ClientRole, CommandResult, CreateSessionResponse, HostCommand, JoinResponse, RtcSignal } from '../shared/types';

interface Session {
  game: Game;
  hostToken: string;
  streamKey: string;
  bannedTokens: Set<string>;
  lastActivity: number;
  countdownTimer: NodeJS.Timeout | null;
  /** Zuletzt an Host/Streamview gesendete Vorlade-Liste. */
  preloadKey?: string;
}

interface SocketData {
  role: ClientRole;
  code: string;
  playerId?: string;
  peerId: string;
  /** Erst wenn der Client seine WebRTC-Listener registriert hat, wird er anderen als Peer gemeldet. */
  rtcReady?: boolean;
}

type Sock = Socket<any, any, any, SocketData>;

const SESSION_TTL_MS = 12 * 3600_000;

export interface AppOptions {
  port: number;
  staticDir?: string;
  /** Strengere Limits abschalten (nur für Tests). */
  relaxedLimits?: boolean;
}

export function createApp(opts: AppOptions): { http: HttpServer; io: Server; sessions: Map<string, Session>; close: () => Promise<void> } {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const smallJson = express.json({ limit: '10kb' });
  // Die Admin-Seite schickt Bilder mit, Jeopardy-Boards sind etwas größer, Medien kommen als Rohdaten; alles andere bleibt klein
  const adminJson = express.json({ limit: '40mb' });
  const boardJson = express.json({ limit: '6mb' });
  const mediaRaw = express.raw({ type: () => true, limit: '52mb' });
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/admin/')) return adminJson(req, res, next);
    if (req.path === '/api/jeopardy/media') return mediaRaw(req, res, next);
    if (req.path.startsWith('/api/jeopardy/')) return boardJson(req, res, next);
    return smallJson(req, res, next);
  });
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
    next();
  });

  const sessions = new Map<string, Session>();
  const relaxed = !!opts.relaxedLimits;
  const createLimiter = new RateLimiter(relaxed ? 1000 : 10, 60_000);
  const joinLimiter = new RateLimiter(relaxed ? 1000 : 30, 60_000);
  const authFailLimiter = new RateLimiter(relaxed ? 1000 : 30, 60_000);

  const http = createServer(app);
  const io = new Server(http, {
    serveClient: false,
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 10_000,
    pingTimeout: 8_000,
    connectionStateRecovery: undefined,
  });

  const room = (code: string) => `s:${code}`;
  const hostRoom = (code: string) => `h:${code}`;
  /** Host + Streamview: dürfen Lösungsbilder vorab bekommen. */
  const trustedRoom = (code: string) => `t:${code}`;
  /** Eigener Raum je Spieler (alle Tabs derselben Person): für Dinge, die nur sie sehen darf (eigenes Item). */
  const playerRoom = (code: string, playerId: string) => `p:${code}:${playerId}`;

  // ---------- Broadcasting ----------

  function broadcast(s: Session) {
    s.lastActivity = Date.now();
    const code = s.game.code;
    io.to(room(code)).emit('state', s.game.publicState());
    io.to(hostRoom(code)).emit('hostState', s.game.hostState(s.streamKey));
    const j = s.game.jeopardy;
    for (const p of s.game.players) io.to(playerRoom(code, p.id)).emit('jPrivate', j ? j.privateState(p.id) : null);
    // Minen und Auge der Wahrheit: nur Host und Streamview
    io.to(trustedRoom(code)).emit('jStream', j ? j.streamState() : null);
    const preload = s.game.preloadImages();
    const key = preload.join('|');
    if (key !== s.preloadKey) {
      s.preloadKey = key;
      io.to(trustedRoom(code)).emit('preload', preload);
    }
    scheduleCountdown(s);
  }

  function scheduleCountdown(s: Session) {
    if (s.countdownTimer) clearTimeout(s.countdownTimer);
    s.countdownTimer = null;
    // Letztes Herz: Countdown läuft ab. Jeopardy: nächste Stufe eines Countdown-Felds
    const endsAt = s.game.countdownEndsAt() ?? s.game.jeopardy?.clueNextAt() ?? null;
    if (endsAt) {
      s.countdownTimer = setTimeout(() => {
        s.countdownTimer = null;
        if (s.game.tickCountdown() || s.game.jeopardy?.tickClue(endsAt)) broadcast(s);
        else scheduleCountdown(s);
      }, Math.max(0, endsAt - Date.now()) + 5);
    }
  }

  function peerList(code: string) {
    const list: { peerId: string; kind: ClientRole; playerId?: string }[] = [];
    for (const [, sock] of io.of('/').sockets) {
      const d = (sock as Sock).data;
      if (d?.code === code && d.rtcReady) list.push({ peerId: d.peerId, kind: d.role, playerId: d.playerId });
    }
    return list;
  }

  function broadcastPeers(code: string) {
    io.to(room(code)).emit('rtc:peers', peerList(code));
  }

  function refreshConnections(s: Session) {
    const code = s.game.code;
    const connectedPlayers = new Set<string>();
    let hostOnline = false;
    for (const [, sock] of io.of('/').sockets) {
      const d = (sock as Sock).data;
      if (d?.code !== code) continue;
      if (d.role === 'player' && d.playerId) connectedPlayers.add(d.playerId);
      if (d.role === 'host') hostOnline = true;
    }
    for (const p of s.game.players) {
      p.connected = connectedPlayers.has(p.id);
      if (!p.connected) p.hasCamera = false;
    }
    s.game.hostConnected = hostOnline;
    if (!hostOnline) s.game.hostHasCamera = false;
  }

  // ---------- HTTP-API ----------

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, sessions: sessions.size, time: Date.now() });
  });

  // Nur Titel und Anzahl – die Lösungen bekommt ausschließlich der Host über seine Verbindung.
  app.get('/api/categories', (_req, res) => {
    res.json(categorySummaries());
  });

  app.get('/api/ice-servers', async (_req, res) => {
    // ICE_RELAY_ONLY=1 erzwingt den Weg über TURN (zum Testen des Vermittler-Pfads)
    res.json({ iceServers: await getIceServers(), iceTransportPolicy: process.env.ICE_RELAY_ONLY === '1' ? 'relay' : 'all' });
  });

  app.post('/api/sessions', (req, res) => {
    if (!createLimiter.allow(req.ip ?? 'x')) return res.status(429).json({ error: 'Zu viele Shows erstellt. Bitte kurz warten.' });
    let code = newSessionCode();
    while (sessions.has(code)) code = newSessionCode();
    const game = new Game(code);
    const hostName = sanitizeName(req.body?.hostName);
    if (hostName) game.hostName = hostName;
    if (req.body?.mode === 'jeopardy') game.lobbyMode = 'jeopardy';
    const s: Session = { game, hostToken: newToken(), streamKey: newToken(12), bannedTokens: new Set(), lastActivity: Date.now(), countdownTimer: null };
    sessions.set(code, s);
    const body: CreateSessionResponse = { code, hostToken: s.hostToken, streamKey: s.streamKey };
    res.status(201).json(body);
  });

  app.get('/api/sessions/:code', (req, res) => {
    const code = String(req.params.code).toUpperCase();
    if (!joinLimiter.allow(req.ip ?? 'x')) return res.status(429).json({ error: 'Zu viele Anfragen.' });
    const s = isValidCodeFormat(code) ? sessions.get(code) : undefined;
    if (!s) return res.status(404).json({ error: 'Diese Einladung ist ungültig oder abgelaufen.' });
    res.json({ code, hostName: s.game.hostName, joinOpen: s.game.settings.joinOpen, playerCount: s.game.players.length, phase: s.game.phase });
  });

  app.post('/api/sessions/:code/join', (req, res) => {
    if (!joinLimiter.allow(req.ip ?? 'x')) return res.status(429).json({ error: 'Zu viele Versuche. Bitte kurz warten.' });
    const code = String(req.params.code).toUpperCase();
    const s = isValidCodeFormat(code) ? sessions.get(code) : undefined;
    if (!s) return res.status(404).json({ error: 'Diese Einladung ist ungültig oder abgelaufen.' });
    const token = newToken();
    // Wiedereinstieg: gleicher Name einer gerade getrennten Person → übernimmt deren Platz inkl. Herzen und Punkte.
    const reclaimed = s.game.reclaimPlayer(req.body?.name, token);
    if (reclaimed) {
      broadcast(s);
      const body: JoinResponse = { playerId: reclaimed.id, playerToken: token, rejoined: true };
      return res.status(200).json(body);
    }
    const result = s.game.addPlayer(newToken(9), token, req.body?.name);
    if (typeof result === 'string') return res.status(400).json({ error: result });
    broadcast(s);
    const body: JoinResponse = { playerId: result.id, playerToken: token };
    res.status(201).json(body);
  });

  // ---------- Eigene Kategorien (private Admin-Seite) ----------

  const store = createStore();
  const custom = createCustomCategories(() => {
    for (const s of sessions.values()) broadcast(s);
  }, store);
  const boards = new JeopardyBoards(store);
  const adminKey = () => process.env.ADMIN_KEY?.trim() ?? '';

  // Admin-Seite und Jeopardy-Editor: nur mit ADMIN_KEY (ein eigener Host-Token reicht nicht – jeder kann eine Show erstellen)
  app.use(['/api/admin', '/api/jeopardy'], (req, res, next) => {
    if (!adminKey()) return res.status(503).json({ error: 'Die Admin-Seite ist noch nicht eingerichtet: ADMIN_KEY fehlt in den Umgebungsvariablen.' });
    if (!authFailLimiter.allow('admin:' + (req.ip ?? 'x'), false)) return res.status(429).json({ error: 'Zu viele falsche Versuche. Bitte kurz warten.' });
    if (!safeEqual(req.get('x-admin-key'), adminKey())) {
      authFailLimiter.allow('admin:' + (req.ip ?? 'x'));
      return res.status(401).json({ error: 'Falscher Schlüssel.' });
    }
    next();
  });

  app.get('/api/admin/categories', async (_req, res) => {
    await custom.ready;
    res.json({ storage: custom.storageKind, loadError: custom.loadError, categories: custom.list() });
  });

  app.post('/api/admin/categories', async (req, res) => {
    try {
      res.json(await custom.save(req.body));
    } catch (e) {
      if (e instanceof UserError) return res.status(400).json({ error: e.message });
      console.error('[eigene Kategorien] Speichern fehlgeschlagen:', (e as Error).message);
      res.status(500).json({ error: 'Speichern fehlgeschlagen. Ist GITHUB_TOKEN gültig und darf in das Repo schreiben?' });
    }
  });

  app.delete('/api/admin/categories/:id', async (req, res) => {
    try {
      await custom.remove(String(req.params.id));
      res.json({ ok: true });
    } catch (e) {
      if (e instanceof UserError) return res.status(400).json({ error: e.message });
      console.error('[eigene Kategorien] Löschen fehlgeschlagen:', (e as Error).message);
      res.status(500).json({ error: 'Löschen fehlgeschlagen.' });
    }
  });

  app.get('/custom-assets/:cat/:file', (req, res) => {
    const img = custom.image(String(req.params.cat), String(req.params.file));
    if (!img) return res.status(404).end();
    res.setHeader('Content-Type', img.mime);
    // Dateinamen sind einmalig, ein neues Bild bekommt einen neuen Namen
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.end(img.buf);
  });

  // ---------- Jeopardy: Boards, Medien, Ergebnisse ----------

  const jfail = (res: express.Response, e: unknown, what: string) => {
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    console.error(`[jeopardy] ${what} fehlgeschlagen:`, (e as Error).message);
    res.status(500).json({ error: `${what} fehlgeschlagen. Ist der Speicher (GITHUB_TOKEN) erreichbar?` });
  };

  app.get('/api/jeopardy/boards', async (_req, res) => {
    await boards.ready;
    res.json({ storage: boards.storageKind, loadError: boards.loadError, boards: boards.list(), results: boards.recentResults() });
  });

  app.get('/api/jeopardy/boards/:id', async (req, res) => {
    await boards.ready;
    const b = boards.get(String(req.params.id));
    if (!b) return res.status(404).json({ error: 'Dieses Board gibt es nicht.' });
    res.json(b);
  });

  app.post('/api/jeopardy/boards', async (req, res) => {
    try {
      res.status(201).json(await boards.save(req.body));
    } catch (e) {
      jfail(res, e, 'Speichern');
    }
  });

  app.put('/api/jeopardy/boards/:id', async (req, res) => {
    try {
      res.json(await boards.save(req.body, String(req.params.id)));
    } catch (e) {
      jfail(res, e, 'Speichern');
    }
  });

  app.get('/api/jeopardy/items', async (_req, res) => {
    await boards.ready;
    res.json({ items: boards.itemList() });
  });

  app.put('/api/jeopardy/items/:id', async (req, res) => {
    try {
      res.json({ items: await boards.saveItem(String(req.params.id), req.body) });
    } catch (e) {
      jfail(res, e, 'Speichern');
    }
  });

  app.post('/api/jeopardy/boards/:id/duplicate', async (req, res) => {
    try {
      res.status(201).json(await boards.duplicate(String(req.params.id)));
    } catch (e) {
      jfail(res, e, 'Duplizieren');
    }
  });

  app.delete('/api/jeopardy/boards/:id', async (req, res) => {
    try {
      await boards.remove(String(req.params.id));
      res.json({ ok: true });
    } catch (e) {
      jfail(res, e, 'Löschen');
    }
  });

  app.post('/api/jeopardy/media', async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'Keine Datei empfangen.' });
    try {
      res.status(201).json(await boards.uploadMedia(req.body));
    } catch (e) {
      jfail(res, e, 'Hochladen');
    }
  });

  // Medien: zufällige Dateinamen, die erst mit der geöffneten Frage bekannt werden. Range-Anfragen für Video/Audio.
  app.get('/jeopardy-media/:file', (req, res) => {
    const m = boards.mediaFile(String(req.params.file));
    if (!m) return res.status(404).end();
    res.setHeader('Content-Type', m.mime);
    res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
    res.setHeader('Accept-Ranges', 'bytes');
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      const size = m.buf.length;
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(size - 1, end);
      if (start > end) {
        res.setHeader('Content-Range', `bytes */${size}`);
        return res.status(416).end();
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      return res.end(m.buf.subarray(start, end + 1));
    }
    res.setHeader('Content-Length', String(m.buf.length));
    res.end(m.buf);
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Nicht gefunden.' }));

  if (opts.staticDir && fs.existsSync(opts.staticDir)) {
    app.use('/assets', express.static(path.join(opts.staticDir, 'assets'), { maxAge: '7d', fallthrough: true }));
    app.use(express.static(opts.staticDir, { maxAge: '1h', index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/socket.io')) return next();
      // Fehlende Bilder nicht mit index.html beantworten
      if (/\.(png|jpe?g|webp|svg|js|css|woff2?)$/.test(req.path)) return res.status(404).end();
      res.sendFile(path.join(opts.staticDir!, 'index.html'));
    });
  }

  // ---------- Socket-Authentifizierung ----------

  io.use((socket, next) => {
    const ip = socket.handshake.address;
    const auth = socket.handshake.auth ?? {};
    const code = typeof auth.code === 'string' ? auth.code.toUpperCase() : '';
    const s = isValidCodeFormat(code) ? sessions.get(code) : undefined;
    const fail = (msg: string) => {
      authFailLimiter.allow(ip);
      next(new Error(msg));
    };
    if (!relaxed && authFailLimiter.isBlocked(ip)) return next(new Error('rate_limited'));
    if (!s) return fail('session_not_found');
    const d = socket.data as SocketData;
    d.code = code;
    d.peerId = socket.id;
    if (auth.role === 'host') {
      if (!safeEqual(auth.token, s.hostToken)) return fail('unauthorized');
      d.role = 'host';
      return next();
    }
    if (auth.role === 'stream') {
      if (!safeEqual(auth.streamKey, s.streamKey)) return fail('unauthorized');
      d.role = 'stream';
      return next();
    }
    if (auth.role === 'player') {
      if (typeof auth.token !== 'string' || s.bannedTokens.has(auth.token)) return fail('kicked');
      const p = s.game.findByToken(auth.token);
      if (!p) return fail('unknown_player');
      d.role = 'player';
      d.playerId = p.id;
      return next();
    }
    return fail('unauthorized');
  });

  io.on('connection', (socket: Sock) => {
    const d = socket.data;
    const s = sessions.get(d.code);
    if (!s) return socket.disconnect(true);
    socket.join(room(d.code));
    if (d.role === 'host') socket.join(hostRoom(d.code));
    if (d.role === 'player' && d.playerId) socket.join(playerRoom(d.code, d.playerId));
    if (d.role === 'host' || d.role === 'stream') {
      socket.join(trustedRoom(d.code));
      socket.emit('preload', s.game.preloadImages());
    }
    socket.emit('hello', { role: d.role, peerId: d.peerId, playerId: d.playerId ?? null });
    refreshConnections(s);
    broadcast(s);

    socket.on('rtc:ready', () => {
      d.rtcReady = true;
      broadcastPeers(d.code);
    });

    socket.on('time', (_: unknown, ack?: (t: number) => void) => {
      if (typeof ack === 'function') ack(Date.now());
    });

    // ----- Teilnehmer-Aktionen (nur eigener Status) -----
    socket.on('player:ready', (ready: unknown) => {
      if (d.role !== 'player' || !d.playerId) return;
      const p = s.game.getPlayer(d.playerId);
      if (!p) return;
      p.ready = !!ready;
      broadcast(s);
    });

    socket.on('player:color', (color: unknown, ack?: (r: CommandResult) => void) => {
      const reply = (r: CommandResult) => typeof ack === 'function' && ack(r);
      if (d.role !== 'player' || !d.playerId) return reply({ ok: false, error: 'Keine Berechtigung.' });
      const err = s.game.setColor(d.playerId, color);
      if (err) return reply({ ok: false, error: err });
      broadcast(s);
      reply({ ok: true });
    });

    socket.on('camera', (on: unknown) => {
      if (d.role === 'player' && d.playerId) {
        const p = s.game.getPlayer(d.playerId);
        if (p) p.hasCamera = !!on;
      } else if (d.role === 'host') {
        s.game.hostHasCamera = !!on;
      } else return;
      broadcast(s);
    });

    socket.on('camera:mirror', (on: unknown) => {
      if (d.role === 'player' && d.playerId) {
        const p = s.game.getPlayer(d.playerId);
        if (p) p.mirrored = !!on;
      } else if (d.role === 'host') {
        s.game.hostMirrored = !!on;
      } else return;
      broadcast(s);
    });

    // ----- Jeopardy-Buzzer: nur Teilnehmer, der Server entscheidet die Reihenfolge -----
    socket.on('jeopardy:buzz', (_: unknown, ack?: (r: { ok: boolean; first?: boolean; error?: string }) => void) => {
      const reply = (r: { ok: boolean; first?: boolean; error?: string }) => typeof ack === 'function' && ack(r);
      if (d.role !== 'player' || !d.playerId) return reply({ ok: false, error: 'Keine Berechtigung.' });
      const j = s.game.jeopardy;
      if (!j) return reply({ ok: false, error: 'Gerade läuft kein Jeopardy.' });
      const r = j.buzz(d.playerId);
      if (r.ok) broadcast(s);
      reply(r);
    });

    // ----- Jeopardy-Item: altes behalten oder tauschen (nur wer gefragt wird) -----
    socket.on('jeopardy:item', (swap: unknown, ack?: (r: CommandResult) => void) => {
      const reply = (r: CommandResult) => typeof ack === 'function' && ack(r);
      if (d.role !== 'player' || !d.playerId) return reply({ ok: false, error: 'Keine Berechtigung.' });
      const j = s.game.jeopardy;
      if (!j) return reply({ ok: false, error: 'Gerade läuft kein Jeopardy.' });
      const err = j.chooseItem(d.playerId, swap === true);
      if (err) return reply({ ok: false, error: err });
      broadcast(s);
      reply({ ok: true });
    });

    // ----- Jeopardy-Item einsetzen (nur das eigene) -----
    socket.on('jeopardy:use', (target: unknown, ack?: (r: CommandResult) => void) => {
      const reply = (r: CommandResult) => typeof ack === 'function' && ack(r);
      if (d.role !== 'player' || !d.playerId) return reply({ ok: false, error: 'Keine Berechtigung.' });
      const j = s.game.jeopardy;
      if (!j) return reply({ ok: false, error: 'Gerade läuft kein Jeopardy.' });
      const err = j.useItem(d.playerId, target);
      if (err) return reply({ ok: false, error: err });
      broadcast(s);
      reply({ ok: true });
    });

    // ----- Host-Befehle: serverseitig geprüft -----
    socket.on('host:cmd', (cmd: HostCommand, ack?: (r: CommandResult) => void) => {
      const reply = (r: CommandResult) => typeof ack === 'function' && ack(r);
      if (d.role !== 'host') return reply({ ok: false, error: 'Keine Berechtigung.' });
      if (!cmd || typeof cmd !== 'object' || typeof (cmd as { type?: unknown }).type !== 'string') return reply({ ok: false, error: 'Ungültiger Befehl.' });
      const err = cmd.type.startsWith('j') ? runJeopardyCommand(s, cmd as unknown as JeopardyCommand) : runHostCommand(s, cmd);
      if (err) return reply({ ok: false, error: err });
      broadcast(s);
      reply({ ok: true });
    });

    // ----- WebRTC-Signalisierung (nur innerhalb derselben Session) -----
    socket.on('rtc:signal', (msg: RtcSignal) => {
      if (!msg || typeof msg.to !== 'string') return;
      const target = io.of('/').sockets.get(msg.to) as Sock | undefined;
      if (!target || target.data.code !== d.code) return;
      target.emit('rtc:signal', { from: d.peerId, to: msg.to, description: msg.description, candidate: msg.candidate });
    });

    socket.on('disconnect', () => {
      const s2 = sessions.get(d.code);
      if (!s2) return;
      refreshConnections(s2);
      broadcast(s2);
      broadcastPeers(d.code);
    });
  });

  function runJeopardyCommand(s: Session, cmd: JeopardyCommand): string | null {
    const g = s.game;
    const players = () => g.players.map((p) => ({ id: p.id, name: p.name, teamId: g.teamOf(p.id)?.id ?? null }));
    if (cmd.type === 'jStart') {
      if (!adminKey()) return 'Jeopardy ist noch nicht eingerichtet: ADMIN_KEY fehlt in den Umgebungsvariablen.';
      if (!safeEqual(cmd.adminKey, adminKey())) return 'Falscher Admin-Schlüssel.';
      if (g.phase === 'round') return 'Bei Letztes Herz läuft gerade eine Runde. Beende sie zuerst.';
      if (g.jeopardy && g.jeopardy.phase !== 'final') return 'Es läuft schon ein Jeopardy-Spiel.';
      const b = typeof cmd.boardId === 'string' ? boards.get(cmd.boardId) : null;
      if (!b) return 'Dieses Board gibt es nicht.';
      const problems = boardProblems(b);
      if (problems.length) return `Das Board ist noch nicht vollständig. ${problems.length} ${problems.length === 1 ? 'Angabe fehlt' : 'Angaben fehlen'}.`;
      if (g.players.length < 1) return 'Es ist noch kein Spieler beigetreten.';
      const notReady = g.players.filter((p) => p.connected && !p.ready);
      if (notReady.length) return `Noch nicht alle bereit: ${notReady.map((p) => p.name).join(', ')}.`;
      const teamErr = g.teamProblem();
      if (teamErr) return teamErr;
      let planned: JBoard | null = null;
      if (cmd.doubleBoardId) {
        planned = typeof cmd.doubleBoardId === 'string' ? boards.get(cmd.doubleBoardId) : null;
        if (!planned) return 'Das Doppelte-Punkte-Board gibt es nicht.';
        if (planned.id === b.id) return 'Wähle für die doppelten Punkte ein anderes Board.';
        const pp = boardProblems(planned);
        if (pp.length) return `Das Doppelte-Punkte-Board ist noch nicht vollständig. ${pp.length} ${pp.length === 1 ? 'Angabe fehlt' : 'Angaben fehlen'}.`;
      }
      const itemErr = itemProblem([...boardItems(b), ...(planned ? boardItems(planned) : [])]);
      if (itemErr) return itemErr;
      g.lobbyMode = 'jeopardy';
      g.spotlight = null;
      g.applyTeamOrder();
      g.jeopardy = new JeopardyGame(b, players, (g.jeopardy?.gameSeq ?? 0) + 1, { resolveItem: (id) => boards.item(id), plannedBoard: planned });
      return null;
    }
    const j = g.jeopardy;
    if (!j) return 'Gerade läuft kein Jeopardy.';
    switch (cmd.type) {
      case 'jTimer':
        return j.setTimer(cmd.seconds);
      case 'jLens':
        return j.lensShow(cmd.categoryIndex, cmd.rowIndex);
      case 'jLensClose':
        return j.lensClose();
      case 'jItemChoice':
        return j.chooseItem(null, cmd.swap === true);
      case 'jOpen':
        return j.open(cmd.categoryIndex, cmd.rowIndex);
      case 'jBuzzer':
        return j.setBuzzer(!!cmd.open);
      case 'jClue':
        return j.clueControl(cmd.action);
      case 'jGrant':
        return j.grant(cmd.playerId);
      case 'jTurn':
        return j.setTurn(cmd.playerId);
      case 'jJudge':
        return j.judge(!!cmd.correct);
      case 'jReveal':
        return j.reveal();
      case 'jClose':
        return j.close();
      case 'jSkip':
        return j.skip();
      case 'jMedia':
        return j.media(cmd.action);
      case 'jPeek':
        return j.peek(cmd.board);
      case 'jAdjust':
        return j.adjust(cmd.playerId, cmd.delta);
      case 'jSetScore':
        return j.setScore(cmd.playerId, cmd.score);
      case 'jResetScores':
        return j.resetScores();
      case 'jUndo':
        return j.undo();
      case 'jPause':
        return j.setPaused(!!cmd.paused);
      case 'jEnd': {
        const err = j.end();
        if (err) return err;
        const rows = j.ranking();
        if (rows.length) void boards.saveResult({ boardId: j.boardId, boardTitle: j.board.title, endedAt: Date.now(), rows: rows.map((r) => ({ name: r.name, score: r.score, rank: r.rank })) });
        return null;
      }
      case 'jNextBoard': {
        if (!adminKey() || typeof cmd.adminKey !== 'string' || !safeEqual(cmd.adminKey, adminKey())) return 'Falscher Admin-Schlüssel.';
        const b = typeof cmd.boardId === 'string' ? boards.get(cmd.boardId) : null;
        if (!b) return 'Dieses Board gibt es nicht.';
        const problems = boardProblems(b);
        if (problems.length) return `Das Board ist noch nicht vollständig. ${problems.length} ${problems.length === 1 ? 'Angabe fehlt' : 'Angaben fehlen'}.`;
        const itemErr = itemProblem([...j.usedItemIds(), ...boardItems(b)]);
        if (itemErr) return itemErr;
        return j.nextBoard(b, !!cmd.double);
      }
      case 'jRestart': {
        // Neues Spiel mit dem ersten Board: aktueller Stand der Vorlage, falls noch vorhanden und vollständig
        const latest = boards.get(j.firstBoardId);
        const b = latest && boardProblems(latest).length === 0 ? latest : j.round === 1 ? j.board : null;
        if (!b) return 'Das erste Board gibt es nicht mehr.';
        const planned = j.plannedBoardId ? boards.get(j.plannedBoardId) : null;
        g.applyTeamOrder();
        g.jeopardy = new JeopardyGame(b, players, j.gameSeq + 1, { resolveItem: (id) => boards.item(id), plannedBoard: planned && boardProblems(planned).length === 0 ? planned : null });
        return null;
      }
      case 'jExit':
        g.jeopardy = null;
        return null;
      default:
        return 'Unbekannter Befehl.';
    }
  }

  function runHostCommand(s: Session, cmd: HostCommand): string | null {
    const g = s.game;
    switch (cmd.type) {
      case 'updateSettings':
        return g.updateSettings(cmd.settings ?? {});
      case 'setHostName': {
        const n = sanitizeName(cmd.name);
        if (!n) return 'Ungültiger Name.';
        g.hostName = n;
        return null;
      }
      case 'startGame':
        return g.startGame();
      case 'teamCreate': {
        const t = g.createTeam();
        return typeof t === 'string' ? t : null;
      }
      case 'teamUpdate':
        return g.updateTeam(cmd.teamId, { color: cmd.color });
      case 'teamDelete':
        return g.deleteTeam(cmd.teamId);
      case 'teamAssign':
        return g.assignTeam(cmd.playerId, cmd.teamId);
      case 'teamsRandom':
        return g.randomTeams(cmd.count);
      case 'teamsClear':
        return g.clearTeams();
      case 'setLobbyMode':
        if (cmd.mode !== 'herz' && cmd.mode !== 'jeopardy') return 'Ungültiger Modus.';
        g.lobbyMode = cmd.mode;
        return null;
      case 'startNextGame':
        return g.startNextGame();
      case 'endRound':
        return g.endRound('host');
      case 'pause':
        return g.setPaused(!!cmd.paused);
      case 'markCorrect':
        return typeof cmd.fieldId === 'string' ? g.markCorrect(cmd.fieldId) : 'Ungültiges Feld.';
      case 'markWrong':
        return g.markWrong(cmd.note);
      case 'revealField':
        return g.revealField(cmd.fieldId);
      case 'revealAll':
        return g.revealAll();
      case 'skipTurn':
        return g.skipTurn();
      case 'setTurn':
        return g.setTurn(String(cmd.playerId));
      case 'undo':
        return g.undo();
      case 'startSpeed':
        return g.startSpeed();
      case 'countdownStart':
        return g.countdownStart();
      case 'countdownStop':
        return g.countdownStop();
      case 'countdownReset':
        return g.countdownReset();
      case 'adjustHearts':
        return g.adjustHearts(String(cmd.playerId), cmd.delta);
      case 'adjustPoints':
        return g.adjustPoints(String(cmd.playerId), cmd.delta);
      case 'setPoints':
        return g.setPoints(String(cmd.playerId), cmd.points);
      case 'setEliminated':
        return g.setEliminated(String(cmd.playerId), !!cmd.eliminated);
      case 'movePlayer':
        return g.movePlayer(String(cmd.playerId), cmd.direction);
      case 'shuffleOrder':
        return g.shuffleOrder();
      case 'kickPlayer': {
        const p = g.getPlayer(String(cmd.playerId));
        if (!p) return 'Spieler nicht gefunden.';
        s.bannedTokens.add(p.token);
        const err = g.removePlayer(p.id);
        if (err) return err;
        for (const [, sock] of io.of('/').sockets) {
          const sd = (sock as Sock).data;
          if (sd?.code === g.code && sd.playerId === p.id) {
            sock.emit('kicked');
            sock.disconnect(true);
          }
        }
        return null;
      }
      case 'resetSession':
        g.resetSession();
        return null;
      case 'showFinal':
        return g.showFinal();
      case 'spotlight':
        return g.setSpotlight(cmd.target);
      default:
        return 'Unbekannter Befehl.';
    }
  }

  // ---------- Aufräumen ----------
  const cleanup = setInterval(() => {
    createLimiter.prune();
    joinLimiter.prune();
    authFailLimiter.prune();
    const now = Date.now();
    for (const [code, s] of sessions) {
      const anyone = io.sockets.adapter.rooms.get(room(code))?.size ?? 0;
      if (anyone === 0 && now - s.lastActivity > SESSION_TTL_MS) {
        if (s.countdownTimer) clearTimeout(s.countdownTimer);
        sessions.delete(code);
      } else if (anyone > 0) s.lastActivity = now;
    }
  }, 60_000);

  return {
    http,
    io,
    sessions,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(cleanup);
        for (const s of sessions.values()) if (s.countdownTimer) clearTimeout(s.countdownTimer);
        io.close();
        http.close(() => resolve());
      }),
  };
}
