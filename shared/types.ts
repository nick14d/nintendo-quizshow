// Gemeinsame Typen für Server und Client.
import type { JHostState, JPublicState, JeopardyCommand } from './jeopardy';
import type { Team } from './teams';

export type Phase = 'lobby' | 'round' | 'roundResult' | 'final';

export interface QuizField {
  /** Eindeutige ID innerhalb der Kategorie, zugleich Bild-Dateiname. */
  id: string;
  /** Angezeigter Name (die in der Community geläufigste Bezeichnung). */
  name: string;
  /** Alternative Schreibweisen / deutsche oder englische Namen, nur für den Host. */
  alt?: string[];
}

export interface Category {
  id: string;
  title: string;
  /** Pfad-Präfix für Bilder, z. B. /assets/mk8dx */
  assetDir: string;
  /** Quelle/Stand der Liste (Dokumentation). */
  source: string;
  fields: QuizField[];
  /** Farbschema der Bühne (data-theme). Standard: die Kategorie-ID. */
  theme?: string;
  /** Eigene Kategorien: Bild-URL je Feld-ID (statt assetDir/<id>.png). */
  images?: Record<string, string>;
  /** Über die Admin-Seite angelegt. */
  custom?: boolean;
}

export interface CategorySummary {
  id: string;
  title: string;
  count: number;
  custom?: boolean;
}

/** Eigene Kategorie, wie die Admin-Seite sie sieht. */
export interface AdminCategory {
  id: string;
  title: string;
  theme: string;
  fields: { id: string; name: string; alt: string[]; image: string | null }[];
  updatedAt: number;
  /** Fest eingebaute Kategorie. */
  builtin?: boolean;
  /** Eingebaute Kategorie wurde auf der Admin-Seite geändert (kann zurückgesetzt werden). */
  modified?: boolean;
}

/** Feld beim Speichern: image = neue Bild-Daten-URL, 'keep' = bisheriges Bild behalten, null = kein Bild. */
export interface AdminFieldInput {
  id?: string;
  name: string;
  alt?: string[];
  image: string | null | 'keep';
}

export interface AdminCategoryInput {
  id?: string;
  title: string;
  theme: string;
  fields: AdminFieldInput[];
}

export interface ScoringWeights {
  roundWin: number;
  heart: number;
  point: number;
}

export type StartOrder = 'rotate' | 'lowest';

export interface Settings {
  heartsPerPlayer: number;
  totalGames: number;
  /** Kategorie-ID pro Spiel (Länge = totalGames). */
  categoryPlan: string[];
  /** Speedrunde pro Spiel (Länge = totalGames): Countdown (countdownSeconds) läuft bei jedem Zug automatisch. */
  speedPlan: boolean[];
  /** Doppelte Punkte pro Spiel: Punkte, Rundensieg und Herzen zählen in diesem Spiel doppelt. */
  doublePlan: boolean[];
  /** Herzen pro Spiel (null = Standard "Herzen pro Spieler"). */
  heartsPlan: (number | null)[];
  countdownSeconds: number;
  /** Wer ein Spiel beginnt: 'rotate' = reihum (Spiel 1 Spieler 1, Spiel 2 Spieler 2, ...), 'lowest' = wenigste Gesamtpunkte. */
  startOrder: StartOrder;
  showPoints: boolean;
  /** Optionale Regel: Runde endet, sobald nur noch ein Spieler Herzen hat. */
  endWhenOneLeft: boolean;
  /** Optionale Regel: Punkte pro richtiger Antwort (0 = aus). */
  pointsPerCorrect: number;
  /** Optionale Regel: Punkte für den Rundensieger. */
  pointsForRoundWin: number;
  scoring: ScoringWeights;
  /** Neue Teilnehmer dürfen beitreten. */
  joinOpen: boolean;
}

export interface PublicPlayer {
  id: string;
  name: string;
  hearts: number;
  maxHearts: number;
  points: number;
  eliminated: boolean;
  connected: boolean;
  ready: boolean;
  hasCamera: boolean;
  /** Kamerabild für alle gespiegelt anzeigen. */
  mirrored: boolean;
  /** Angezeigte Farbe (Index in PLAYER_COLORS): im Team die Teamfarbe, sonst die eigene. */
  color: number | null;
  /** Selbst gewählte Farbe (für die Farbauswahl). */
  ownColor: number | null;
  /** Team des Spielers oder null. */
  teamId: string | null;
  roundWins: number;
}

/** Teamwertung bei Letztes Herz: gewonnene Spiele und Summe der Gesamtwertung aller Mitglieder. */
export interface HerzTeamRow {
  teamId: string;
  wins: number;
  score: number;
  rank: number;
}

export type CountdownStatus = 'idle' | 'running' | 'paused' | 'expired';

export interface CountdownState {
  status: CountdownStatus;
  durationMs: number;
  /** Server-Zeitstempel (ms), wann der Countdown abläuft (nur bei running). */
  endsAt: number | null;
  /** Restzeit bei paused/idle. */
  remainingMs: number;
}

export interface PublicField {
  id: string;
  /** Nur gesetzt, wenn das Feld aufgedeckt (verwendet) ist. */
  name?: string;
  image?: string;
  usedBy?: string;
  /** Vom Host nach Rundenende aufgedeckt (niemand hat es genannt). */
  revealed?: boolean;
}

export type LastEventType = 'correct' | 'wrong' | 'timeout' | 'skip' | 'undo' | 'reveal';

export interface LastEvent {
  seq: number;
  type: LastEventType;
  playerId: string | null;
  fieldId?: string;
  at: number;
}

export interface HistoryEntry {
  seq: number;
  type: 'correct' | 'wrong' | 'skip';
  playerId: string;
  playerName: string;
  fieldId?: string;
  fieldName?: string;
  note?: string;
  at: number;
}

export interface RoundResultRow {
  playerId: string;
  name: string;
  hearts: number;
  maxHearts: number;
  eliminated: boolean;
  /** Gesamtpunkte nach diesem Spiel. */
  points: number;
  /** Punkte, die in diesem Spiel dazukamen. */
  roundPoints: number;
  correct: number;
  rank: number;
}

export interface RoundResult {
  gameIndex: number;
  categoryId: string;
  categoryTitle: string;
  winnerIds: string[];
  rows: RoundResultRow[];
  reason: 'allEliminated' | 'oneLeft' | 'allUsed' | 'host';
}

export interface FinalRow {
  playerId: string;
  name: string;
  roundWins: number;
  heartsTotal: number;
  points: number;
  score: number;
  rank: number;
}

export interface PublicRound {
  gameIndex: number; // 0-basiert
  categoryId: string;
  categoryTitle: string;
  /** Farbschema der Bühne. */
  theme: string;
  assetDir: string;
  fields: PublicField[];
  /** Von Spielern genannte Felder (ohne vom Host aufgedeckte). */
  usedCount: number;
  /** Endbedingung erreicht, Ergebnis aber noch nicht gezeigt (der Host entscheidet, wann). */
  over: RoundResult['reason'] | null;
  turnPlayerId: string | null;
  turnNumber: number;
  lastEvent: LastEvent | null;
  history: HistoryEntry[];
  countdown: CountdownState;
  /** Speedrunde: Countdown läuft automatisch bei jedem Zug. */
  speed: boolean;
  /** Speedrunde: Der Host hat den automatischen Countdown gestartet. */
  speedStarted: boolean;
  /** Doppelte Punkte in diesem Spiel. */
  double: boolean;
  /** Server-Zeit, zu der das Rundenintro (Abdunkeln, "Runde x von y", Kategorie, Felder) endet. */
  introStartedAt: number;
  introEndsAt: number;
}

export interface PublicState {
  code: string;
  phase: Phase;
  paused: boolean;
  players: PublicPlayer[]; // in Spielreihenfolge
  hostName: string;
  hostHasCamera: boolean;
  hostMirrored: boolean;
  hostConnected: boolean;
  /** Spotlight: große Kamera statt Spielbrett. Spieler-ID, 'host' oder null. */
  spotlight: string | null;
  totalGames: number;
  gamesPlayed: number;
  showPoints: boolean;
  round: PublicRound | null;
  lastResult: RoundResult | null;
  finalRows: FinalRow[] | null;
  serverTime: number;
  /** Aktiver Spielmodus der Bühne. 'herz' = Letztes Herz (Standard). */
  mode: 'herz' | 'jeopardy';
  /** Welche Lobby gezeigt wird, solange nichts läuft. */
  lobbyMode: 'herz' | 'jeopardy';
  /** Öffentlicher Jeopardy-Stand (ohne Lösungen), nur im Modus 'jeopardy'. */
  jeopardy: JPublicState | null;
  /** Vom Host angelegte Teams (leer = jeder für sich). */
  teams: Team[];
  /** Teamwertung Letztes Herz (nur mit aktiven Teams, sonst leer). */
  herzTeams: HerzTeamRow[];
}

export interface HostField extends QuizField {
  usedBy?: string;
  usedAt?: number;
  /** Vom Host nach Rundenende aufgedeckt. */
  revealed?: boolean;
}

export interface HostState {
  publicState: PublicState;
  settings: Settings;
  categories: CategorySummary[];
  /** Vollständige Felder der aktuellen Kategorie inkl. Lösungen. */
  roundFields: HostField[] | null;
  canUndo: boolean;
  inviteUrlPath: string;
  streamUrlPath: string;
  results: RoundResult[];
  /** Jeopardy inkl. Lösungen (nur für den Host). */
  jeopardy: JHostState | null;
}

export type HostCommand =
  | { type: 'updateSettings'; settings: Partial<Settings> }
  | { type: 'setHostName'; name: string }
  | { type: 'startGame' }
  | { type: 'startNextGame' }
  | { type: 'endRound' }
  | { type: 'pause'; paused: boolean }
  | { type: 'markCorrect'; fieldId: string }
  | { type: 'markWrong'; note?: string }
  | { type: 'revealField'; fieldId: string }
  | { type: 'revealAll' }
  | { type: 'skipTurn' }
  | { type: 'setTurn'; playerId: string }
  | { type: 'undo' }
  | { type: 'countdownStart' }
  | { type: 'startSpeed' }
  | { type: 'countdownStop' }
  | { type: 'countdownReset' }
  | { type: 'adjustHearts'; playerId: string; delta: number }
  | { type: 'adjustPoints'; playerId: string; delta: number }
  | { type: 'setPoints'; playerId: string; points: number }
  | { type: 'setEliminated'; playerId: string; eliminated: boolean }
  | { type: 'movePlayer'; playerId: string; direction: -1 | 1 }
  | { type: 'shuffleOrder' }
  | { type: 'kickPlayer'; playerId: string }
  | { type: 'resetSession' }
  | { type: 'showFinal' }
  | { type: 'spotlight'; target: string | null }
  | { type: 'setLobbyMode'; mode: 'herz' | 'jeopardy' }
  | { type: 'teamCreate' }
  | { type: 'teamUpdate'; teamId: string; color: number }
  | { type: 'teamDelete'; teamId: string }
  | { type: 'teamAssign'; playerId: string; teamId: string | null }
  | { type: 'teamsRandom'; count: number }
  | { type: 'teamsClear' }
  | JeopardyCommand;

export interface CommandResult {
  ok: boolean;
  error?: string;
}

export interface CreateSessionResponse {
  code: string;
  hostToken: string;
  streamKey: string;
}

export interface JoinResponse {
  playerId: string;
  playerToken: string;
  /** true, wenn ein bestehender (getrennter) Platz übernommen wurde. */
  rejoined?: boolean;
}

export type ClientRole = 'host' | 'player' | 'stream';

export interface RtcSignal {
  from: string;
  to: string;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit | null;
}
