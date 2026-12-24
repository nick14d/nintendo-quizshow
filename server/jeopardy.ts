/**
 * Jeopardy-Engine: Spielstand einer laufenden Jeopardy-Runde, ohne Netzwerk.
 * Der Server hält pro Session höchstens eine Instanz. Das Board ist eine eingefrorene Kopie der Vorlage.
 * Alle Methoden liefern bei ungültigen Aktionen einen Fehlertext statt zu werfen.
 */
import type { JBoard, JChompRun, JFinalRow, JHistoryEntry, JHostState, JItemEvent, JItemUse, JJudgement, JLensView, JMediaState, JPhase, JPrivateState, JPublicClue, JPublicState, JQuestion, JQuestionMods, JStreamState, JTimer } from '../shared/jeopardy';
import { CLUE_QUESTION, CLUE_STEPS } from '../shared/jeopardy';
import { INK_SECONDS, TIMER_OPTIONS, boardItems, itemDef, resolveItem, type PublicItem } from '../shared/items';
import { mediaRef } from './jeopardyBoards';

export interface JGameOptions {
  /** Item-ID → Anzeige (Name, Beschreibung, Bild). Ohne: nur die ID. */
  resolveItem?: (id: string) => PublicItem | null;
  /** Beim Start vorgesehenes Doppelte-Punkte-Board (seine Items stehen schon im Dropdown). */
  plannedBoard?: JBoard | null;
}

export interface JPlayerRef {
  id: string;
  name: string;
  /** Team (Teamspiel): Teamkollegen klauen nicht nach einer Falschantwort des eigenen Teams. */
  teamId?: string | null;
}

interface Current {
  ci: number;
  ri: number;
  revealed: boolean;
  resolved: boolean;
  /** Mindestens eine Bewertung fand statt (dann gilt das Feld beim Schließen als gespielt). */
  judged: boolean;
  openedAt: number;
  /** Abspielstand von Ton/Video (vom Host gesteuert, alle Ansichten folgen). */
  media: JMediaState;
  /** Host zeigt vorübergehend das Brett statt der Frage. */
  peek: boolean;
  /** Wer die Frage beantwortet (Wählender oder per Boo-Hoo Beschenkter). */
  owner: string | null;
  mods: JQuestionMods;
  timer: JTimer | null;
  /** Countdown-Feld: Stand des Balkens (null = normale Frage). */
  clue: ClueRun | null;
}

/** elapsed = abgelaufene ms zum Zeitpunkt at; läuft running, kommt jetzt − at dazu. */
interface ClueRun {
  elapsed: number;
  at: number;
  running: boolean;
  /** Buzzer war mindestens einmal frei. */
  started: boolean;
  stepMs: number;
  /** Vom Host gezeigte Hinweise bzw. die gezeigte Pixelstufe. */
  shown: number[];
}

/** Ausstehende Wirkungen je Spieler. */
interface Effects {
  /** Bowser-Feld: nächste eigene Frage halbe Punkte. */
  bowser: string[];
  /** Kettenhund: nächster Zug zufälliges Feld. */
  chomp: string[];
  cherry: string[];
  star: string[];
  /** Blitz: nächste falsche Antwort doppelter Abzug, keine Items. */
  paralyzed: string[];
}

/** Faktor für den Abzug bei falscher Antwort des Wählenden (Nick: immer die Hälfte des Feldwerts). */
export const WRONG_FACTOR = 0.5;
/** Dauer der Kettenhund-Animation, bevor die Frage für alle erscheint (ms). */
export const CHOMP_MS = 6200;
const CHOMP_WAIT = 'Der Kettenhund läuft noch. Warte kurz, bis das Feld für alle offen ist.';

interface PlayState {
  phase: JPhase;
  /** null = offen, sonst gespielt (wonBy = Spieler-ID oder null). */
  played: ({ wonBy: string | null } | null)[][];
  current: Current | null;
  buzzer: 'locked' | 'open';
  buzzerRound: number;
  buzzOrder: string[];
  answeringId: string | null;
  answeringBy: 'buzzer' | 'host' | 'turn' | null;
  lockedOut: string[];
  /** Wer reihum als Nächstes ein Feld wählt (Spieler-ID). */
  turnId: string | null;
  /** Wer die offene Frage gewählt hat und zuerst antworten darf. */
  chooserId: string | null;
  /** Nach einer Falschantwort dürfen die anderen für die halben Punkte buzzern. */
  steal: boolean;
  scores: Record<string, number>;
  lastJudgement: JJudgement | null;
  final: JFinalRow[] | null;
  historyLen: number;
  /** Spieler-ID → Item-ID (jeder hat höchstens eins). */
  held: Record<string, string>;
  /** Item, das an einem gespielten Feld aus dem Spiel geflogen ist. */
  dropped: (string | null)[][];
  /** Item wurde an diesem Feld schon vergeben oder ist rausgeflogen. */
  itemDone: boolean[][];
  /** Richtige Antwort auf ein Item-Feld, die Person hat aber schon ein Item: behalten oder tauschen? */
  offer: { playerId: string; itemId: string; ci: number; ri: number } | null;
  itemEvent: JItemEvent | null;
  /** Je Spieler: Zähler, wenn er ein neues Item bekommt. */
  gainSeq: Record<string, number>;
  fx: Effects;
  luma: boolean;
  /** Tintenminen: wer sie gelegt hat, je Feld. */
  mines: (string | null)[][];
  /** Auge der Wahrheit: Spieler und (sobald der Host es zeigt) Feld. */
  lens: { playerId: string; ci: number | null; ri: number | null } | null;
  itemUse: JItemUse | null;
  chompRun: JChompRun | null;
}

const MAX_UNDO = 100;

/** Welches Board gerade gespielt wird. Wechselt bei "Nächstes Board"; die Punkte bleiben. */
interface BoardStage {
  playedItemIds: string[];
  plannedItemIds: string[];
  board: JBoard;
  boardId: string;
  /** 1 = erstes Board, 2 = zweites … */
  round: number;
  /** Punktwerte dieses Boards sind verdoppelt. */
  double: boolean;
}

export class JeopardyGame {
  boardId: string;
  board: JBoard;
  /** Board, mit dem das Spiel begonnen hat (für "Neues Spiel"). */
  readonly firstBoardId: string;
  round = 1;
  double = false;
  private s: PlayState;
  paused = false;
  history: JHistoryEntry[] = [];
  private undoStack: (PlayState & { stage?: BoardStage })[] = [];
  private seq = 0;
  /** Zählt Starts in dieser Session (für Animationen beim Neustart). */
  gameSeq: number;
  now: () => number = () => Date.now();

  /** Items aller bisher gespielten Boards dieses Spiels. */
  private playedItemIds: string[];
  /** Vorgesehenes zweites Board (nur für Dropdown und Host). */
  plannedBoardId: string | null;
  private plannedItemIds: string[];
  private resolveItem: (id: string) => PublicItem | null;

  constructor(board: JBoard, private players: () => JPlayerRef[], gameSeq = 1, opts: JGameOptions = {}) {
    this.boardId = board.id;
    this.firstBoardId = board.id;
    this.board = structuredClone(board);
    this.gameSeq = gameSeq;
    this.resolveItem = opts.resolveItem ?? ((id) => resolveItem(id, undefined, (f) => f));
    this.playedItemIds = boardItems(this.board);
    this.plannedBoardId = opts.plannedBoard?.id ?? null;
    this.plannedItemIds = opts.plannedBoard ? boardItems(opts.plannedBoard) : [];
    this.s = this.fresh();
  }

  /** Items, die in diesem Spiel vorkommen (gespielte Boards + vorgesehenes Doppelte-Punkte-Board). */
  gameItemIds(): string[] {
    return [...new Set([...this.playedItemIds, ...this.plannedItemIds])];
  }

  /** Items der bisher gespielten Boards (zum Prüfen beim Board-Wechsel). */
  usedItemIds(): string[] {
    return [...this.playedItemIds];
  }

  private fresh(): PlayState {
    return {
      phase: 'board',
      played: this.board.categories.map((c) => c.questions.map(() => null)),
      current: null,
      buzzer: 'locked',
      buzzerRound: 0,
      buzzOrder: [],
      answeringId: null,
      answeringBy: null,
      lockedOut: [],
      turnId: this.players()[0]?.id ?? null,
      chooserId: null,
      steal: false,
      scores: {},
      lastJudgement: null,
      final: null,
      historyLen: 0,
      held: {},
      dropped: this.board.categories.map((c) => c.questions.map(() => null)),
      itemDone: this.board.categories.map((c) => c.questions.map(() => false)),
      offer: null,
      itemEvent: null,
      gainSeq: {},
      fx: { bowser: [], chomp: [], cherry: [], star: [], paralyzed: [] },
      luma: false,
      mines: this.board.categories.map((c) => c.questions.map(() => null)),
      lens: null,
      itemUse: null,
      chompRun: null,
    };
  }

  get phase() {
    return this.s.phase;
  }

  private name(id: string | null) {
    return this.players().find((p) => p.id === id)?.name ?? 'Unbekannt';
  }

  private teamOf(id: string | null) {
    return this.players().find((p) => p.id === id)?.teamId ?? null;
  }

  /**
   * Wem Zug, Items und Wirkungen gehören: im Teamspiel dem ganzen Team (Nick 18.12.), sonst der Person.
   * Teams sind während eines Jeopardy-Spiels gesperrt, die Zuordnung bleibt also stabil.
   */
  private unit(id: string | null): string {
    if (!id) return '';
    const t = this.teamOf(id);
    return t ? `team:${t}` : id;
  }

  private sameUnit(a: string | null, b: string | null) {
    return !!a && !!b && this.unit(a) === this.unit(b);
  }

  /** Alle Spieler, deren Einheit (Team oder Person) zu diesem Schlüssel gehört. */
  private membersOf(key: string): string[] {
    return this.players().filter((p) => this.unit(p.id) === key).map((p) => p.id);
  }

  /** Gesperrt für diese Frage: schon falsch geantwortet, oder ein Teamkollege hat es (Team antwortet nur einmal). */
  private isLockedOut(id: string) {
    if (this.s.lockedOut.includes(id)) return true;
    const t = this.teamOf(id);
    return !!t && this.s.lockedOut.some((o) => this.teamOf(o) === t);
  }

  private log(kind: JHistoryEntry['kind'], text: string) {
    this.history.push({ seq: ++this.seq, at: this.now(), kind, text });
    if (this.history.length > 200) this.history = this.history.slice(-200);
    this.s.historyLen = this.history.length;
  }

  private pushUndo(withStage = false) {
    const snap: PlayState & { stage?: BoardStage } = structuredClone({ ...this.s, historyLen: this.history.length });
    // Nach dem Rückgängigmachen steht der Balken genau dort, wo er jetzt ist
    if (snap.current?.clue) snap.current.clue = this.frozen(snap.current.clue);
    // Das Board selbst wird nie verändert: eine Referenz reicht für das Rückgängigmachen eines Board-Wechsels.
    if (withStage) snap.stage = { playedItemIds: this.playedItemIds, plannedItemIds: this.plannedItemIds, board: this.board, boardId: this.boardId, round: this.round, double: this.double };
    this.undoStack.push(snap);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  undo(): string | null {
    const popped = this.undoStack.pop();
    if (!popped) return 'Nichts zum Rückgängigmachen.';
    const { stage, ...snap } = popped;
    if (stage) {
      this.board = stage.board;
      this.boardId = stage.boardId;
      this.round = stage.round;
      this.double = stage.double;
      this.playedItemIds = stage.playedItemIds;
      this.plannedItemIds = stage.plannedItemIds;
      this.gameSeq++;
    }
    this.history = this.history.slice(0, snap.historyLen);
    this.s = snap;
    // Buzzer nach dem Rückgängigmachen nie offen lassen: sonst gewinnt ein alter Klick
    this.s.buzzer = 'locked';
    this.log('info', 'Letzte Aktion rückgängig gemacht');
    this.s.historyLen = this.history.length;
    return null;
  }

  /** Wer gerade am Zug ist. Ist der gespeicherte Spieler weg, geht der Zug an den Ersten. */
  private turnPlayer(): string | null {
    const ps = this.players();
    if (this.s.turnId && ps.some((p) => p.id === this.s.turnId)) return this.s.turnId;
    return ps[0]?.id ?? null;
  }

  /**
   * Reihum weiter: der Spieler nach dem, der die Frage gewählt hat. Im Teamspiel kommt immer das
   * nächste Team dran (Teammitglieder werden übersprungen, auch bei ungleich großen Teams).
   */
  private advanceTurn(from: string | null) {
    const ps = this.players();
    if (!ps.length) return void (this.s.turnId = null);
    const i = ps.findIndex((p) => p.id === from);
    for (let k = 1; k <= ps.length; k++) {
      const next = ps[(i + k + ps.length) % ps.length];
      if (i < 0 || !this.sameUnit(next.id, from)) return void (this.s.turnId = next.id);
    }
    this.s.turnId = ps[(i + 1) % ps.length].id;
  }

  // ---------- Countdown-Felder ----------

  private clueElapsed(c: ClueRun) {
    const total = c.stepMs * CLUE_STEPS.length;
    return Math.min(total, c.elapsed + (c.running ? Math.max(0, this.now() - c.at) : 0));
  }

  private frozen(c: ClueRun): ClueRun {
    return { ...c, elapsed: this.clueElapsed(c), at: this.now(), running: false };
  }

  private freezeClue(cur: Current) {
    if (cur.clue) cur.clue = this.frozen(cur.clue);
  }

  private clueDone(c: ClueRun) {
    return this.clueElapsed(c) >= c.stepMs * CLUE_STEPS.length;
  }

  private cluePhase(c: ClueRun) {
    return Math.min(CLUE_STEPS.length - 1, Math.floor(this.clueElapsed(c) / c.stepMs));
  }

  private clueSteps() {
    return CLUE_STEPS.map((v) => (this.double ? v * 2 : v));
  }

  /** Alle, die noch dürfen, können buzzern. Der Balken bleibt, wie er ist: Den steuert nur der Host. */
  private openClueBuzzer(c: ClueRun) {
    this.s.buzzer = 'open';
    this.s.buzzerRound++;
    this.s.buzzOrder = [];
    this.s.answeringId = null;
    this.s.answeringBy = null;
    c.started = true;
  }

  /** Host steuert ein Countdown-Feld: Balken starten, anhalten, fortsetzen und Hinweise zeigen. */
  clueControl(action: unknown): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    const c = cur.clue;
    if (!c) return 'Das ist kein Countdown-Feld.';
    if (cur.resolved) return 'Die Frage ist schon abgeschlossen.';
    if (action === 'pause') {
      this.freezeClue(cur);
      return null;
    }
    if (this.chompRunning(cur)) return CHOMP_WAIT;
    if (action === 'run') {
      if (this.paused) return 'Das Spiel ist pausiert.';
      if (this.s.answeringId) return 'Bewerte zuerst die Antwort.';
      if (this.clueDone(c)) return 'Der Balken ist schon leer.';
      cur.peek = false;
      if (this.s.buzzer !== 'open') this.openClueBuzzer(c);
      cur.clue = { ...this.frozen(c), running: true };
      return null;
    }
    const i = (action as { hint?: unknown } | null)?.hint;
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= CLUE_STEPS.length) return 'Ungültige Aktion.';
    // Noch einmal derselbe Hinweis = wieder verbergen (verklickt). Beim Pixelbild ist immer nur eine Stufe zu sehen.
    if (c.shown.includes(i)) c.shown = c.shown.filter((x) => x !== i);
    else c.shown = this.q(cur.ci, cur.ri)!.clue!.kind === 'pixel' ? [i] : [...c.shown, i];
    return null;
  }

  private chompRunning(cur: Current) {
    return cur.mods.chomp && this.now() < cur.openedAt + CHOMP_MS;
  }

  /** Wann der Server als Nächstes die Punkte senken (oder den Balken beenden) muss. */
  clueNextAt(): number | null {
    const c = this.s.current?.clue;
    if (!c?.running) return null;
    return c.at - c.elapsed + (Math.floor(this.clueElapsed(c) / c.stepMs) + 1) * c.stepMs;
  }

  /** Zum fälligen Zeitpunkt: true = neuer Stand für alle. Ist der Balken leer, schließt der Buzzer. */
  tickClue(dueAt: number): boolean {
    const cur = this.s.current;
    if (!cur?.clue?.running || this.now() < dueAt) return false;
    if (this.clueDone(cur.clue)) {
      this.freezeClue(cur);
      this.s.buzzer = 'locked';
      this.log('info', 'Countdown abgelaufen');
    }
    return true;
  }

  /** Punkte für die aktuelle Antwort: voll für den Wählenden, halb beim Klauen. */
  private valueNow(base: number) {
    return this.s.steal ? Math.round(base / 2) : base;
  }

  /** Host legt fest, wer als Nächstes wählt. */
  setTurn(playerId: unknown): string | null {
    if (this.s.phase === 'final') return 'Das Spiel ist beendet.';
    if (typeof playerId !== 'string' || !this.players().some((p) => p.id === playerId)) return 'Spieler nicht gefunden.';
    this.pushUndo();
    this.s.turnId = playerId;
    this.log('info', `${this.name(playerId)} ist am Zug`);
    this.checkChomp();
    return null;
  }

  private q(ci: number, ri: number) {
    return this.board.categories[ci]?.questions[ri];
  }

  private requireQuestion(): Current | string {
    if (this.s.phase !== 'question' || !this.s.current) return 'Es ist keine Frage geöffnet.';
    return this.s.current;
  }

  // ---------- Ablauf ----------

  open(ci: unknown, ri: unknown, viaChomp = false): string | null {
    if (this.s.phase === 'final') return 'Das Spiel ist beendet.';
    if (this.s.phase === 'question') return 'Es ist schon eine Frage geöffnet. Bitte zuerst schließen.';
    if (!Number.isInteger(ci) || !Number.isInteger(ri)) return 'Ungültiges Feld.';
    const q = this.q(ci as number, ri as number);
    if (!q) return 'Ungültiges Feld.';
    if (this.s.played[ci as number][ri as number]) return 'Diese Frage wurde schon gespielt.';
    if (!viaChomp) this.pushUndo();
    // Wer am Zug ist, hat die Frage gewählt und antwortet zuerst, ohne zu buzzern.
    const chooser = this.turnPlayer();
    const take = (list: string[]) => {
      const i = chooser ? list.indexOf(this.unit(chooser)) : -1;
      if (i < 0) return false;
      list.splice(i, 1);
      return true;
    };
    const fx = this.s.fx;
    const mine = !!this.s.mines[ci as number][ri as number];
    this.s.mines[ci as number][ri as number] = null;
    const now = this.now();
    // Countdown-Feld: gehört niemandem, alle dürfen buzzern. Bowser, Doppelkirsche und Superstern
    // bleiben deshalb aufgehoben und gelten für die nächste normale Frage der Person.
    const isClue = !!q.clue;
    this.s.current = {
      ci: ci as number,
      ri: ri as number,
      revealed: false,
      resolved: false,
      judged: false,
      openedAt: now,
      media: { playing: false, seq: 0, at: 0, pos: 0, volume: 1 },
      peek: false,
      owner: isClue ? null : chooser,
      mods: { half: !isClue && take(fx.bowser), cherry: !isClue && take(fx.cherry), star: !isClue && take(fx.star), oneUp: false, oneUpSpent: false, mine, chomp: viaChomp, booFrom: null },
      // Die Mine-Zeit läuft erst, wenn die Frage für alle sichtbar ist (beim Kettenhund nach der Animation)
      // Auf einem Countdown-Feld läuft bei einer Mine stattdessen der ganze Balken in dieser Zeit ab
      timer: mine && !isClue ? { durationMs: INK_SECONDS * 1000, endsAt: now + (viaChomp ? CHOMP_MS : 0) + INK_SECONDS * 1000, ink: true } : null,
      clue: q.clue ? { elapsed: 0, at: now, running: false, started: false, shown: [], stepMs: ((mine ? INK_SECONDS : q.clue.seconds * CLUE_STEPS.length) * 1000) / CLUE_STEPS.length } : null,
    };
    this.s.phase = 'question';
    this.s.lens = null;
    this.resetBuzz();
    this.s.lockedOut = [];
    this.s.lastJudgement = null;
    this.s.steal = false;
    this.s.chooserId = chooser;
    if (chooser && !isClue) {
      this.s.answeringId = chooser;
      this.s.answeringBy = 'turn';
    }
    this.log('info', `${chooser ? `${this.name(chooser)} wählt ` : ''}${this.board.categories[ci as number].title} · ${q.value}`);
    return null;
  }

  private resetBuzz() {
    this.s.buzzer = 'locked';
    this.s.buzzOrder = [];
    this.s.answeringId = null;
    this.s.answeringBy = null;
  }

  setBuzzer(open: boolean): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    if (open) {
      if (cur.resolved) return 'Die Frage ist schon abgeschlossen.';
      if (this.paused) return 'Das Spiel ist pausiert.';
      if (cur.clue) {
        // Countdown-Feld: Es gelten die Punkte, bei denen der Balken gerade steht (ist er leer, die letzten)
        if (this.chompRunning(cur)) return CHOMP_WAIT;
        cur.peek = false;
        this.openClueBuzzer(cur.clue);
        return null;
      }
      this.s.buzzer = 'open';
      this.s.buzzerRound++;
      this.s.buzzOrder = [];
      this.s.answeringId = null;
      this.s.answeringBy = null;
    } else {
      this.freezeClue(cur);
      this.s.buzzer = 'locked';
    }
    return null;
  }

  /**
   * Buzzer eines Teilnehmers. Der Server entscheidet: Wer hier zuerst ankommt, bekommt das Antwortrecht;
   * danach ist der Buzzer sofort gesperrt. Gesperrt sind auch alle, die bei dieser Frage schon falsch lagen.
   */
  buzz(playerId: string): { ok: boolean; first?: boolean; error?: string } {
    if (this.s.phase !== 'question' || !this.s.current) return { ok: false, error: 'Keine Frage offen.' };
    if (this.paused) return { ok: false, error: 'Pause.' };
    if (!this.players().some((p) => p.id === playerId)) return { ok: false, error: 'Unbekannter Spieler.' };
    if (this.s.lockedOut.includes(playerId)) return { ok: false, error: 'Du hast bei dieser Frage schon geantwortet.' };
    if (this.isLockedOut(playerId)) return { ok: false, error: 'Dein Team hat bei dieser Frage schon geantwortet.' };
    if (this.s.buzzer !== 'open') return { ok: false, error: this.s.answeringId ? 'Zu spät.' : 'Buzzer ist gesperrt.' };
    if (this.s.buzzOrder.includes(playerId)) return { ok: false, error: 'Schon gebuzzert.' };
    const clue = this.s.current.clue;
    if (clue?.running && this.clueDone(clue)) return { ok: false, error: 'Zeit abgelaufen.' };
    this.freezeClue(this.s.current);
    this.s.buzzOrder.push(playerId);
    this.s.answeringId = playerId;
    this.s.answeringBy = 'buzzer';
    this.s.buzzer = 'locked';
    this.log('grant', `${this.name(playerId)} buzzert`);
    return { ok: true, first: true };
  }

  /** Antwortrecht von Hand vergeben (auch an gesperrte Spieler) oder entziehen (null). */
  grant(playerId: unknown): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    if (cur.resolved) return 'Die Frage ist schon abgeschlossen.';
    if (playerId === null) {
      this.s.answeringId = null;
      this.s.answeringBy = null;
      return null;
    }
    if (typeof playerId !== 'string' || !this.players().some((p) => p.id === playerId)) return 'Spieler nicht gefunden.';
    this.freezeClue(cur);
    this.s.buzzer = 'locked';
    this.s.answeringId = playerId;
    this.s.answeringBy = 'host';
    this.log('grant', `${this.name(playerId)} hat das Antwortrecht`);
    return null;
  }

  judge(correct: boolean): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    if (cur.resolved) return 'Die Frage ist schon abgeschlossen.';
    const pid = this.s.answeringId;
    if (!pid) return 'Niemand hat gerade das Antwortrecht.';
    const q = this.q(cur.ci, cur.ri)!;
    this.pushUndo();
    // Countdown-Feld: Es zählt die Stufe, bei der gebuzzert wurde, nicht der Feldwert
    const base = cur.clue ? this.clueSteps()[this.cluePhase(cur.clue)] : this.valueNow(q.value);
    let gain = base;
    // Klauen: Gewinn und Abzug je die Hälfte; eigene Frage: voller Gewinn, halber Abzug
    let loss = this.s.steal ? base : Math.round(base * WRONG_FACTOR);
    const notes: string[] = [];
    // Wirkungen auf die Frage gelten für den, der sie beantworten muss (nicht fürs Klauen)
    const owner = this.sameUnit(pid, cur.owner) && !this.s.steal;
    if (owner) {
      if (cur.mods.half) {
        // Nick: nur der Gewinn halbiert sich, der Abzug bleibt (keine krummen 125er)
        gain = Math.round(gain / 2);
        notes.push('Bowser: halbe Punkte');
      }
      if (cur.mods.cherry) {
        gain *= 2;
        notes.push('Doppelkirsche');
      }
      if (cur.mods.star && !correct) {
        loss = 0;
        notes.push('Superstern: kein Abzug');
      }
      // 1-UP: Der erste Fehlversuch zählt nicht, die Person darf gleich noch einmal
      if (!correct && cur.mods.oneUp && !cur.mods.oneUpSpent) {
        cur.mods.oneUpSpent = true;
        cur.judged = true;
        this.s.lastJudgement = { seq: ++this.seq, playerId: pid, correct: false, delta: 0 };
        this.log('wrong', `${this.name(pid)} falsch, 1-UP: zweiter Versuch`);
        return null;
      }
    }
    // Blitz: doppelter Abzug (auch beim Klauen). Gelöst wird er erst bei der eigenen Frage.
    const para = this.s.fx.paralyzed.indexOf(this.unit(pid));
    if (para >= 0) {
      if (owner) this.s.fx.paralyzed.splice(para, 1);
      if (!correct) {
        loss *= 2;
        notes.push('Blitz: doppelter Abzug');
      }
    }
    const delta = correct ? gain : -loss;
    this.s.scores[pid] = (this.s.scores[pid] ?? 0) + delta;
    this.s.lastJudgement = { seq: ++this.seq, playerId: pid, correct, delta };
    cur.judged = true;
    const extra = notes.length ? ` (${notes.join(', ')})` : '';
    if (correct) {
      cur.resolved = true;
      cur.revealed = true;
      cur.timer = null;
      this.s.played[cur.ci][cur.ri] = { wonBy: pid };
      this.s.buzzer = 'locked';
      this.log('correct', `${this.name(pid)} richtig: +${gain}${extra}`);
      this.giveItem(pid, cur.ci, cur.ri);
    } else {
      if (!this.s.lockedOut.includes(pid)) this.s.lockedOut.push(pid);
      this.s.answeringId = null;
      this.s.answeringBy = null;
      this.s.buzzer = 'locked';
      cur.timer = null;
      this.log('wrong', `${this.name(pid)} falsch: −${loss}${extra}`);
      const left = this.players().filter((p) => !this.isLockedOut(p.id));
      if (cur.clue) {
        // Countdown-Feld: kein Klauen, die Übrigen dürfen gleich wieder buzzern. Den Balken setzt der Host fort.
        if (left.length && !this.paused) this.openClueBuzzer(cur.clue);
        return null;
      }
      // Jetzt dürfen die anderen für die halben Punkte klauen: Buzzer geht sofort auf.
      this.s.steal = true;
      if (left.length && !this.paused) {
        this.s.buzzer = 'open';
        this.s.buzzerRound++;
        this.s.buzzOrder = [];
      }
    }
    return null;
  }

  reveal(): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    if (cur.revealed) return 'Die Antwort ist schon aufgedeckt.';
    this.pushUndo();
    this.freezeClue(cur);
    cur.revealed = true;
    cur.resolved = true;
    cur.timer = null;
    if (!this.s.played[cur.ci][cur.ri]) this.s.played[cur.ci][cur.ri] = { wonBy: null };
    this.dropFieldItem(cur.ci, cur.ri);
    this.s.buzzer = 'locked';
    this.s.answeringId = null;
    this.s.answeringBy = null;
    this.log('reveal', `Antwort aufgedeckt: ${this.q(cur.ci, cur.ri)!.answer}`);
    return null;
  }

  /**
   * Zurück zum Brett. Abgeschlossene oder schon bewertete Fragen gelten als gespielt;
   * eine versehentlich geöffnete Frage ohne Bewertung wird zurückgelegt und bleibt verfügbar.
   */
  close(): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    this.pushUndo();
    // Ein gestartetes Countdown-Feld ist verbraucht: die Hinweise kennen schon alle
    if ((cur.resolved || cur.judged || cur.clue?.started || cur.clue?.shown.length) && !this.s.played[cur.ci][cur.ri]) this.s.played[cur.ci][cur.ri] = { wonBy: null };
    const kept = !this.s.played[cur.ci][cur.ri];
    if (!kept) this.dropFieldItem(cur.ci, cur.ri);
    if (!kept) this.advanceTurn(this.s.chooserId);
    this.leaveQuestion();
    if (kept) this.log('info', 'Frage zurückgelegt');
    this.checkChomp();
    return null;
  }

  skip(): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    this.pushUndo();
    if (!this.s.played[cur.ci][cur.ri]) this.s.played[cur.ci][cur.ri] = { wonBy: null };
    this.dropFieldItem(cur.ci, cur.ri);
    this.advanceTurn(this.s.chooserId);
    this.leaveQuestion();
    this.log('skip', 'Frage übersprungen');
    this.checkChomp();
    return null;
  }

  // ---------- Items ----------

  private itemName(id: string) {
    return this.resolveItem(id)?.name ?? id;
  }

  /** Richtige Antwort auf ein Item-Feld: Item in den Slot oder Tauschangebot, falls schon eins da ist. */
  private giveItem(pid: string, ci: number, ri: number) {
    const item = this.q(ci, ri)?.item;
    if (!item || this.s.itemDone[ci][ri]) return;
    this.s.itemDone[ci][ri] = true;
    // Ein altes, noch offenes Angebot wird zuerst entschieden: neues Item verfällt (behalten)
    if (this.s.offer) this.resolveOffer(false);
    const u = this.unit(pid);
    if (!this.s.held[u]) {
      this.s.held[u] = item;
      this.s.gainSeq[u] = (this.s.gainSeq[u] ?? 0) + 1;
      this.s.itemEvent = { seq: ++this.seq, kind: 'gain', playerId: pid, ci, ri, itemId: null };
      this.log('info', `${this.name(pid)} bekommt ein Item (${this.itemName(item)})`);
    } else {
      this.s.offer = { playerId: pid, itemId: item, ci, ri };
      this.log('info', `${this.name(pid)} entscheidet: ${this.itemName(this.s.held[u])} behalten oder gegen ${this.itemName(item)} tauschen`);
    }
  }

  /** Feld ohne richtige Antwort gespielt: sein Item fliegt aus dem Spiel. */
  private dropFieldItem(ci: number, ri: number) {
    const item = this.q(ci, ri)?.item;
    if (!item || this.s.itemDone[ci][ri]) return;
    this.s.itemDone[ci][ri] = true;
    this.s.dropped[ci][ri] = item;
    this.s.itemEvent = { seq: ++this.seq, kind: 'drop', playerId: null, ci, ri, itemId: item };
    this.log('info', `Item ${this.itemName(item)} fliegt raus (niemand hat das Feld gewonnen)`);
  }

  private resolveOffer(swap: boolean) {
    const o = this.s.offer!;
    const u = this.unit(o.playerId);
    const old = this.s.held[u];
    const out = swap && old ? old : o.itemId;
    if (swap) {
      this.s.held[u] = o.itemId;
      this.s.gainSeq[u] = (this.s.gainSeq[u] ?? 0) + 1;
    }
    // Das Brett, an dem getauscht wurde, ist evtl. schon gewechselt: dann nur das Ereignis ohne Feld
    if (this.s.dropped[o.ci]?.[o.ri] !== undefined) this.s.dropped[o.ci][o.ri] = out;
    this.s.itemEvent = { seq: ++this.seq, kind: 'drop', playerId: o.playerId, ci: o.ci, ri: o.ri, itemId: out };
    this.log('info', `${this.name(o.playerId)} ${swap ? 'tauscht' : 'behält sein Item'}, ${this.itemName(out)} fliegt raus`);
    this.s.offer = null;
  }

  /** Spieler (oder Host für ihn) entscheidet: behalten (swap = false) oder tauschen (swap = true). */
  chooseItem(playerId: string | null, swap: unknown): string | null {
    const o = this.s.offer;
    if (!o) return 'Gerade gibt es nichts zu entscheiden.';
    // Im Teamspiel darf jedes Teammitglied entscheiden
    if (playerId !== null && !this.sameUnit(playerId, o.playerId)) return 'Das entscheidet jemand anderes.';
    this.pushUndo();
    this.resolveOffer(swap === true);
    return null;
  }

  /** Was nur diese Person sehen darf. */
  privateState(playerId: string): JPrivateState {
    // Im Teamspiel sieht das ganze Team das gemeinsame Item, Tauschangebot, Minen und Auge
    const u = this.unit(playerId);
    const o = this.s.offer;
    const held = this.s.held[u] ?? null;
    const lens = this.lensView();
    return {
      held,
      offer: o && this.sameUnit(o.playerId, playerId) && held ? { itemId: o.itemId, oldItemId: held } : null,
      mines: this.mineList().filter((m) => this.sameUnit(m.by, playerId)).map(({ ci, ri }) => ({ ci, ri })),
      lens: lens && this.sameUnit(lens.playerId, playerId) ? lens : null,
      gainSeq: this.s.gainSeq[u] ?? 0,
    };
  }

  private mineList() {
    const out: { ci: number; ri: number; by: string }[] = [];
    this.s.mines.forEach((r, ci) => r.forEach((by, ri) => by && out.push({ ci, ri, by })));
    return out;
  }

  private lensView(): JLensView | null {
    const l = this.s.lens;
    if (!l || l.ci === null || l.ri === null) return null;
    const q = this.q(l.ci, l.ri);
    if (!q) return null;
    return { playerId: l.playerId, ci: l.ci, ri: l.ri, categoryTitle: this.board.categories[l.ci].title, value: q.value, question: q.question || (q.clue ? CLUE_QUESTION[q.clue.kind] : ''), clue: q.clue ? { kind: q.clue.kind, word: q.clue.kind === 'words' ? q.clue.words[0] : null, pixel: q.clue.kind === 'pixel' ? q.clue.levels[0] : null, ratio: q.clue.ratio } : null };
  }

  /** Nur Host und Streamview: Minen, Auge der Wahrheit, ausstehende Wirkungen. */
  streamState(): JStreamState {
    const pending: Record<string, string[]> = {};
    const fx = this.s.fx;
    for (const k of ['bowser', 'chomp', 'cherry', 'star'] as const) for (const u of fx[k]) for (const id of this.membersOf(u)) (pending[id] ??= []).push(k);
    return { mines: this.mineList(), lens: this.lensView(), pending };
  }

  // ---------- Items einsetzen ----------

  /**
   * Spieler setzt sein Item ein. target: Spieler-ID (Bowser, Kettenhund, Boo-Hoo) oder Feld (Tintenmine).
   * Der Server prüft alle Bedingungen; danach ist das Item weg.
   */
  useItem(pid: string, target?: unknown): string | null {
    if (this.s.phase === 'final') return 'Das Spiel ist beendet.';
    const me = this.unit(pid);
    const itemId = this.s.held[me];
    if (!itemId) return this.teamOf(pid) ? 'Dein Team hat kein Item.' : 'Du hast kein Item.';
    const def = itemDef(itemId);
    if (!def) return 'Unbekanntes Item.';
    const fx = this.s.fx;
    if (fx.paralyzed.includes(me)) return 'Du bist vom Blitz getroffen und kannst gerade keine Items nutzen.';
    if (this.s.offer && this.sameUnit(this.s.offer.playerId, pid)) return 'Entscheide zuerst, welches Item du behältst.';
    const cur = this.s.current;
    const questionOpen = this.s.phase === 'question' && !!cur;
    // Im Teamspiel ist das ganze Team am Zug bzw. beantwortet die Frage
    const myTurnOnBoard = this.s.phase === 'board' && this.sameUnit(this.turnPlayer(), pid);
    const myOpenQuestion = questionOpen && !cur!.resolved && this.sameUnit(cur!.owner, pid) && !this.s.steal && this.sameUnit(this.s.answeringId, pid);
    let targetId: string | null = null;
    let field: { ci: number; ri: number } | null = null;
    if (def.target === 'player') {
      if (typeof target !== 'string' || !this.players().some((p) => p.id === target)) return 'Wähle einen Spieler aus.';
      if (target === pid) return 'Du kannst das Item nicht auf dich selbst anwenden.';
      if (this.teamOf(pid) && this.teamOf(pid) === this.teamOf(target)) return 'Du kannst das Item nicht auf dein eigenes Team anwenden.';
      if (fx.paralyzed.includes(this.unit(target))) return 'Dieser Spieler ist vom Blitz getroffen. Auf ihn kannst du gerade kein Item anwenden.';
      targetId = target;
    }
    const targetUnit = targetId ? this.unit(targetId) : '';
    if (def.target === 'field') {
      const t = target as { ci?: unknown; ri?: unknown } | null;
      const ci = Number(t?.ci);
      const ri = Number(t?.ri);
      if (!Number.isInteger(ci) || !Number.isInteger(ri) || !this.q(ci, ri)) return 'Wähle ein Feld aus.';
      if (this.s.played[ci][ri]) return 'Dieses Feld ist schon gespielt.';
      if (this.s.mines[ci][ri]) return 'Auf diesem Feld liegt schon eine Mine.';
      field = { ci, ri };
    }
    switch (itemId) {
      case 'bowser':
        if (fx.bowser.includes(targetUnit)) return 'Auf diesem Spieler liegt schon ein Bowser-Feld.';
        break;
      case 'chomp':
        if (fx.chomp.includes(targetUnit)) return 'Dieser Spieler wird schon vom Kettenhund gejagt.';
        break;
      case 'oneup':
        if (questionOpen && cur!.clue) return 'Bei Countdown-Feldern geht 1-UP nicht, hier dürfen alle buzzern.';
        if (!myOpenQuestion) return '1-UP geht nur, wenn deine eigene Frage offen ist und du noch nicht geantwortet hast.';
        if (cur!.judged) return '1-UP musst du vor deiner Antwort einsetzen.';
        break;
      case 'boo':
        if (questionOpen && cur!.clue) return 'Bei Countdown-Feldern geht Boo-Hoo nicht, hier dürfen alle buzzern.';
        if (!myOpenQuestion || cur!.judged) return 'Boo-Hoo geht nur, wenn deine eigene Frage offen ist und bevor du antwortest.';
        if (cur!.mods.mine) return 'Auf einer Tintenmine kannst du Boo-Hoo nicht einsetzen.';
        break;
      case 'cherry':
      case 'star':
      case 'lens':
        if (!myTurnOnBoard) return 'Das geht nur, wenn du am Zug bist und noch kein Feld gewählt ist.';
        if (itemId !== 'lens' && fx[itemId as 'cherry' | 'star'].includes(me)) return 'Das wirkt bei dir schon.';
        if (itemId === 'lens' && this.s.lens) return 'Das Auge der Wahrheit ist schon aktiv.';
        break;
      case 'lightning':
      case 'luma':
      case 'ink':
        if (questionOpen) return 'Das geht nicht, solange eine Frage offen ist.';
        if (itemId === 'luma' && this.s.luma) return 'Luma ist schon aktiv.';
        break;
      default:
        return 'Dieses Item kann man nicht einsetzen.';
    }
    this.pushUndo();
    delete this.s.held[me];
    const secretTarget = itemId === 'bowser' || itemId === 'chomp';
    this.s.itemUse = { seq: ++this.seq, playerId: pid, itemId, targetId: secretTarget ? null : targetId };
    const nm = this.itemName(itemId);
    switch (itemId) {
      case 'bowser':
        fx.bowser.push(targetUnit);
        break;
      case 'chomp':
        fx.chomp.push(targetUnit);
        break;
      case 'cherry':
        fx.cherry.push(me);
        break;
      case 'star':
        fx.star.push(me);
        break;
      case 'oneup':
        cur!.mods.oneUp = true;
        break;
      case 'lens':
        this.s.lens = { playerId: pid, ci: null, ri: null };
        break;
      case 'lightning':
        // Nick: Der Blitz trifft jeden, auch die Person, die ihn einsetzt
        for (const p of this.players()) if (!fx.paralyzed.includes(this.unit(p.id))) fx.paralyzed.push(this.unit(p.id));
        break;
      case 'luma':
        this.s.luma = true;
        break;
      case 'ink':
        this.s.mines[field!.ci][field!.ri] = pid;
        break;
      case 'boo': {
        const c = cur!;
        c.mods.booFrom = pid;
        // Persönliche Wirkungen (Kirsche, Stern) bleiben bei der Person, die abgibt: gelten für ihre nächste Frage
        if (c.mods.cherry && !fx.cherry.includes(me)) fx.cherry.push(me);
        if (c.mods.star && !fx.star.includes(me)) fx.star.push(me);
        c.mods.cherry = false;
        c.mods.star = false;
        c.mods.oneUp = false;
        c.owner = targetId;
        if (!this.s.lockedOut.includes(pid)) this.s.lockedOut.push(pid);
        this.s.answeringId = targetId;
        this.s.answeringBy = 'turn';
        this.s.buzzer = 'locked';
        break;
      }
    }
    this.log('info', `${this.name(pid)} setzt ${nm} ein${targetId ? ` auf ${this.name(targetId)}` : field ? ` (${this.board.categories[field.ci].title} · ${this.q(field.ci, field.ri)!.value})` : ''}`);
    this.checkChomp();
    return null;
  }

  /** Beginnt der Zug eines gejagten Spielers, schnappt sich der Kettenhund sofort ein zufälliges Feld. */
  private checkChomp() {
    if (this.s.phase !== 'board') return;
    const t = this.turnPlayer();
    const i = t ? this.s.fx.chomp.indexOf(this.unit(t)) : -1;
    if (!t || i < 0) return;
    const open: [number, number][] = [];
    this.s.played.forEach((r, ci) => r.forEach((p, ri) => !p && open.push([ci, ri])));
    if (!open.length) return;
    this.s.fx.chomp.splice(i, 1);
    const pick = () => open[Math.floor(Math.random() * open.length)];
    const [ci, ri] = pick();
    const others = open.filter(([a, b]) => a !== ci || b !== ri);
    const path: [number, number][] = [];
    for (let k = 0; k < 2; k++) path.push(others.length ? others.splice(Math.floor(Math.random() * others.length), 1)[0] : [ci, ri]);
    this.s.chompRun = { seq: ++this.seq, targetId: t, path, ci, ri, at: this.now() };
    this.log('info', `Kettenhund jagt ${this.name(t)}: ${this.board.categories[ci].title} · ${this.q(ci, ri)!.value}`);
    this.open(ci, ri, true);
  }

  /** Auge der Wahrheit: Host zeigt der Person (und der Streamview) eine Frage, ohne sie zu öffnen. */
  lensShow(ci: unknown, ri: unknown): string | null {
    if (!this.s.lens) return 'Gerade nutzt niemand das Auge der Wahrheit.';
    if (this.s.phase !== 'board') return 'Schließ zuerst die offene Frage.';
    if (!Number.isInteger(ci) || !Number.isInteger(ri) || !this.q(ci as number, ri as number)) return 'Ungültiges Feld.';
    if (this.s.played[ci as number][ri as number]) return 'Dieses Feld ist schon gespielt.';
    if (this.s.lens.ci !== null) return 'Das Auge der Wahrheit zeigt schon eine Frage.';
    this.pushUndo();
    this.s.lens = { ...this.s.lens, ci: ci as number, ri: ri as number };
    this.log('info', `Auge der Wahrheit: ${this.name(this.s.lens.playerId)} sieht ${this.board.categories[ci as number].title} · ${this.q(ci as number, ri as number)!.value}`);
    return null;
  }

  lensClose(): string | null {
    if (!this.s.lens) return 'Gerade nutzt niemand das Auge der Wahrheit.';
    this.pushUndo();
    this.s.lens = null;
    return null;
  }

  /** Host-Timer für die offene Frage (5, 10, 15, 20 Sekunden) oder aus (null). */
  setTimer(seconds: unknown): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    if (seconds === null) {
      cur.timer = null;
      return null;
    }
    if (!TIMER_OPTIONS.includes(seconds as number)) return 'Ungültige Zeit.';
    if (cur.resolved) return 'Die Frage ist schon abgeschlossen.';
    cur.timer = { durationMs: (seconds as number) * 1000, endsAt: this.now() + (seconds as number) * 1000, ink: false };
    return null;
  }

  private leaveQuestion() {
    this.s.phase = 'board';
    this.s.current = null;
    this.resetBuzz();
    this.s.lockedOut = [];
    this.s.chooserId = null;
    this.s.steal = false;
  }

  /** Ton/Video der offenen Frage für alle starten, anhalten, von vorn abspielen, an eine Stelle springen oder leiser/lauter stellen. */
  media(action: unknown): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    const q = this.q(cur.ci, cur.ri)!;
    if (q.clue || (!q.audio && !q.video)) return 'Diese Frage hat keinen Ton und kein Video.';
    const m = cur.media;
    const now = this.now();
    const here = m.playing ? m.pos + (now - m.at) / 1000 : m.pos;
    const a = action as { seek?: unknown; volume?: unknown } | string | null;
    if (a === 'play') cur.media = { ...m, playing: true, seq: m.seq + 1, at: now, pos: m.pos };
    else if (a === 'restart') cur.media = { ...m, playing: true, seq: m.seq + 1, at: now, pos: 0 };
    else if (a === 'pause') cur.media = { ...m, playing: false, seq: m.seq + 1, at: now, pos: Math.max(0, here) };
    else if (a && typeof a === 'object' && typeof a.seek === 'number' && isFinite(a.seek)) cur.media = { ...m, seq: m.seq + 1, at: now, pos: Math.max(0, Math.min(36_000, a.seek)) };
    else if (a && typeof a === 'object' && typeof a.volume === 'number' && isFinite(a.volume)) cur.media = { ...m, seq: m.seq + 1, at: now, pos: Math.max(0, here), volume: Math.max(0, Math.min(1, a.volume)) };
    else return 'Ungültige Aktion.';
    return null;
  }

  /** Während einer offenen Frage kurz das Brett zeigen (true) oder zurück zur Frage (false). */
  peek(board: unknown): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    cur.peek = !!board;
    // Solange das Brett zu sehen ist, steht der Balken
    if (cur.peek && cur.clue) {
      this.freezeClue(cur);
      this.s.buzzer = 'locked';
    }
    return null;
  }

  // ---------- Punkte ----------

  adjust(playerId: unknown, delta: unknown): string | null {
    if (typeof playerId !== 'string' || !this.players().some((p) => p.id === playerId)) return 'Spieler nicht gefunden.';
    if (typeof delta !== 'number' || !Number.isInteger(delta) || Math.abs(delta) > 100_000 || delta === 0) return 'Ungültiger Wert.';
    this.pushUndo();
    this.s.scores[playerId] = (this.s.scores[playerId] ?? 0) + delta;
    this.log('adjust', `${this.name(playerId)} ${delta > 0 ? '+' : '−'}${Math.abs(delta)} (Korrektur)`);
    this.refreshFinal();
    return null;
  }

  setScore(playerId: unknown, score: unknown): string | null {
    if (typeof playerId !== 'string' || !this.players().some((p) => p.id === playerId)) return 'Spieler nicht gefunden.';
    if (typeof score !== 'number' || !Number.isInteger(score) || Math.abs(score) > 10_000_000) return 'Ungültiger Wert.';
    this.pushUndo();
    this.s.scores[playerId] = score;
    this.log('adjust', `${this.name(playerId)} auf ${score} gesetzt`);
    this.refreshFinal();
    return null;
  }

  resetScores(): string | null {
    this.pushUndo();
    this.s.scores = {};
    this.log('adjust', 'Alle Punktestände auf 0 gesetzt');
    this.refreshFinal();
    return null;
  }

  setPaused(p: boolean): string | null {
    this.paused = !!p;
    if (this.paused) {
      this.s.buzzer = 'locked';
      if (this.s.current) this.freezeClue(this.s.current);
    }
    return null;
  }

  // ---------- Nächstes Board ----------

  /**
   * Weiter mit einem neuen Board (z. B. Doppel-Jeopardy). Die Punkte bleiben, das Brett beginnt frisch.
   * Mit double werden alle Punktwerte des neuen Boards verdoppelt. Geht vom Brett aus oder nach dem Endstand.
   */
  nextBoard(board: JBoard, double: boolean): string | null {
    if (this.s.phase === 'question') return 'Schließ zuerst die offene Frage.';
    this.pushUndo(true);
    if (this.s.offer) this.resolveOffer(false);
    const b = structuredClone(board);
    if (double) for (const c of b.categories) for (const q of c.questions) q.value *= 2;
    this.board = b;
    this.boardId = board.id;
    this.round += 1;
    this.double = !!double;
    this.gameSeq++;
    const keep = { scores: this.s.scores, turnId: this.s.turnId, held: this.s.held, gainSeq: this.s.gainSeq, itemEvent: this.s.itemEvent, fx: this.s.fx, luma: this.s.luma, itemUse: this.s.itemUse };
    this.playedItemIds = [...new Set([...this.playedItemIds, ...boardItems(b)])];
    if (board.id === this.plannedBoardId) this.plannedItemIds = [];
    this.s = { ...this.fresh(), ...keep, historyLen: this.history.length };
    this.paused = false;
    this.log('info', `Runde ${this.round}: ${b.title}${double ? ' · doppelte Punkte' : ''}`);
    this.checkChomp();
    return null;
  }

  // ---------- Ende ----------

  end(): string | null {
    if (this.s.phase === 'final') return 'Das Spiel ist schon beendet.';
    this.pushUndo();
    if (this.s.offer) this.resolveOffer(false);
    const cur = this.s.current;
    if (cur && (cur.resolved || cur.judged) && !this.s.played[cur.ci][cur.ri]) this.s.played[cur.ci][cur.ri] = { wonBy: null };
    this.s.current = null;
    this.resetBuzz();
    this.s.lockedOut = [];
    this.s.phase = 'final';
    this.paused = false;
    this.s.final = this.ranking();
    this.log('info', 'Spiel beendet');
    return null;
  }

  private refreshFinal() {
    if (this.s.phase === 'final') this.s.final = this.ranking();
  }

  /** Rangliste mit geteilten Plätzen (1, 1, 3 …). */
  ranking(): JFinalRow[] {
    const rows = this.players().map((p) => ({ playerId: p.id, name: p.name, score: this.s.scores[p.id] ?? 0, rank: 0 }));
    rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'de'));
    rows.forEach((r, i) => (r.rank = i > 0 && rows[i - 1].score === r.score ? rows[i - 1].rank : i + 1));
    return rows;
  }

  // ---------- Sichten ----------

  publicState(): JPublicState {
    const cur = this.s.current;
    const q = cur ? this.q(cur.ci, cur.ri)! : null;
    const playedCount = this.s.played.flat().filter(Boolean).length;
    return {
      boardTitle: this.board.title,
      design: this.board.design,
      phase: this.s.phase,
      // WICHTIG: Ungespielte Felder verraten nur ihren Punktwert, keine Frage und keine Antwort.
      categories: this.board.categories.map((c, ci) => ({
        title: c.title,
        color: c.color,
        image: mediaRef(c.image)?.url ?? null,
        tiles: c.questions.map((qq, ri) => ({ value: qq.value, played: !!this.s.played[ci][ri], wonBy: this.s.played[ci][ri]?.wonBy ?? null, dropped: this.s.dropped[ci][ri], hadItem: !!this.s.played[ci][ri] && !!qq.item, luma: this.s.luma && !!qq.lumaTip })),
      })),
      rows: Math.max(0, ...this.board.categories.map((c) => c.questions.length)),
      playedCount,
      totalCount: this.s.played.flat().length,
      question:
        cur && q
          ? {
              categoryIndex: cur.ci,
              rowIndex: cur.ri,
              categoryTitle: this.board.categories[cur.ci].title,
              value: q.value,
              question: q.question || (q.clue ? CLUE_QUESTION[q.clue.kind] : ''),
              hint: q.clue ? null : q.hint ?? null,
              // Pixelbild: das echte Bild erst beim Auflösen
              image: q.clue && !(q.clue.kind === 'pixel' && cur.revealed) ? null : mediaRef(q.image),
              video: q.clue ? null : mediaRef(q.video),
              audio: q.clue ? null : mediaRef(q.audio),
              answer: cur.revealed ? q.answer : null,
              explanation: cur.revealed ? q.explanation ?? null : null,
              source: cur.revealed ? q.source ?? null : null,
              revealed: cur.revealed,
              resolved: cur.resolved,
              openedAt: cur.openedAt,
              media: cur.media,
              peek: cur.peek,
              hasItem: !!q.item,
              ownerId: cur.owner,
              mods: cur.mods,
              timer: cur.timer,
              lumaTip: this.s.luma && q.lumaTip && (!cur.clue || cur.clue.started) ? q.lumaTip : null,
              clue: this.publicClue(cur, q),
            }
          : null,
      buzzer: this.s.buzzer,
      answeringId: this.s.answeringId,
      answeringBy: this.s.answeringBy,
      lockedOut: [...this.s.lockedOut, ...this.players().filter((p) => !this.s.lockedOut.includes(p.id) && this.isLockedOut(p.id)).map((p) => p.id)],
      turnId: this.s.phase === 'final' ? null : this.turnPlayer(),
      chooserId: this.s.chooserId,
      steal: this.s.steal,
      stealValue: q ? Math.round(q.value / 2) : null,
      buzzOrder: this.s.buzzOrder,
      buzzerRound: this.s.buzzerRound,
      scores: { ...this.s.scores },
      lastJudgement: this.s.lastJudgement,
      paused: this.paused,
      final: this.s.final,
      gameSeq: this.gameSeq,
      round: this.round,
      double: this.double,
      items: this.gameItemIds().map((id) => this.resolveItem(id)).filter((x): x is PublicItem => !!x),
      // Im Teamspiel stehen alle Mitglieder des Teams drin (gemeinsames Item)
      itemHolders: this.players().filter((p) => this.s.held[this.unit(p.id)]).map((p) => p.id),
      itemOffer: this.s.offer?.playerId ?? null,
      itemEvent: this.s.itemEvent,
      itemUse: this.s.itemUse,
      paralyzed: this.players().filter((p) => this.s.fx.paralyzed.includes(this.unit(p.id))).map((p) => p.id),
      luma: this.s.luma,
      lensBy: this.s.lens?.playerId ?? null,
      lensShown: !!this.s.lens && this.s.lens.ci !== null,
      chompRun: this.s.chompRun,
    };
  }

  /** WICHTIG: enthält nur die Hinweise, die der Host schon gezeigt hat. */
  private publicClue(cur: Current, q: JQuestion): JPublicClue | null {
    const c = cur.clue;
    if (!c || !q.clue) return null;
    const phase = this.cluePhase(c);
    return {
      kind: q.clue.kind,
      steps: this.clueSteps(),
      stepMs: c.stepMs,
      phase,
      elapsed: c.elapsed,
      at: c.at,
      running: c.running,
      started: c.started,
      done: this.clueDone(c),
      shown: c.shown,
      words: q.clue.kind !== 'words' ? [] : cur.revealed ? q.clue.words : c.shown.map((i) => q.clue!.words[i]),
      pixel: q.clue.kind === 'pixel' && c.shown.length ? q.clue.levels[c.shown[0]] ?? null : null,
      ratio: q.clue.ratio,
    };
  }

  /** Alle Bild-URLs dieses Bretts zum Vorladen (nur für Host und Streamview, enthält Lösungsbilder). */
  preloadImages(): string[] {
    const out: string[] = [];
    for (const c of this.board.categories) {
      for (const m of [c.image, ...c.questions.map((q) => q.image)]) {
        const r = mediaRef(m);
        if (r?.kind === 'image') out.push(r.url);
      }
    }
    return out;
  }

  hostState(): JHostState {
    return {
      boardId: this.boardId,
      firstBoardId: this.firstBoardId,
      board: this.board,
      canUndo: this.canUndo(),
      history: this.history.slice(-60),
      played: this.s.played.map((r) => r.map(Boolean)),
      // Je Spieler (im Teamspiel steht das Team-Item bei jedem Mitglied)
      held: Object.fromEntries(this.players().filter((p) => this.s.held[this.unit(p.id)]).map((p) => [p.id, this.s.held[this.unit(p.id)]])),
      offer: this.s.offer ? { playerId: this.s.offer.playerId, itemId: this.s.offer.itemId } : null,
      plannedBoardId: this.plannedBoardId,
      stream: this.streamState(),
    };
  }
}
