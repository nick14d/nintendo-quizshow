/**
 * Spiel-Engine: reine Spiellogik ohne Netzwerk. Der Server hält pro Session eine Instanz.
 * Alle Methoden liefern bei ungültigen Aktionen einen Fehlertext statt zu werfen.
 */
import { PLAYER_COLORS } from '../shared/colors';
import { MAX_TEAMS, rankTeams, teamsActive, type Team } from '../shared/teams';
import type {
  Category,
  CountdownState,
  HerzTeamRow,
  FinalRow,
  HistoryEntry,
  HostField,
  HostState,
  LastEvent,
  Phase,
  PublicPlayer,
  PublicState,
  RoundResult,
  RoundResultRow,
  Settings,
} from '../shared/types';
import type { JeopardyGame } from './jeopardy';
import { categorySummaries, getCategory, imageUrl, isSelectableCategory } from '../shared/categories/index';

export const LIMITS = {
  maxPlayers: 12,
  minHearts: 1,
  maxHearts: 10,
  minGames: 1,
  maxGames: 10,
  minCountdown: 3,
  maxCountdown: 120,
  maxNameLength: 20,
  maxUndo: 100,
};

export interface Player {
  id: string;
  token: string;
  name: string;
  hearts: number;
  points: number;
  eliminated: boolean;
  /** Reihenfolge des Ausscheidens in der aktuellen Runde (für Tiebreak). */
  eliminatedSeq: number | null;
  connected: boolean;
  ready: boolean;
  hasCamera: boolean;
  mirrored: boolean;
  color: number | null;
  /** Team (Team.id) oder null. */
  teamId: string | null;
  roundWins: number;
  /** Rundensiege gewichtet (Doppelte-Punkte-Spiel zählt 2) – fließt in die Gesamtwertung. */
  winScore: number;
  heartsTotal: number;
  correctThisRound: number;
  /** Punktestand beim Start der aktuellen Runde (für "Punkte in diesem Spiel" im Rundenergebnis). */
  pointsAtStart: number;
}

interface RoundState {
  gameIndex: number;
  categoryId: string;
  /** Stand der Kategorie bei Rundenstart (spätere Änderungen auf der Admin-Seite wirken erst ab der nächsten Runde). */
  cat: Category;
  /** Zufällige Anzeigereihenfolge der Felder in der Streamview (pro Spiel neu gemischt). */
  order: string[];
  /** playerId null = vom Host nach Rundenende aufgedeckt (niemand hat es genannt). */
  used: Map<string, { playerId: string | null; at: number }>;
  /** Endbedingung erreicht (z. B. alle Herzen weg). Brett bleibt stehen, bis der Host das Ergebnis zeigt. */
  over: RoundResult['reason'] | null;
  turnPlayerId: string | null;
  turnNumber: number;
  lastEvent: LastEvent | null;
  history: HistoryEntry[];
  countdown: CountdownState;
  speed: boolean;
  /** Speedrunde: Der Host hat den automatischen Countdown gestartet (vorher kann er die Kategorie erklären). */
  speedStarted: boolean;
  double: boolean;
  /** Herzen pro Spieler in diesem Spiel. */
  hearts: number;
  introStartedAt: number;
  introEndsAt: number;
}

/** Dauer des Rundenintros in ms (muss zu src/components/RoundIntro.tsx passen). */
export const INTRO_MS = 6000;
/** Zusätzliche Intro-Zeit je Sondertafel ("Speedrunde", "Doppelte Punkte"). */
export const EXTRA_INTRO_MS = 1600;

interface Snapshot {
  phase: Phase;
  players: Record<string, Pick<Player, 'hearts' | 'points' | 'eliminated' | 'eliminatedSeq' | 'roundWins' | 'winScore' | 'heartsTotal' | 'correctThisRound'>>;
  round: SerializedRound | null;
  results: RoundResult[];
  gamesPlayed: number;
  eliminationCounter: number;
}

interface SerializedRound extends Omit<RoundState, 'used'> {
  used: [string, { playerId: string | null; at: number }][];
}

export const DEFAULT_SETTINGS: Settings = {
  heartsPerPlayer: 3,
  totalGames: 5,
  categoryPlan: ['mk8dx', 'smash', 'powerups', 'mkworld', 'mk8dx'],
  speedPlan: [false, false, false, false, false],
  doublePlan: [false, false, false, false, false],
  heartsPlan: [null, null, null, null, null],
  countdownSeconds: 10,
  startOrder: 'rotate',
  showPoints: true,
  endWhenOneLeft: false,
  pointsPerCorrect: 0,
  pointsForRoundWin: 0,
  scoring: { roundWin: 3, heart: 1, point: 1 },
  joinOpen: true,
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.floor(v) === v;

export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // Steuerzeichen entfernen, Whitespace normalisieren
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxNameLength);
  return name.length >= 1 ? name : null;
}

export class Game {
  readonly code: string;
  phase: Phase = 'lobby';
  paused = false;
  settings: Settings = structuredClone(DEFAULT_SETTINGS);
  players: Player[] = [];
  hostName = 'Host';
  hostHasCamera = false;
  hostMirrored = false;
  hostConnected = false;
  /** Spotlight in der Streamview (Spieler-ID oder 'host'); gehört nicht zum Rückgängig-Verlauf. */
  spotlight: string | null = null;
  round: RoundState | null = null;
  results: RoundResult[] = [];
  /** Laufendes Jeopardy (eigener Spielmodus in derselben Session) oder null. */
  jeopardy: JeopardyGame | null = null;
  /** Welche Lobby gezeigt wird (Letztes Herz oder Jeopardy). Vom Host gewählt, wechselt beim Start mit. */
  lobbyMode: 'herz' | 'jeopardy' = 'herz';
  gamesPlayed = 0;
  /** Vom Host angelegte Teams (bleiben über Spiele und Modi hinweg bestehen). */
  teams: Team[] = [];
  private teamSeq = 0;
  private eliminationCounter = 0;
  private seq = 0;
  private undoStack: Snapshot[] = [];
  /** Zeitquelle (für Tests austauschbar). */
  now: () => number = () => Date.now();

  constructor(code: string) {
    this.code = code;
  }

  // ---------- Teilnehmer ----------

  addPlayer(id: string, token: string, rawName: string): Player | string {
    const name = sanitizeName(rawName);
    if (!name) return 'Bitte gib einen Namen ein.';
    if (!this.settings.joinOpen) return 'Der Host hat den Beitritt geschlossen.';
    if (this.players.length >= LIMITS.maxPlayers) return `Maximal ${LIMITS.maxPlayers} Spieler.`;
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return 'Dieser Name ist schon vergeben und der Spieler ist gerade verbunden.';
    const inRound = this.phase === 'round';
    const p: Player = {
      id,
      token,
      name,
      hearts: this.settings.heartsPerPlayer,
      points: 0,
      // Wer mitten in einer Runde beitritt, steigt erst in der nächsten Runde ein.
      eliminated: inRound,
      eliminatedSeq: inRound ? -1 : null,
      connected: false,
      ready: false,
      hasCamera: false,
      mirrored: false,
      color: this.freeColor(),
      teamId: null,
      roundWins: 0,
      winScore: 0,
      heartsTotal: 0,
      correctThisRound: 0,
      pointsAtStart: 0,
    };
    if (inRound) p.hearts = 0;
    this.players.push(p);
    return p;
  }

  /** Erste Farbe, die noch niemand hat (null, wenn alle 8 vergeben sind). */
  private freeColor(): number | null {
    for (let i = 0; i < PLAYER_COLORS.length; i++) if (!this.players.some((p) => p.color === i)) return i;
    return null;
  }

  /** Spieler wählt eine Farbe. Nur außerhalb einer laufenden Runde; jede Farbe nur einmal. */
  setColor(playerId: string, color: unknown): string | null {
    const p = this.getPlayer(playerId);
    if (!p) return 'Unbekannter Spieler.';
    if (this.phase !== 'lobby' || this.jeopardy) return 'Die Farbe kannst du nur in der Lobby ändern.';
    if (typeof color !== 'number' || !Number.isInteger(color) || color < 0 || color >= PLAYER_COLORS.length) return 'Ungültige Farbe.';
    if (this.players.some((o) => o.id !== p.id && o.color === color)) return 'Diese Farbe ist schon vergeben.';
    p.color = color;
    return null;
  }

  /**
   * Wiedereinstieg mit gleichem Namen (z. B. nach Verbindungsabbruch auf neuem Gerät oder ohne gespeicherten Zugang).
   * Nur erlaubt, wenn die Person gerade NICHT verbunden ist. Herzen, Punkte und Platz in der Reihenfolge bleiben erhalten.
   */
  reclaimPlayer(rawName: string, newToken: string): Player | null {
    const name = sanitizeName(rawName);
    if (!name) return null;
    const p = this.players.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!p || p.connected) return null;
    p.token = newToken;
    return p;
  }

  findByToken(token: string): Player | undefined {
    return this.players.find((p) => p.token === token);
  }

  getPlayer(id: string): Player | undefined {
    return this.players.find((p) => p.id === id);
  }

  removePlayer(id: string): string | null {
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx < 0) return 'Spieler nicht gefunden.';
    const wasTurn = this.round?.turnPlayerId === id;
    if (wasTurn) this.advanceTurn();
    this.players.splice(idx, 1);
    if (this.round && this.round.turnPlayerId === id) this.round.turnPlayerId = null;
    if (this.phase === 'round') this.checkRoundEnd();
    return null;
  }

  // ---------- Einstellungen ----------

  updateSettings(patch: Partial<Settings>): string | null {
    const critical: (keyof Settings)[] = ['heartsPerPlayer', 'totalGames', 'scoring'];
    const inRound = this.phase === 'round';
    for (const key of Object.keys(patch) as (keyof Settings)[]) {
      if (inRound && critical.includes(key)) return 'Diese Einstellung ist während einer laufenden Runde gesperrt.';
    }
    const s = structuredClone(this.settings);
    if (patch.heartsPerPlayer !== undefined) {
      if (!isInt(patch.heartsPerPlayer)) return 'Ungültige Herzanzahl.';
      if (this.phase !== 'lobby') return 'Die Herzanzahl kann nur in der Lobby geändert werden.';
      s.heartsPerPlayer = clamp(patch.heartsPerPlayer, LIMITS.minHearts, LIMITS.maxHearts);
    }
    if (patch.totalGames !== undefined) {
      if (!isInt(patch.totalGames)) return 'Ungültige Spielanzahl.';
      s.totalGames = clamp(patch.totalGames, Math.max(LIMITS.minGames, this.gamesPlayed), LIMITS.maxGames);
    }
    if (patch.categoryPlan !== undefined) {
      if (!Array.isArray(patch.categoryPlan) || patch.categoryPlan.some((c, i) => typeof c !== 'string' || (!isSelectableCategory(c) && c !== this.settings.categoryPlan[i])))
        return 'Unbekannte Kategorie.';
      // Bereits gespielte bzw. laufende Spiele dürfen nicht nachträglich geändert werden.
      const locked = this.phase === 'lobby' ? 0 : this.gamesPlayed + (inRound ? 1 : 0);
      const next = [...patch.categoryPlan];
      for (let i = 0; i < locked && i < this.settings.categoryPlan.length; i++) next[i] = this.settings.categoryPlan[i];
      s.categoryPlan = next;
    }
    if (patch.speedPlan !== undefined) {
      if (!Array.isArray(patch.speedPlan) || patch.speedPlan.some((v) => typeof v !== 'boolean')) return 'Ungültige Speedrunden-Auswahl.';
      const locked = this.phase === 'lobby' ? 0 : this.gamesPlayed + (inRound ? 1 : 0);
      const next = [...patch.speedPlan];
      for (let i = 0; i < locked && i < this.settings.speedPlan.length; i++) next[i] = this.settings.speedPlan[i];
      s.speedPlan = next;
    }
    if (patch.doublePlan !== undefined) {
      if (!Array.isArray(patch.doublePlan) || patch.doublePlan.some((v) => typeof v !== 'boolean')) return 'Ungültige Doppelte-Punkte-Auswahl.';
      const locked = this.phase === 'lobby' ? 0 : this.gamesPlayed + (inRound ? 1 : 0);
      const next = [...patch.doublePlan];
      for (let i = 0; i < locked && i < this.settings.doublePlan.length; i++) next[i] = this.settings.doublePlan[i];
      s.doublePlan = next;
    }
    if (patch.heartsPlan !== undefined) {
      if (!Array.isArray(patch.heartsPlan) || patch.heartsPlan.some((v) => v !== null && !isInt(v))) return 'Ungültige Herzanzahl.';
      const locked = this.phase === 'lobby' ? 0 : this.gamesPlayed + (inRound ? 1 : 0);
      const next = patch.heartsPlan.map((v) => (v === null ? null : clamp(v, LIMITS.minHearts, LIMITS.maxHearts)));
      for (let i = 0; i < locked && i < this.settings.heartsPlan.length; i++) next[i] = this.settings.heartsPlan[i];
      s.heartsPlan = next;
    }
    if (patch.countdownSeconds !== undefined) {
      if (!isInt(patch.countdownSeconds)) return 'Ungültige Countdown-Zeit.';
      s.countdownSeconds = clamp(patch.countdownSeconds, LIMITS.minCountdown, LIMITS.maxCountdown);
    }
    if (patch.startOrder !== undefined) {
      if (patch.startOrder !== 'rotate' && patch.startOrder !== 'lowest') return 'Ungültige Startreihenfolge.';
      s.startOrder = patch.startOrder;
    }
    if (patch.showPoints !== undefined) s.showPoints = !!patch.showPoints;
    if (patch.endWhenOneLeft !== undefined) s.endWhenOneLeft = !!patch.endWhenOneLeft;
    if (patch.joinOpen !== undefined) s.joinOpen = !!patch.joinOpen;
    if (patch.pointsPerCorrect !== undefined) {
      if (!isInt(patch.pointsPerCorrect)) return 'Ungültige Punktzahl.';
      s.pointsPerCorrect = clamp(patch.pointsPerCorrect, 0, 100);
    }
    if (patch.pointsForRoundWin !== undefined) {
      if (!isInt(patch.pointsForRoundWin)) return 'Ungültige Punktzahl.';
      s.pointsForRoundWin = clamp(patch.pointsForRoundWin, 0, 100);
    }
    if (patch.scoring !== undefined) {
      const sc = patch.scoring;
      if (!sc || ![sc.roundWin, sc.heart, sc.point].every((v) => isInt(v))) return 'Ungültige Wertung.';
      s.scoring = { roundWin: clamp(sc.roundWin, 0, 100), heart: clamp(sc.heart, 0, 100), point: clamp(sc.point, 0, 100) };
    }
    // Kategorieplan an Spielanzahl anpassen
    while (s.categoryPlan.length < s.totalGames) s.categoryPlan.push(s.categoryPlan[s.categoryPlan.length - 1] ?? 'mk8dx');
    s.categoryPlan = s.categoryPlan.slice(0, s.totalGames);
    s.speedPlan = [...(s.speedPlan ?? [])];
    while (s.speedPlan.length < s.totalGames) s.speedPlan.push(false);
    s.speedPlan = s.speedPlan.slice(0, s.totalGames);
    s.doublePlan = [...(s.doublePlan ?? [])];
    while (s.doublePlan.length < s.totalGames) s.doublePlan.push(false);
    s.doublePlan = s.doublePlan.slice(0, s.totalGames);
    s.heartsPlan = [...(s.heartsPlan ?? [])];
    while (s.heartsPlan.length < s.totalGames) s.heartsPlan.push(null);
    s.heartsPlan = s.heartsPlan.slice(0, s.totalGames);
    const countdownChanged = s.countdownSeconds !== this.settings.countdownSeconds;
    this.settings = s;
    if (countdownChanged && this.round) {
      const r = this.round;
      if (r.countdown.status === 'idle') r.countdown = this.freshCountdown();
      // Laufende Speedrunde: Der Spieler am Zug bekommt sofort die neue Zeit.
      else if (r.speed && r.speedStarted && r.countdown.status === 'running') this.speedRestart();
    }
    return null;
  }

  // ---------- Ablauf ----------

  startGame(): string | null {
    if (this.jeopardy) return 'Gerade läuft Jeopardy. Beende es zuerst im Jeopardy-Pult.';
    if (this.phase !== 'lobby') return 'Das Spiel läuft bereits.';
    if (this.players.length < 1) return 'Es ist noch kein Spieler beigetreten.';
    const teamErr = this.teamProblem();
    if (teamErr) return teamErr;
    this.lobbyMode = 'herz';
    this.applyTeamOrder();
    this.gamesPlayed = 0;
    this.results = [];
    for (const p of this.players) {
      p.roundWins = 0;
      p.winScore = 0;
      p.heartsTotal = 0;
    }
    this.startRound(0);
    return null;
  }

  startNextGame(): string | null {
    if (this.jeopardy) return 'Gerade läuft Jeopardy. Beende es zuerst im Jeopardy-Pult.';
    if (this.phase !== 'roundResult') return 'Es gibt gerade kein abgeschlossenes Spiel.';
    if (this.gamesPlayed >= this.settings.totalGames) return 'Alle Spiele sind gespielt. Zeige die Gesamtwertung.';
    if (this.players.length < 1) return 'Es sind keine Spieler mehr da.';
    this.startRound(this.gamesPlayed);
    return null;
  }

  setSpotlight(target: unknown): string | null {
    if (target === null || target === undefined || target === '') {
      this.spotlight = null;
      return null;
    }
    if (target !== 'host' && !this.getPlayer(String(target))) return 'Spieler nicht gefunden.';
    this.spotlight = String(target);
    return null;
  }

  /** Herzen pro Spieler im Spiel gameIndex (eigene Einstellung pro Spiel, sonst der Standard). */
  heartsFor(gameIndex: number): number {
    return this.settings.heartsPlan?.[gameIndex] ?? this.settings.heartsPerPlayer;
  }

  private startRound(gameIndex: number) {
    // Neue Runde: Brett zeigen
    this.spotlight = null;
    const categoryId = this.settings.categoryPlan[gameIndex] ?? this.settings.categoryPlan[0];
    this.eliminationCounter = 0;
    const hearts = this.heartsFor(gameIndex);
    for (const p of this.players) {
      p.hearts = hearts;
      p.eliminated = false;
      p.eliminatedSeq = null;
      p.correctThisRound = 0;
      p.pointsAtStart = p.points;
    }
    const cat = getCategory(categoryId)!;
    const ids = cat.fields.map((f) => f.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    const speed = !!this.settings.speedPlan[gameIndex];
    const double = !!this.settings.doublePlan[gameIndex];
    const now = this.now();
    this.round = {
      gameIndex,
      categoryId,
      cat,
      order: ids,
      used: new Map(),
      over: null,
      turnPlayerId: this.startingPlayerId(gameIndex),
      turnNumber: 1,
      lastEvent: null,
      history: [],
      countdown: this.freshCountdown(),
      speed,
      speedStarted: false,
      double,
      hearts,
      introStartedAt: now,
      introEndsAt: now + INTRO_MS + (speed ? EXTRA_INTRO_MS : 0) + (double ? EXTRA_INTRO_MS : 0),
    };
    this.undoStack = [];
    this.phase = 'round';
    this.paused = false;
  }

  /**
   * Speedrunde: Der Host startet den automatischen Countdown selbst, sobald er die Kategorie erklärt hat.
   * Vorher läuft keine Zeit (Antworten werten geht trotzdem).
   */
  startSpeed(): string | null {
    const r = this.round;
    if (this.phase !== 'round' || !r) return 'Es läuft keine Runde.';
    if (!r.speed) return 'Das ist keine Speedrunde.';
    if (r.over) return 'Die Runde ist schon vorbei.';
    if (this.paused) return 'Das Spiel ist pausiert.';
    if (r.speedStarted) return null;
    r.speedStarted = true;
    this.speedRestart();
    return null;
  }

  /** Speedrunde: Countdown für den Spieler am Zug neu starten (frühestens nach dem Intro). */
  private speedRestart() {
    const r = this.round;
    if (!r || !r.speed || !r.speedStarted || this.phase !== 'round' || this.paused || !r.turnPlayerId) return;
    const ms = this.settings.countdownSeconds * 1000;
    const start = Math.max(this.now(), r.introEndsAt);
    r.countdown = { status: 'running', durationMs: ms, endsAt: start + ms, remainingMs: ms };
  }

  endRound(reason: RoundResult['reason'] = 'host'): string | null {
    if (this.phase !== 'round' || !this.round) return 'Es läuft keine Runde.';
    this.pushUndo();
    this.finishRound(this.round.over ?? reason);
    return null;
  }

  /** Endbedingung erreicht: Niemand ist mehr am Zug, das Brett bleibt sichtbar, der Host zeigt das Ergebnis selbst. */
  private markOver(reason: RoundResult['reason']) {
    const r = this.round;
    if (!r) return;
    r.over = reason;
    r.turnPlayerId = null;
    this.stopCountdownInternal(true);
  }

  /** Nach dem Rundenende: ein Feld im Stream aufdecken, ohne dass es jemand genannt hat. */
  revealField(fieldId: unknown): string | null {
    if (this.phase !== 'round' || !this.round) return 'Es läuft keine Runde.';
    const round = this.round;
    if (!round.over) return 'Felder aufdecken geht erst, wenn die Runde vorbei ist.';
    const field = round.cat.fields.find((f) => f.id === fieldId);
    if (!field) return 'Unbekanntes Feld.';
    if (round.used.has(field.id)) return null;
    this.pushUndo();
    const at = this.now();
    round.used.set(field.id, { playerId: null, at });
    round.lastEvent = { seq: ++this.seq, type: 'reveal', playerId: null, fieldId: field.id, at };
    return null;
  }

  /** Nach dem Rundenende: alle übrigen Felder auf einmal aufdecken. */
  revealAll(): string | null {
    if (this.phase !== 'round' || !this.round) return 'Es läuft keine Runde.';
    const round = this.round;
    if (!round.over) return 'Felder aufdecken geht erst, wenn die Runde vorbei ist.';
    const rest = round.order.filter((id) => !round.used.has(id));
    if (!rest.length) return null;
    this.pushUndo();
    const at = this.now();
    for (const id of rest) round.used.set(id, { playerId: null, at });
    round.lastEvent = { seq: ++this.seq, type: 'reveal', playerId: null, at };
    return null;
  }

  private finishRound(reason: RoundResult['reason']) {
    const round = this.round!;
    const cat = round.cat;
    this.stopCountdownInternal();
    const active = this.players.filter((p) => p.eliminatedSeq !== -1);
    // Rangfolge: Herzen > später ausgeschieden > Punkte dieser Runde (richtige Antworten)
    const sorted = [...active].sort((a, b) => {
      if (b.hearts !== a.hearts) return b.hearts - a.hearts;
      const ea = a.eliminatedSeq ?? Infinity;
      const eb = b.eliminatedSeq ?? Infinity;
      if (eb !== ea) return eb - ea;
      return b.correctThisRound - a.correctThisRound;
    });
    const key = (p: Player) => `${p.hearts}|${p.eliminatedSeq ?? 'x'}|${p.correctThisRound}`;
    const rows: RoundResultRow[] = [];
    let rank = 0;
    sorted.forEach((p, i) => {
      if (i === 0 || key(p) !== key(sorted[i - 1])) rank = i + 1;
      rows.push({
        playerId: p.id,
        name: p.name,
        hearts: p.hearts,
        maxHearts: round.hearts,
        eliminated: p.eliminated,
        points: p.points,
        roundPoints: p.points - p.pointsAtStart,
        correct: p.correctThisRound,
        rank,
      });
    });
    const winnerIds = rows.filter((r) => r.rank === 1).map((r) => r.playerId);
    const mult = round.double ? 2 : 1;
    for (const id of winnerIds) {
      const p = this.getPlayer(id)!;
      p.roundWins += 1;
      p.winScore += mult;
      p.points += this.settings.pointsForRoundWin * mult;
      const row = rows.find((r) => r.playerId === id)!;
      row.points = p.points;
      row.roundPoints = p.points - p.pointsAtStart;
    }
    for (const p of active) p.heartsTotal += p.hearts * mult;
    const result: RoundResult = {
      gameIndex: round.gameIndex,
      categoryId: round.categoryId,
      categoryTitle: cat?.title ?? round.categoryId,
      winnerIds,
      rows,
      reason,
    };
    this.results.push(result);
    this.gamesPlayed = round.gameIndex + 1;
    this.phase = 'roundResult';
  }

  showFinal(): string | null {
    if (this.phase !== 'roundResult') return 'Die Gesamtwertung gibt es erst nach einem Spiel.';
    this.phase = 'final';
    return null;
  }

  finalRows(): FinalRow[] {
    const w = this.settings.scoring;
    const rows = this.players.map((p) => ({
      playerId: p.id,
      name: p.name,
      roundWins: p.roundWins,
      heartsTotal: p.heartsTotal,
      points: p.points,
      score: p.winScore * w.roundWin + p.heartsTotal * w.heart + p.points * w.point,
      rank: 0,
    }));
    rows.sort((a, b) => b.score - a.score || b.roundWins - a.roundWins || b.heartsTotal - a.heartsTotal);
    rows.forEach((r, i) => {
      r.rank = i > 0 && rows[i - 1].score === r.score && rows[i - 1].roundWins === r.roundWins && rows[i - 1].heartsTotal === r.heartsTotal ? rows[i - 1].rank : i + 1;
    });
    return rows;
  }

  resetSession() {
    this.phase = 'lobby';
    this.paused = false;
    this.round = null;
    this.results = [];
    this.gamesPlayed = 0;
    this.undoStack = [];
    for (const p of this.players) {
      p.hearts = this.settings.heartsPerPlayer;
      p.points = 0;
      p.eliminated = false;
      p.eliminatedSeq = null;
      p.roundWins = 0;
      p.winScore = 0;
      p.heartsTotal = 0;
      p.correctThisRound = 0;
      p.ready = false;
    }
  }

  setPaused(paused: boolean): string | null {
    if (this.phase !== 'round') return 'Pausieren geht nur während einer Runde.';
    this.paused = paused;
    if (paused && this.round?.countdown.status === 'running') this.stopCountdownInternal();
    if (!paused && this.round?.speed && this.round.speedStarted) this.countdownStart();
    return null;
  }

  // ---------- Antworten ----------

  private requireActiveTurn(): string | null {
    if (this.phase !== 'round' || !this.round) return 'Es läuft keine Runde.';
    if (this.paused) return 'Das Spiel ist pausiert.';
    if (!this.round.turnPlayerId) return 'Kein Spieler ist am Zug.';
    return null;
  }

  markCorrect(fieldId: string): string | null {
    const err = this.requireActiveTurn();
    if (err) return err;
    const round = this.round!;
    const cat = round.cat;
    const field = cat.fields.find((f) => f.id === fieldId);
    if (!field) return 'Unbekanntes Feld.';
    if (round.used.has(fieldId)) return `"${field.name}" wurde bereits genannt.`;
    const player = this.getPlayer(round.turnPlayerId!)!;
    this.pushUndo();
    const at = this.now();
    round.used.set(fieldId, { playerId: player.id, at });
    player.correctThisRound += 1;
    player.points += this.settings.pointsPerCorrect * (round.double ? 2 : 1);
    const seq = ++this.seq;
    round.lastEvent = { seq, type: 'correct', playerId: player.id, fieldId, at };
    round.history.push({ seq, type: 'correct', playerId: player.id, playerName: player.name, fieldId, fieldName: field.name, at });
    this.stopCountdownInternal(true);
    if (round.used.size >= cat.fields.length) {
      this.markOver('allUsed');
      return null;
    }
    this.advanceTurn();
    this.speedRestart();
    return null;
  }

  markWrong(note?: string, type: 'wrong' | 'timeout' = 'wrong'): string | null {
    const err = this.requireActiveTurn();
    if (err) return err;
    const round = this.round!;
    const player = this.getPlayer(round.turnPlayerId!)!;
    this.pushUndo();
    const at = this.now();
    player.hearts = Math.max(0, player.hearts - 1);
    if (player.hearts === 0) this.eliminate(player);
    this.shareTeamHearts(player, false);
    const seq = ++this.seq;
    const cleanNote = typeof note === 'string' ? note.slice(0, 60) : undefined;
    round.lastEvent = { seq, type, playerId: player.id, at };
    round.history.push({ seq, type: 'wrong', playerId: player.id, playerName: player.name, note: cleanNote || (type === 'timeout' ? 'Zeit abgelaufen' : undefined), at });
    this.stopCountdownInternal(true);
    this.advanceTurn();
    this.checkRoundEnd();
    this.speedRestart();
    return null;
  }

  skipTurn(): string | null {
    const err = this.requireActiveTurn();
    if (err) return err;
    const round = this.round!;
    const player = this.getPlayer(round.turnPlayerId!)!;
    this.pushUndo();
    const seq = ++this.seq;
    const at = this.now();
    round.lastEvent = { seq, type: 'skip', playerId: player.id, at };
    round.history.push({ seq, type: 'skip', playerId: player.id, playerName: player.name, at });
    this.stopCountdownInternal(true);
    this.advanceTurn();
    this.speedRestart();
    return null;
  }

  setTurn(playerId: string): string | null {
    if (this.phase !== 'round' || !this.round) return 'Es läuft keine Runde.';
    const p = this.getPlayer(playerId);
    if (!p) return 'Spieler nicht gefunden.';
    if (p.eliminated) return `${p.name} ist ausgeschieden.`;
    this.pushUndo();
    this.round.turnPlayerId = p.id;
    this.round.turnNumber += 1;
    this.stopCountdownInternal(true);
    this.speedRestart();
    return null;
  }

  private eliminate(p: Player) {
    if (p.eliminated) return;
    p.eliminated = true;
    p.eliminatedSeq = ++this.eliminationCounter;
  }

  /**
   * Teams teilen sich die Herzen (Nick 18.12.): Herzen und Ausscheiden eines Spielers gelten für das ganze Team.
   * Ist danach der Spieler am Zug raus, geht der Zug weiter.
   */
  private shareTeamHearts(p: Player, advanceIfOut = true) {
    const team = this.teamOf(p.id);
    if (!team) return;
    for (const q of this.players) {
      if (q === p || q.teamId !== team.id || q.eliminatedSeq === -1) continue;
      q.hearts = p.hearts;
      q.eliminated = p.eliminated;
      q.eliminatedSeq = p.eliminatedSeq;
    }
    const r = this.round;
    if (advanceIfOut && r && this.phase === 'round' && r.turnPlayerId && this.getPlayer(r.turnPlayerId)?.eliminated) this.advanceTurn();
  }

  /**
   * Wer ein Spiel beginnt. 'rotate': reihum (Spiel 1 Spieler 1, Spiel 2 Spieler 2, ...).
   * 'lowest': Spieler mit der niedrigsten Gesamtwertung; bei Gleichstand (z. B. im ersten Spiel) entscheidet die Rotation.
   */
  private startingPlayerId(gameIndex: number): string | null {
    const n = this.players.length;
    if (n === 0) return null;
    const offset = gameIndex % n;
    if (this.settings.startOrder !== 'lowest') return this.players[offset].id;
    const score = new Map(this.finalRows().map((r) => [r.playerId, r.score]));
    let best = this.players[offset];
    for (let step = 1; step < n; step++) {
      const p = this.players[(offset + step) % n];
      if (score.get(p.id)! < score.get(best.id)!) best = p;
    }
    return best.id;
  }

  /** Nächster nicht ausgeschiedener Spieler in Reihenfolge nach dem aktuellen. */
  private advanceTurn() {
    const round = this.round;
    if (!round) return;
    const n = this.players.length;
    if (n === 0) {
      round.turnPlayerId = null;
      return;
    }
    const cur = this.players.findIndex((p) => p.id === round.turnPlayerId);
    for (let step = 1; step <= n; step++) {
      const cand = this.players[(Math.max(cur, -1) + step + n) % n];
      if (!cand.eliminated) {
        round.turnPlayerId = cand.id;
        round.turnNumber += 1;
        return;
      }
    }
    round.turnPlayerId = null;
  }

  /**
   * Endbedingung prüfen. Die Runde endet NICHT automatisch: Das Brett bleibt stehen, der Host kann noch Felder
   * aufdecken und zeigt das Ergebnis, wann er will. Holt der Host einen Spieler zurück, läuft die Runde weiter.
   */
  /** Anzahl Parteien: Teams zählen als eine, Spieler ohne Team einzeln. */
  private units(ps: Player[]) {
    return new Set(ps.map((p) => this.teamOf(p.id)?.id ?? p.id)).size;
  }

  private checkRoundEnd() {
    const r = this.round;
    if (this.phase !== 'round' || !r) return;
    const alive = this.players.filter((p) => !p.eliminated);
    let reason: RoundResult['reason'] | null = null;
    if (r.used.size >= r.cat.fields.length) reason = 'allUsed';
    else if (alive.length === 0) reason = 'allEliminated';
    else if (this.settings.endWhenOneLeft && this.units(alive) === 1 && this.units(this.players.filter((p) => p.eliminatedSeq !== -1)) > 1) reason = 'oneLeft';
    if (reason) {
      if (r.over !== reason) this.markOver(reason);
    } else if (r.over) {
      r.over = null;
      if (!r.turnPlayerId || !alive.some((p) => p.id === r.turnPlayerId)) r.turnPlayerId = alive[0]?.id ?? null;
      this.speedRestart();
    }
  }

  // ---------- Manuelle Korrekturen ----------

  adjustHearts(playerId: string, delta: number): string | null {
    const p = this.getPlayer(playerId);
    if (!p) return 'Spieler nicht gefunden.';
    if (!isInt(delta) || Math.abs(delta) > 10) return 'Ungültiger Wert.';
    if (this.phase === 'round') this.pushUndo();
    const max = LIMITS.maxHearts;
    p.hearts = clamp(p.hearts + delta, 0, max);
    if (this.phase === 'round') {
      if (p.hearts === 0) {
        const wasTurn = this.round?.turnPlayerId === p.id;
        this.eliminate(p);
        if (wasTurn) this.advanceTurn();
        this.shareTeamHearts(p);
        this.checkRoundEnd();
      } else if (p.eliminated) {
        p.eliminated = false;
        p.eliminatedSeq = null;
        this.shareTeamHearts(p);
        if (this.round && !this.round.turnPlayerId && !this.round.over) this.round.turnPlayerId = p.id;
        this.checkRoundEnd();
      } else this.shareTeamHearts(p);
    } else this.shareTeamHearts(p);
    return null;
  }

  adjustPoints(playerId: string, delta: number): string | null {
    const p = this.getPlayer(playerId);
    if (!p) return 'Spieler nicht gefunden.';
    if (!isInt(delta) || Math.abs(delta) > 1000) return 'Ungültiger Wert.';
    if (this.phase === 'round') this.pushUndo();
    p.points = clamp(p.points + delta, -9999, 9999);
    return null;
  }

  setPoints(playerId: string, points: number): string | null {
    const p = this.getPlayer(playerId);
    if (!p) return 'Spieler nicht gefunden.';
    if (!isInt(points)) return 'Ungültiger Wert.';
    if (this.phase === 'round') this.pushUndo();
    p.points = clamp(points, -9999, 9999);
    return null;
  }

  setEliminated(playerId: string, eliminated: boolean): string | null {
    const p = this.getPlayer(playerId);
    if (!p) return 'Spieler nicht gefunden.';
    if (this.phase !== 'round' || !this.round) return 'Das geht nur während einer Runde.';
    this.pushUndo();
    if (eliminated) {
      const wasTurn = this.round.turnPlayerId === p.id;
      p.hearts = 0;
      this.eliminate(p);
      if (wasTurn) this.advanceTurn();
      this.shareTeamHearts(p);
      this.checkRoundEnd();
    } else {
      p.eliminated = false;
      p.eliminatedSeq = null;
      if (p.hearts === 0) p.hearts = 1;
      this.shareTeamHearts(p);
      if (!this.round.turnPlayerId && !this.round.over) this.round.turnPlayerId = p.id;
      this.checkRoundEnd();
    }
    return null;
  }

  movePlayer(playerId: string, direction: -1 | 1): string | null {
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx < 0) return 'Spieler nicht gefunden.';
    if (direction !== -1 && direction !== 1) return 'Ungültige Richtung.';
    const target = idx + direction;
    if (target < 0 || target >= this.players.length) return null;
    [this.players[idx], this.players[target]] = [this.players[target], this.players[idx]];
    return null;
  }

  shuffleOrder(): string | null {
    if (this.phase === 'round') return 'Mischen geht nicht während einer Runde. Nutze die Pfeile.';
    for (let i = this.players.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.players[i], this.players[j]] = [this.players[j], this.players[i]];
    }
    if (this.teams.length) {
      for (let i = this.teams.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.teams[i], this.teams[j]] = [this.teams[j], this.teams[i]];
      }
      this.applyTeamOrder();
    }
    return null;
  }

  // ---------- Teams ----------

  /** Teams lassen sich nur ändern, solange keine Runde (Letztes Herz) bzw. kein Jeopardy-Spiel läuft. */
  private teamLock(): string | null {
    if (this.phase === 'round') return 'Teams kannst du nicht während einer Runde ändern.';
    if (this.jeopardy && this.jeopardy.phase !== 'final') return 'Teams kannst du nicht während eines Jeopardy-Spiels ändern.';
    return null;
  }

  /** Mit Teams muss jeder Spieler in einem Team sein. */
  teamProblem(): string | null {
    if (!this.teamsActive()) return null;
    const solo = this.players.filter((p) => !this.teams.some((t) => t.id === p.teamId));
    return solo.length ? `Noch ohne Team: ${solo.map((p) => p.name).join(', ')}. Teile alle ein oder löse die Teams auf.` : null;
  }

  teamsActive(): boolean {
    return teamsActive(this.teams, this.players);
  }

  teamOf(playerId: string): Team | null {
    const tid = this.getPlayer(playerId)?.teamId;
    return (tid && this.teams.find((t) => t.id === tid)) || null;
  }

  /**
   * Reihenfolge abwechselnd nach Teams (A1, B1, A2, B2 …), damit Zug und Startspieler zwischen den Teams wechseln.
   * Spieler ohne Team zählen wie ein eigenes Team. Die Reihenfolge innerhalb eines Teams bleibt erhalten.
   */
  applyTeamOrder() {
    if (!this.teamsActive()) return;
    const groups: Player[][] = [];
    for (const t of this.teams) {
      const m = this.players.filter((p) => p.teamId === t.id);
      if (m.length) groups.push(m);
    }
    for (const p of this.players) if (!p.teamId) groups.push([p]);
    const out: Player[] = [];
    for (let i = 0; out.length < this.players.length; i++) for (const g of groups) if (g[i]) out.push(g[i]);
    this.players = out;
  }

  private freeTeamColor(): number | null {
    const prefer = [0, 6, 3, 2, 7, 1, 4, 8, 5, 9, 10, 11, 12, 13, 14, 15];
    return prefer.find((c) => !this.teams.some((t) => t.color === c)) ?? null;
  }

  createTeam(): Team | string {
    const lock = this.teamLock();
    if (lock) return lock;
    if (this.teams.length >= MAX_TEAMS) return `Maximal ${MAX_TEAMS} Teams.`;
    const color = this.freeTeamColor();
    if (color === null) return 'Keine freie Teamfarbe mehr.';
    const team: Team = { id: `t${++this.teamSeq}`, name: `Team ${PLAYER_COLORS[color].name}`, color };
    this.teams.push(team);
    return team;
  }

  /** Teams heißen immer nach ihrer Farbe ("Team Rot"), Nick 18.12. */
  updateTeam(teamId: unknown, patch: { color?: unknown }): string | null {
    const t = this.teams.find((x) => x.id === teamId);
    if (!t) return 'Team nicht gefunden.';
    if (patch.color !== undefined) {
      const c = patch.color;
      if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c >= PLAYER_COLORS.length) return 'Ungültige Farbe.';
      if (this.teams.some((o) => o.id !== t.id && o.color === c)) return 'Diese Farbe hat schon ein anderes Team.';
      t.color = c;
      t.name = `Team ${PLAYER_COLORS[c].name}`;
    }
    return null;
  }

  deleteTeam(teamId: unknown): string | null {
    const lock = this.teamLock();
    if (lock) return lock;
    const i = this.teams.findIndex((x) => x.id === teamId);
    if (i < 0) return 'Team nicht gefunden.';
    for (const p of this.players) if (p.teamId === teamId) p.teamId = null;
    this.teams.splice(i, 1);
    return null;
  }

  assignTeam(playerId: unknown, teamId: unknown): string | null {
    const lock = this.teamLock();
    if (lock) return lock;
    const p = this.getPlayer(String(playerId));
    if (!p) return 'Spieler nicht gefunden.';
    if (teamId !== null && !this.teams.some((t) => t.id === teamId)) return 'Team nicht gefunden.';
    p.teamId = teamId as string | null;
    this.applyTeamOrder();
    return null;
  }

  /** Alle Spieler zufällig auf `count` Teams verteilen (fehlende Teams werden angelegt, überzählige gelöscht). */
  randomTeams(count: unknown): string | null {
    const lock = this.teamLock();
    if (lock) return lock;
    if (!isInt(count) || count < 2 || count > MAX_TEAMS) return `Wähle 2 bis ${MAX_TEAMS} Teams.`;
    if (this.players.length < count) return `Für ${count} Teams braucht es mindestens ${count} Spieler.`;
    while (this.teams.length > count) this.teams.pop();
    while (this.teams.length < count) {
      const t = this.createTeam();
      if (typeof t === 'string') return t;
    }
    const shuffled = [...this.players];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    shuffled.forEach((p, i) => (p.teamId = this.teams[i % count].id));
    this.applyTeamOrder();
    return null;
  }

  clearTeams(): string | null {
    const lock = this.teamLock();
    if (lock) return lock;
    this.teams = [];
    for (const p of this.players) p.teamId = null;
    return null;
  }

  /** Teamwertung Letztes Herz: Spielsiege (Spiele, in denen ein Mitglied gewonnen hat) und Summe der Gesamtwertung. */
  herzTeamRows(): HerzTeamRow[] {
    if (!this.teamsActive()) return [];
    const score = new Map(this.finalRows().map((r) => [r.playerId, r.score]));
    const ranked = rankTeams(this.teams, this.players, (id) => score.get(id) ?? 0);
    const wins = (memberIds: string[]) => this.results.filter((r) => r.winnerIds.some((id) => memberIds.includes(id))).length;
    const rows = ranked.map((r) => ({ teamId: r.team.id, wins: wins(r.memberIds), score: r.score, rank: 0 }));
    rows.sort((a, b) => b.score - a.score || b.wins - a.wins);
    rows.forEach((r, i) => (r.rank = i > 0 && rows[i - 1].score === r.score && rows[i - 1].wins === r.wins ? rows[i - 1].rank : i + 1));
    return rows;
  }

  // ---------- Countdown ----------

  private freshCountdown(): CountdownState {
    const ms = this.settings.countdownSeconds * 1000;
    return { status: 'idle', durationMs: ms, endsAt: null, remainingMs: ms };
  }

  countdownStart(): string | null {
    if (this.phase !== 'round' || !this.round) return 'Es läuft keine Runde.';
    if (this.paused) return 'Das Spiel ist pausiert.';
    // Speedrunde: Der erste Countdown-Start startet die Speedrunde.
    if (this.round.speed && !this.round.speedStarted && !this.round.over) return this.startSpeed();
    const cd = this.round.countdown;
    if (cd.status === 'running') return null;
    if (cd.status === 'expired' || cd.status === 'idle') this.round.countdown = this.freshCountdown();
    const c = this.round.countdown;
    const remaining = cd.status === 'paused' ? cd.remainingMs : c.durationMs;
    this.round.countdown = { status: 'running', durationMs: c.durationMs, endsAt: this.now() + remaining, remainingMs: remaining };
    return null;
  }

  countdownStop(): string | null {
    if (!this.round) return 'Es läuft keine Runde.';
    this.stopCountdownInternal();
    return null;
  }

  countdownReset(): string | null {
    if (!this.round) return 'Es läuft keine Runde.';
    this.round.countdown = this.freshCountdown();
    return null;
  }

  /** Stoppt (pausiert) einen laufenden Countdown, bzw. setzt ihn mit reset=true zurück. */
  private stopCountdownInternal(reset = false) {
    if (!this.round) return;
    const cd = this.round.countdown;
    if (reset) {
      this.round.countdown = this.freshCountdown();
      return;
    }
    if (cd.status === 'running' && cd.endsAt) {
      const remaining = Math.max(0, cd.endsAt - this.now());
      this.round.countdown = { status: 'paused', durationMs: cd.durationMs, endsAt: null, remainingMs: remaining };
    }
  }

  /** Prüft, ob der Countdown abgelaufen ist. Gibt true zurück, wenn sich der Zustand geändert hat. */
  tickCountdown(): boolean {
    const cd = this.round?.countdown;
    if (!cd || cd.status !== 'running' || !cd.endsAt) return false;
    if (this.now() >= cd.endsAt) {
      if (this.round!.speed && this.round!.turnPlayerId && !this.paused) {
        // Speedrunde: Zeit abgelaufen zählt automatisch als falsch, der Nächste ist dran
        this.markWrong(undefined, 'timeout');
        return true;
      }
      this.round!.countdown = { status: 'expired', durationMs: cd.durationMs, endsAt: null, remainingMs: 0 };
      const seq = ++this.seq;
      this.round!.lastEvent = { seq, type: 'timeout', playerId: this.round!.turnPlayerId, at: this.now() };
      return true;
    }
    return false;
  }

  countdownEndsAt(): number | null {
    const cd = this.round?.countdown;
    return cd && cd.status === 'running' ? cd.endsAt : null;
  }

  // ---------- Undo ----------

  private pushUndo() {
    const snap: Snapshot = {
      phase: this.phase,
      players: Object.fromEntries(
        this.players.map((p) => [
          p.id,
          { hearts: p.hearts, points: p.points, eliminated: p.eliminated, eliminatedSeq: p.eliminatedSeq, roundWins: p.roundWins, winScore: p.winScore, heartsTotal: p.heartsTotal, correctThisRound: p.correctThisRound },
        ]),
      ),
      round: this.round ? { ...structuredClone({ ...this.round, used: undefined }), used: [...this.round.used.entries()] } as SerializedRound : null,
      results: structuredClone(this.results),
      gamesPlayed: this.gamesPlayed,
      eliminationCounter: this.eliminationCounter,
    };
    this.undoStack.push(snap);
    if (this.undoStack.length > LIMITS.maxUndo) this.undoStack.shift();
  }

  canUndo() {
    return this.undoStack.length > 0 && (this.phase === 'round' || this.phase === 'roundResult');
  }

  undo(): string | null {
    if (!this.canUndo()) return 'Nichts zum Rückgängigmachen.';
    const snap = this.undoStack.pop()!;
    this.phase = snap.phase;
    for (const p of this.players) {
      const s = snap.players[p.id];
      if (s) Object.assign(p, s);
    }
    if (snap.round) {
      const { used, ...rest } = snap.round;
      this.round = { ...rest, used: new Map(used), countdown: this.freshCountdown() };
      const seq = ++this.seq;
      this.round.lastEvent = { seq, type: 'undo', playerId: this.round.turnPlayerId, at: this.now() };
      if (this.round.turnPlayerId && !this.getPlayer(this.round.turnPlayerId)) this.round.turnPlayerId = null;
      this.speedRestart();
    }
    this.results = snap.results;
    this.gamesPlayed = snap.gamesPlayed;
    this.eliminationCounter = snap.eliminationCounter;
    return null;
  }

  // ---------- Sichten ----------

  publicState(): PublicState {
    const players: PublicPlayer[] = this.players.map((p) => ({
      id: p.id,
      name: p.name,
      hearts: p.hearts,
      maxHearts: Math.max(this.round && this.phase !== 'lobby' ? this.round.hearts : this.heartsFor(this.gamesPlayed), p.hearts),
      points: p.points,
      eliminated: p.eliminated,
      connected: p.connected,
      ready: p.ready,
      hasCamera: p.hasCamera,
      mirrored: p.mirrored,
      color: this.teams.find((t) => t.id === p.teamId)?.color ?? p.color,
      ownColor: p.color,
      teamId: p.teamId && this.teams.some((t) => t.id === p.teamId) ? p.teamId : null,
      roundWins: p.roundWins,
    }));
    let round: PublicState['round'] = null;
    if (this.round && (this.phase === 'round' || this.phase === 'roundResult')) {
      const cat = this.round.cat;
      round = {
        gameIndex: this.round.gameIndex,
        categoryId: cat.id,
        categoryTitle: cat.title,
        theme: cat.theme ?? cat.id,
        assetDir: cat.assetDir,
        // WICHTIG: Unbenutzte Felder verraten weder Namen noch Bild. Reihenfolge ist zufällig gemischt.
        fields: this.round.order.map((id) => cat.fields.find((f) => f.id === id)!).map((f) => {
          const u = this.round!.used.get(f.id);
          if (!u) return { id: f.id };
          return u.playerId ? { id: f.id, name: f.name, image: imageUrl(cat, f.id), usedBy: u.playerId } : { id: f.id, name: f.name, image: imageUrl(cat, f.id), revealed: true };
        }),
        usedCount: [...this.round.used.values()].filter((u) => u.playerId).length,
        over: this.round.over,
        turnPlayerId: this.round.turnPlayerId,
        turnNumber: this.round.turnNumber,
        lastEvent: this.round.lastEvent,
        history: this.round.history.slice(-30),
        countdown: this.round.countdown,
        speed: this.round.speed,
        speedStarted: this.round.speedStarted,
        double: this.round.double,
        introStartedAt: this.round.introStartedAt,
        introEndsAt: this.round.introEndsAt,
      };
    }
    return {
      code: this.code,
      phase: this.phase,
      paused: this.paused,
      players,
      hostName: this.hostName,
      hostHasCamera: this.hostHasCamera,
      hostMirrored: this.hostMirrored,
      hostConnected: this.hostConnected,
      spotlight: this.spotlight === 'host' || (this.spotlight && this.getPlayer(this.spotlight)) ? this.spotlight : null,
      totalGames: this.settings.totalGames,
      gamesPlayed: this.gamesPlayed,
      showPoints: this.settings.showPoints,
      round,
      lastResult: this.phase === 'roundResult' ? this.results[this.results.length - 1] ?? null : null,
      finalRows: this.phase === 'final' || (this.phase === 'roundResult' && this.gamesPlayed >= this.settings.totalGames) ? this.finalRows() : null,
      serverTime: this.now(),
      mode: this.jeopardy ? 'jeopardy' : 'herz',
      lobbyMode: this.lobbyMode,
      jeopardy: this.jeopardy?.publicState() ?? null,
      teams: this.teams.map((t) => ({ ...t })),
      herzTeams: this.herzTeamRows(),
    };
  }

  /**
   * Bilder, die Host und Streamview schon vorab laden, damit sie beim Aufdecken sofort fertig dastehen.
   * Verrät Lösungen, darum NIE an Spieler senden.
   */
  preloadImages(): string[] {
    if (this.jeopardy) return this.jeopardy.preloadImages();
    if (!this.round) return [];
    const cat = this.round.cat;
    return cat.fields.map((f) => imageUrl(cat, f.id)).filter((u): u is string => !!u);
  }

  hostState(streamKey: string): HostState {
    let roundFields: HostField[] | null = null;
    if (this.round) {
      const cat = this.round.cat;
      roundFields = cat.fields.map((f) => {
        const u = this.round!.used.get(f.id);
        return { ...f, usedBy: u?.playerId ?? undefined, usedAt: u?.at, revealed: !!u && !u.playerId };
      });
    }
    return {
      publicState: this.publicState(),
      settings: this.settings,
      categories: categorySummaries(),
      roundFields,
      canUndo: this.canUndo(),
      inviteUrlPath: `/join/${this.code}`,
      streamUrlPath: `/stream/${this.code}#k=${streamKey}`,
      results: this.results,
      jeopardy: this.jeopardy?.hostState() ?? null,
    };
  }
}
