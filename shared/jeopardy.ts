import type { PublicItem } from './items';

// Jeopardy: gemeinsame Typen, Grenzen und Design-Vorlagen für Server und Client.

export const J_LIMITS = {
  minCategories: 1,
  maxCategories: 8,
  minRows: 1,
  maxRows: 8,
  maxTitle: 60,
  maxCategoryTitle: 48,
  maxQuestion: 600,
  maxAnswer: 200,
  maxExtra: 400,
  maxAlt: 8,
  minValue: 1,
  maxValue: 100_000,
  maxBoards: 200,
  /** Byte-Grenzen für hochgeladene Medien. */
  maxImageBytes: 4_000_000,
  maxAudioBytes: 6_000_000,
  maxVideoBytes: 50_000_000,
};

export const DEFAULT_VALUES = [100, 200, 300, 400, 500];

export type MediaKind = 'image' | 'audio' | 'video';

// ---------- Countdown-Felder (Nick und Naives, 22.12.2026) ----------
// Alle dürfen buzzern, während ein Balken in fünf Stufen abläuft. Pro Stufe kommt ein Hinweiswort dazu
// ('words') oder das Bild wird schärfer ('pixel'), und die Punkte sinken.

/** Punkte je Stufe. Der Feldwert auf dem Brett ist hier nur ein Köder und zählt nicht. */
export const CLUE_STEPS = [500, 400, 300, 200, 100];
/** Tempo: Sekunden je Stufe. */
export const CLUE_SECONDS = [5, 8, 12];
export const CLUE_DEFAULT_SECONDS = 8;
export const CLUE_MAX_WORD = 40;
/** Größte erlaubte Länge einer Pixelstufe (kleine Bilddatei als Data-URL). */
export const CLUE_MAX_LEVEL = 60_000;
/** Schärfe eines Pixelbilds als Faktor auf die Klötzchenzahl: 1 = Standard, größer = schärfer. */
export const CLUE_SHARP = { min: 0.5, max: 2.5, step: 0.1, std: 1 };

export type JClueKind = 'words' | 'pixel';

export interface JClue {
  kind: JClueKind;
  /** Hinweiswörter, eins je Stufe (schwer → leicht). */
  words: string[];
  /** Verpixelte Fassungen von image (Data-URLs, grob → fein). Entstehen im Editor, damit das echte Bild vor dem Auflösen nie bei Spielern landet. */
  levels: string[];
  /** Medien-ID, aus der levels berechnet wurde. */
  levelsOf: string | null;
  /** Eingestellte Schärfe (CLUE_SHARP). */
  sharp: number;
  /** Schärfe, mit der levels berechnet wurde. */
  levelsSharp: number;
  /** Seitenverhältnis des Bilds (Breite / Höhe). */
  ratio: number;
  seconds: number;
}

export const CLUE_QUESTION: Record<JClueKind, string> = { words: 'Was wird hier gesucht?', pixel: 'Was ist auf dem Bild zu sehen?' };

export const emptyClue = (kind: JClueKind): JClue => ({ kind, words: CLUE_STEPS.map(() => ''), levels: [], levelsOf: null, sharp: CLUE_SHARP.std, levelsSharp: CLUE_SHARP.std, ratio: 1, seconds: CLUE_DEFAULT_SECONDS });

/** Pixelbild ohne passende Stufen (neu, ausgetauscht, andere Schärfe oder ganze Kategorie umgestellt). */
export const needsLevels = (q: Pick<JQuestion, 'clue' | 'image'>) => q.clue?.kind === 'pixel' && !!q.image && (q.clue.levelsOf !== q.image || q.clue.levelsSharp !== q.clue.sharp || q.clue.levels.length !== CLUE_STEPS.length);

/**
 * Wiedergabe von Ton/Video, vom Host gesteuert. Position zum Zeitpunkt at (Serverzeit) ist pos Sekunden;
 * läuft playing, ist die aktuelle Stelle pos + (jetzt − at). volume 0–1 gilt zusätzlich zum eigenen Regler.
 */
export interface JMediaState {
  playing: boolean;
  seq: number;
  at: number;
  pos: number;
  volume: number;
}
export type JMediaAction = 'play' | 'pause' | 'restart' | { seek: number } | { volume: number };

export interface JMedia {
  id: string;
  kind: MediaKind;
  /** Öffentliche URL (zufällige ID, erst bekannt, wenn die Frage geöffnet wird). */
  url: string;
}

export interface JQuestion {
  id: string;
  value: number;
  question: string;
  answer: string;
  alt: string[];
  explanation?: string;
  hint?: string;
  source?: string;
  image?: string | null;
  video?: string | null;
  audio?: string | null;
  /** Item auf diesem Feld (ID aus shared/items.ts) oder null. */
  item?: string | null;
  /** Luma-Tipp: sichtbar, sobald jemand Luma eingesetzt hat. */
  lumaTip?: string | null;
  /** Countdown-Feld (Hinweiswörter oder Pixelbild), null = normale Frage. */
  clue?: JClue | null;
}

export interface JCategory {
  id: string;
  title: string;
  /** Eigene Farbe der Kategorie-Kopfzeile (Hex) oder null = Board-Design. */
  color: string | null;
  /** Medien-ID eines Bilds/Icons für die Kopfzeile. */
  image: string | null;
  questions: JQuestion[];
}

export interface JDesign {
  preset: string;
  background: string;
  category: string;
  tile: string;
  text: string;
  value: string;
  border: string;
  accent: string;
}

export interface JBoard {
  id: string;
  title: string;
  design: JDesign;
  categories: JCategory[];
  createdAt: number;
  updatedAt: number;
}

export interface JBoardSummary {
  id: string;
  title: string;
  categories: number;
  rows: number;
  complete: boolean;
  missing: number;
  updatedAt: number;
  design: JDesign;
  categoryTitles: string[];
  /** Item-IDs auf diesem Board. */
  items: string[];
}

export interface JResultRecord {
  id: string;
  boardId: string;
  boardTitle: string;
  endedAt: number;
  rows: { name: string; score: number; rank: number }[];
}

// ---------- Design-Vorlagen ----------

export const J_PRESETS: (JDesign & { name: string })[] = [
  { preset: 'buehne', name: 'Bühne', background: '#0b1222', category: '#e4312b', tile: '#1e3360', text: '#ffffff', value: '#f8c537', border: '#2c4a83', accent: '#f8c537' },
  { preset: 'studio', name: 'Studio', background: '#0a1020', category: '#1b3a78', tile: '#16295a', text: '#ffffff', value: '#f8c537', border: '#2a4a8f', accent: '#f8c537' },
  { preset: 'hyrule', name: 'Hyrule', background: '#0b1a12', category: '#2f7d46', tile: '#1d4a30', text: '#f3e4b0', value: '#e8c96a', border: '#2f6b45', accent: '#e8c96a' },
  { preset: 'asphalt', name: 'Asphalt', background: '#101216', category: '#e4312b', tile: '#272c35', text: '#ffffff', value: '#ffffff', border: '#3a414d', accent: '#f8c537' },
  { preset: 'arena', name: 'Arena', background: '#120d0b', category: '#e0601a', tile: '#3a2219', text: '#ffe6d6', value: '#ffb36b', border: '#5a3526', accent: '#ffb36b' },
  { preset: 'konsole', name: 'Konsole', background: '#121417', category: '#55606e', tile: '#2a2f37', text: '#e8ecf1', value: '#e8ecf1', border: '#3d444f', accent: '#46b4ff' },
];

export const DEFAULT_DESIGN: JDesign = (({ name: _n, ...d }) => d)(J_PRESETS[0]);

export const HEX_RE = /^#[0-9a-f]{6}$/i;

// ---------- Vollständigkeit ----------

export interface MissingInfo {
  categoryIndex: number;
  rowIndex: number | null;
  what: string;
}

/** Liefert alle fehlenden Pflichtangaben eines Boards (leer = startbereit). */
export function boardProblems(b: Pick<JBoard, 'title' | 'categories'>): MissingInfo[] {
  const out: MissingInfo[] = [];
  if (!b.title.trim()) out.push({ categoryIndex: -1, rowIndex: null, what: 'Titel des Boards' });
  if (b.categories.length < J_LIMITS.minCategories) out.push({ categoryIndex: -1, rowIndex: null, what: 'Mindestens eine Kategorie' });
  b.categories.forEach((c, ci) => {
    if (!c.title.trim()) out.push({ categoryIndex: ci, rowIndex: null, what: 'Kategoriename' });
    if (c.questions.length === 0) out.push({ categoryIndex: ci, rowIndex: null, what: 'Fragen' });
    c.questions.forEach((q, ri) => {
      const miss = questionMissing(q);
      if (miss.length) out.push({ categoryIndex: ci, rowIndex: ri, what: miss.join(', ') });
    });
  });
  return out;
}

export function questionMissing(q: Pick<JQuestion, 'question' | 'answer' | 'value' | 'image' | 'video' | 'audio' | 'clue'>): string[] {
  const miss: string[] = [];
  // Eine Frage darf auch nur aus einem Bild/Ton/Video bestehen (z. B. "Wer ist das?" steht dann im Text) –
  // ein Fragetext ist trotzdem Pflicht, damit der Stream nie eine leere Karte zeigt.
  // Countdown-Felder haben einen Standardtext.
  if (!q.question.trim() && !q.clue) miss.push('Fragetext');
  if (q.clue?.kind === 'words') {
    const n = CLUE_STEPS.filter((_, i) => !q.clue!.words[i]?.trim()).length;
    if (n) miss.push(n === 1 ? '1 Hinweis' : `${n} Hinweise`);
  }
  if (q.clue?.kind === 'pixel') {
    if (!q.image) miss.push('Bild');
    else if (needsLevels(q)) miss.push('Pixelstufen');
  }
  if (!q.answer.trim()) miss.push('Antwort');
  if (!Number.isInteger(q.value) || q.value < J_LIMITS.minValue || q.value > J_LIMITS.maxValue) miss.push('Punktwert');
  return miss;
}

// ---------- Laufendes Spiel: öffentliche Sicht ----------

export type JPhase = 'board' | 'question' | 'final';

export interface JPublicTile {
  value: number;
  /** Feld bereits gespielt. */
  played: boolean;
  /** Wer die Punkte bekommen hat (bei gespielten Feldern). */
  wonBy?: string | null;
  /** Item, das an diesem (gespielten) Feld aus dem Spiel geflogen ist (ausgegraut angezeigt). */
  dropped?: string | null;
  /** Gespieltes Feld, auf dem ein Item lag (ausgegraute Itembox, ohne zu verraten welches). */
  hadItem?: boolean;
  /** Luma-Feld (nur sichtbar, wenn Luma eingesetzt wurde). */
  luma?: boolean;
}

export interface JPublicCategory {
  title: string;
  color: string | null;
  image: string | null;
  tiles: JPublicTile[];
}

export interface JJudgement {
  seq: number;
  playerId: string;
  correct: boolean;
  delta: number;
}

export interface JPublicQuestion {
  categoryIndex: number;
  rowIndex: number;
  categoryTitle: string;
  value: number;
  question: string;
  hint: string | null;
  image: JMedia | null;
  video: JMedia | null;
  audio: JMedia | null;
  /** Erst nach dem Aufdecken gesetzt. */
  answer: string | null;
  explanation: string | null;
  source: string | null;
  revealed: boolean;
  /** Frage ist abgeschlossen (richtig beantwortet oder aufgedeckt). */
  resolved: boolean;
  openedAt: number;
  /** Ton/Video: Host steuert für alle. */
  media: JMediaState;
  /** Host zeigt gerade das Brett statt der Frage. */
  peek: boolean;
  /** Auf diesem Feld liegt ein Item (welches, bleibt geheim). */
  hasItem: boolean;
  /** Wer diese Frage beantwortet (Wählender oder per Boo-Hoo Beschenkter). */
  ownerId: string | null;
  /** Wirkungen von Items auf diese Frage. */
  mods: JQuestionMods;
  /** Countdown für die Antwort (Host-Timer oder Tintenmine). */
  timer: JTimer | null;
  /** Tipp eines Luma-Felds (nur wenn Luma eingesetzt wurde). */
  lumaTip: string | null;
  /** Countdown-Feld: Stand des Balkens und nur die schon erreichten Hinweise. */
  clue: JPublicClue | null;
}

export interface JPublicClue {
  kind: JClueKind;
  /** Punkte je Stufe (im Doppelte-Punkte-Board verdoppelt). */
  steps: number[];
  stepMs: number;
  /** Aktuelle Stufe (0–4) laut Server. */
  phase: number;
  /** Abgelaufene Zeit zum Zeitpunkt at (Serverzeit); läuft running, kommt jetzt − at dazu. */
  elapsed: number;
  at: number;
  running: boolean;
  started: boolean;
  /** Balken ist leer. */
  done: boolean;
  /** Nummern (0–4) der Hinweise, die der Host gezeigt hat, in dieser Reihenfolge. Pixelbild: höchstens die aktuelle Stufe. */
  shown: number[];
  /** Gezeigte Hinweiswörter, passend zu shown (nach dem Auflösen alle). */
  words: string[];
  /** Verpixeltes Bild der gezeigten Stufe. */
  pixel: string | null;
  ratio: number;
}

export interface JQuestionMods {
  /** Bowser-Feld: halbe Punkte (Gewinn und Abzug). */
  half: boolean;
  /** Doppelkirsche: doppelter Gewinn. */
  cherry: boolean;
  /** Superstern: kein Abzug. */
  star: boolean;
  /** 1-UP eingesetzt / schon verbraucht (erster Fehlversuch). */
  oneUp: boolean;
  oneUpSpent: boolean;
  /** Tintenmine lag auf dem Feld. */
  mine: boolean;
  /** Der Kettenhund hat das Feld ausgesucht. */
  chomp: boolean;
  /** Boo-Hoo: von wem die Frage weitergegeben wurde. */
  booFrom: string | null;
}

export interface JTimer {
  durationMs: number;
  /** Serverzeit, zu der die Zeit abläuft. */
  endsAt: number;
  ink: boolean;
}

/** Jemand setzt ein Item ein (alle sehen es kurz). */
export interface JItemUse {
  seq: number;
  playerId: string;
  itemId: string;
  /** Ziel, falls öffentlich (bei Bowser und Kettenhund geheim). */
  targetId: string | null;
}

/** Kettenhund-Lauf: zwei Felder abklappern, dann das gewählte anbeißen. */
export interface JChompRun {
  seq: number;
  targetId: string;
  path: [number, number][];
  ci: number;
  ri: number;
  at: number;
}

export interface JPublicState {
  boardTitle: string;
  design: JDesign;
  phase: JPhase;
  categories: JPublicCategory[];
  rows: number;
  playedCount: number;
  totalCount: number;
  question: JPublicQuestion | null;
  buzzer: 'locked' | 'open';
  /** Spieler mit Antwortrecht (erster gültiger Buzzer oder vom Host vergeben). */
  answeringId: string | null;
  /** Wie das Antwortrecht zustande kam. */
  answeringBy: 'buzzer' | 'host' | 'turn' | null;
  /** Wer reihum als Nächstes ein Feld wählt. */
  turnId: string | null;
  /** Wer die offene Frage gewählt hat (antwortet zuerst ohne Buzzer). */
  chooserId: string | null;
  /** Nach einer Falschantwort: andere buzzern für die halben Punkte. */
  steal: boolean;
  /** Halbe Punkte der offenen Frage (für die Anzeige beim Klauen). */
  stealValue: number | null;
  /** Spieler, die bei dieser Frage schon falsch lagen (für den Buzzer gesperrt). */
  lockedOut: string[];
  /** Buzzer-Eingänge in Server-Reihenfolge seit der letzten Freigabe. */
  buzzOrder: string[];
  /** Zählt jede Freigabe hoch, damit Clients ihren lokalen Buzzer-Zustand zurücksetzen können. */
  buzzerRound: number;
  scores: Record<string, number>;
  lastJudgement: JJudgement | null;
  paused: boolean;
  /** Ergebnis bei phase = final. */
  final: JFinalRow[] | null;
  gameSeq: number;
  /** Laufende Board-Runde (1 = erstes Board). Punkte werden über Runden hinweg addiert. */
  round: number;
  /** Punktwerte des aktuellen Boards sind verdoppelt. */
  double: boolean;
  /** Die Items dieses Spiels (für das Dropdown-Menü). Wo sie liegen, bleibt geheim. */
  items: PublicItem[];
  /** Wer gerade ein Item hat (welches, sieht nur die Person selbst). */
  itemHolders: string[];
  /** Wer gerade entscheidet: altes Item behalten oder tauschen. */
  itemOffer: string | null;
  /** Letztes Item-Ereignis (für Animationen). */
  itemEvent: JItemEvent | null;
  /** Letzter Item-Einsatz. */
  itemUse: JItemUse | null;
  /** Vom Blitz getroffen (nächste falsche Antwort doppelt, keine Items). */
  paralyzed: string[];
  /** Luma wurde eingesetzt: Tipp-Felder sind markiert. */
  luma: boolean;
  /** Jemand nutzt gerade das Auge der Wahrheit (welches Feld, sieht nur die Person und der Stream). */
  lensBy: string | null;
  /** Das Auge zeigt gerade eine Frage (nur Person + Streamview sehen welche, alle anderen nur den lila Schimmer). */
  lensShown: boolean;
  chompRun: JChompRun | null;
}

/** Nur für Host und Streamview: wo Minen liegen und was das Auge der Wahrheit zeigt. */
export interface JStreamState {
  mines: { ci: number; ri: number; by: string }[];
  lens: JLensView | null;
  /** Wer welche ausstehenden Wirkungen trägt (Bowser, Kettenhund, Kirsche, Stern). */
  pending: Record<string, string[]>;
}

export interface JLensView {
  playerId: string;
  ci: number;
  ri: number;
  categoryTitle: string;
  value: number;
  question: string;
  /** Countdown-Feld: der erste Hinweis bzw. die gröbste Pixelstufe. */
  clue: { kind: JClueKind; word: string | null; pixel: string | null; ratio: number } | null;
}

export interface JItemEvent {
  seq: number;
  /** gain = jemand hat ein Item bekommen, drop = ein Item fliegt aus dem Spiel. */
  kind: 'gain' | 'drop';
  playerId: string | null;
  ci: number;
  ri: number;
  /** Nur bei drop: welches Item rausfliegt (das sehen alle). */
  itemId: string | null;
}

/** Nur für eine Person: das eigene Item und ein offenes Tauschangebot. */
export interface JPrivateState {
  held: string | null;
  offer: { itemId: string; oldItemId: string } | null;
  /** Eigene Tintenminen. */
  mines: { ci: number; ri: number }[];
  /** Was das eigene Auge der Wahrheit zeigt. */
  lens: JLensView | null;
  /** Zählt hoch, wenn man selbst ein neues Item bekommt (für die Vorstellung). */
  gainSeq: number;
}

export interface JFinalRow {
  playerId: string;
  name: string;
  score: number;
  rank: number;
}

export interface JHistoryEntry {
  seq: number;
  at: number;
  text: string;
  kind: 'correct' | 'wrong' | 'reveal' | 'skip' | 'adjust' | 'grant' | 'info';
}

/** Zusätzliche Host-Informationen (inkl. Lösungen). */
export interface JHostState {
  boardId: string;
  firstBoardId: string;
  board: JBoard;
  canUndo: boolean;
  history: JHistoryEntry[];
  /** Feldstatus: 'open' | 'played' je [Kategorie][Zeile]. */
  played: boolean[][];
  /** Wer welches Item hat. */
  held: Record<string, string>;
  /** Offenes Tauschangebot. */
  offer: { playerId: string; itemId: string } | null;
  /** Vorgesehenes Doppelte-Punkte-Board (beim Start gewählt). */
  plannedBoardId: string | null;
  stream: JStreamState;
}

/** Countdown-Feld: Balken starten/fortsetzen, anhalten oder einen Hinweis (0–4) zeigen bzw. wieder verbergen. */
export type JClueAction = 'run' | 'pause' | { hint: number };

export type JeopardyCommand =
  | { type: 'jStart'; boardId: string; adminKey: string; doubleBoardId?: string | null }
  | { type: 'jItemChoice'; swap: boolean }
  | { type: 'jTimer'; seconds: number | null }
  | { type: 'jLens'; categoryIndex: number; rowIndex: number }
  | { type: 'jLensClose' }
  | { type: 'jOpen'; categoryIndex: number; rowIndex: number }
  | { type: 'jBuzzer'; open: boolean }
  | { type: 'jClue'; action: JClueAction }
  | { type: 'jGrant'; playerId: string | null }
  | { type: 'jTurn'; playerId: string }
  | { type: 'jJudge'; correct: boolean }
  | { type: 'jReveal' }
  | { type: 'jClose' }
  | { type: 'jSkip' }
  | { type: 'jMedia'; action: JMediaAction }
  | { type: 'jPeek'; board: boolean }
  | { type: 'jAdjust'; playerId: string; delta: number }
  | { type: 'jSetScore'; playerId: string; score: number }
  | { type: 'jResetScores' }
  | { type: 'jUndo' }
  | { type: 'jPause'; paused: boolean }
  | { type: 'jEnd' }
  | { type: 'jNextBoard'; boardId: string; adminKey: string; double: boolean }
  | { type: 'jRestart' }
  | { type: 'jExit' };
