/**
 * Jeopardy-Engine: Spielstand einer laufenden Jeopardy-Runde, ohne Netzwerk.
 * Der Server hält pro Session höchstens eine Instanz. Das Board ist eine eingefrorene Kopie der Vorlage.
 * Alle Methoden liefern bei ungültigen Aktionen einen Fehlertext statt zu werfen.
 */
import type { JBoard, JFinalRow, JHistoryEntry, JHostState, JItemEvent, JJudgement, JPhase, JPrivateState, JPublicState } from '../shared/jeopardy';
import { boardItems, type PublicItem } from '../shared/items';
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
  media: { playing: boolean; seq: number; at: number; restart: boolean };
  /** Host zeigt vorübergehend das Brett statt der Frage. */
  peek: boolean;
}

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
    this.resolveItem = opts.resolveItem ?? ((id) => ({ id, name: id, description: '', usage: '', image: null }));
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
    };
  }

  get phase() {
    return this.s.phase;
  }

  private name(id: string | null) {
    return this.players().find((p) => p.id === id)?.name ?? 'Unbekannt';
  }

  private log(kind: JHistoryEntry['kind'], text: string) {
    this.history.push({ seq: ++this.seq, at: this.now(), kind, text });
    if (this.history.length > 200) this.history = this.history.slice(-200);
    this.s.historyLen = this.history.length;
  }

  private pushUndo(withStage = false) {
    const snap: PlayState & { stage?: BoardStage } = structuredClone({ ...this.s, historyLen: this.history.length });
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

  /** Reihum weiter: der Spieler nach dem, der die Frage gewählt hat. */
  private advanceTurn(from: string | null) {
    const ps = this.players();
    if (!ps.length) return void (this.s.turnId = null);
    const i = ps.findIndex((p) => p.id === from);
    this.s.turnId = ps[(i + 1) % ps.length].id;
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

  open(ci: unknown, ri: unknown): string | null {
    if (this.s.phase === 'final') return 'Das Spiel ist beendet.';
    if (this.s.phase === 'question') return 'Es ist schon eine Frage geöffnet. Bitte zuerst schließen.';
    if (!Number.isInteger(ci) || !Number.isInteger(ri)) return 'Ungültiges Feld.';
    const q = this.q(ci as number, ri as number);
    if (!q) return 'Ungültiges Feld.';
    if (this.s.played[ci as number][ri as number]) return 'Diese Frage wurde schon gespielt.';
    this.pushUndo();
    this.s.phase = 'question';
    this.s.current = { ci: ci as number, ri: ri as number, revealed: false, resolved: false, judged: false, openedAt: this.now(), media: { playing: false, seq: 0, at: 0, restart: false }, peek: false };
    this.resetBuzz();
    this.s.lockedOut = [];
    this.s.lastJudgement = null;
    this.s.steal = false;
    // Wer am Zug ist, hat die Frage gewählt und antwortet zuerst, ohne zu buzzern.
    const chooser = this.turnPlayer();
    this.s.chooserId = chooser;
    if (chooser) {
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
      this.s.buzzer = 'open';
      this.s.buzzerRound++;
      this.s.buzzOrder = [];
      this.s.answeringId = null;
      this.s.answeringBy = null;
    } else {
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
    if (this.s.buzzer !== 'open') return { ok: false, error: this.s.answeringId ? 'Zu spät.' : 'Buzzer ist gesperrt.' };
    if (this.s.buzzOrder.includes(playerId)) return { ok: false, error: 'Schon gebuzzert.' };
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
    const value = this.valueNow(q.value);
    const delta = correct ? value : -value;
    this.s.scores[pid] = (this.s.scores[pid] ?? 0) + delta;
    this.s.lastJudgement = { seq: ++this.seq, playerId: pid, correct, delta };
    cur.judged = true;
    if (correct) {
      cur.resolved = true;
      cur.revealed = true;
      this.s.played[cur.ci][cur.ri] = { wonBy: pid };
      this.s.buzzer = 'locked';
      this.log('correct', `${this.name(pid)} richtig: +${value}`);
      this.giveItem(pid, cur.ci, cur.ri);
    } else {
      if (!this.s.lockedOut.includes(pid)) this.s.lockedOut.push(pid);
      this.s.answeringId = null;
      this.s.answeringBy = null;
      this.s.buzzer = 'locked';
      this.log('wrong', `${this.name(pid)} falsch: −${value}`);
      // Jetzt dürfen die anderen für die halben Punkte klauen: Buzzer geht sofort auf.
      this.s.steal = true;
      const left = this.players().filter((p) => !this.s.lockedOut.includes(p.id));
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
    cur.revealed = true;
    cur.resolved = true;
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
    if ((cur.resolved || cur.judged) && !this.s.played[cur.ci][cur.ri]) this.s.played[cur.ci][cur.ri] = { wonBy: null };
    const kept = !this.s.played[cur.ci][cur.ri];
    if (!kept) this.dropFieldItem(cur.ci, cur.ri);
    if (!kept) this.advanceTurn(this.s.chooserId);
    this.leaveQuestion();
    if (kept) this.log('info', 'Frage zurückgelegt');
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
    if (!this.s.held[pid]) {
      this.s.held[pid] = item;
      this.s.gainSeq[pid] = (this.s.gainSeq[pid] ?? 0) + 1;
      this.s.itemEvent = { seq: ++this.seq, kind: 'gain', playerId: pid, ci, ri, itemId: null };
      this.log('info', `${this.name(pid)} bekommt ein Item (${this.itemName(item)})`);
    } else {
      this.s.offer = { playerId: pid, itemId: item, ci, ri };
      this.log('info', `${this.name(pid)} entscheidet: ${this.itemName(this.s.held[pid])} behalten oder gegen ${this.itemName(item)} tauschen`);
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
    const old = this.s.held[o.playerId];
    const out = swap && old ? old : o.itemId;
    if (swap) {
      this.s.held[o.playerId] = o.itemId;
      this.s.gainSeq[o.playerId] = (this.s.gainSeq[o.playerId] ?? 0) + 1;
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
    if (playerId !== null && playerId !== o.playerId) return 'Das entscheidet jemand anderes.';
    this.pushUndo();
    this.resolveOffer(swap === true);
    return null;
  }

  /** Was nur diese Person sehen darf. */
  privateState(playerId: string): JPrivateState {
    const o = this.s.offer;
    const held = this.s.held[playerId] ?? null;
    return {
      held,
      offer: o && o.playerId === playerId && held ? { itemId: o.itemId, oldItemId: held } : null,
      gainSeq: this.s.gainSeq[playerId] ?? 0,
    };
  }

  private leaveQuestion() {
    this.s.phase = 'board';
    this.s.current = null;
    this.resetBuzz();
    this.s.lockedOut = [];
    this.s.chooserId = null;
    this.s.steal = false;
  }

  /** Ton/Video der offenen Frage für alle starten, anhalten oder von vorn abspielen. */
  media(action: unknown): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    const q = this.q(cur.ci, cur.ri)!;
    if (!q.audio && !q.video) return 'Diese Frage hat keinen Ton und kein Video.';
    if (action === 'play') cur.media = { playing: true, seq: cur.media.seq + 1, at: this.now(), restart: cur.media.seq === 0 };
    else if (action === 'restart') cur.media = { playing: true, seq: cur.media.seq + 1, at: this.now(), restart: true };
    else if (action === 'pause') cur.media = { playing: false, seq: cur.media.seq + 1, at: this.now(), restart: false };
    else return 'Ungültige Aktion.';
    return null;
  }

  /** Während einer offenen Frage kurz das Brett zeigen (true) oder zurück zur Frage (false). */
  peek(board: unknown): string | null {
    const cur = this.requireQuestion();
    if (typeof cur === 'string') return cur;
    cur.peek = !!board;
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
    if (this.paused) this.s.buzzer = 'locked';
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
    const keep = { scores: this.s.scores, turnId: this.s.turnId, held: this.s.held, gainSeq: this.s.gainSeq, itemEvent: this.s.itemEvent };
    this.playedItemIds = [...new Set([...this.playedItemIds, ...boardItems(b)])];
    if (board.id === this.plannedBoardId) this.plannedItemIds = [];
    this.s = { ...this.fresh(), ...keep, historyLen: this.history.length };
    this.paused = false;
    this.log('info', `Runde ${this.round}: ${b.title}${double ? ' · doppelte Punkte' : ''}`);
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
        tiles: c.questions.map((qq, ri) => ({ value: qq.value, played: !!this.s.played[ci][ri], wonBy: this.s.played[ci][ri]?.wonBy ?? null, dropped: this.s.dropped[ci][ri] })),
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
              question: q.question,
              hint: q.hint ?? null,
              image: mediaRef(q.image),
              video: mediaRef(q.video),
              audio: mediaRef(q.audio),
              answer: cur.revealed ? q.answer : null,
              explanation: cur.revealed ? q.explanation ?? null : null,
              source: cur.revealed ? q.source ?? null : null,
              revealed: cur.revealed,
              resolved: cur.resolved,
              openedAt: cur.openedAt,
              media: cur.media,
              peek: cur.peek,
              hasItem: !!q.item,
            }
          : null,
      buzzer: this.s.buzzer,
      answeringId: this.s.answeringId,
      answeringBy: this.s.answeringBy,
      lockedOut: this.s.lockedOut,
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
      itemHolders: Object.keys(this.s.held).filter((id) => this.players().some((p) => p.id === id)),
      itemOffer: this.s.offer?.playerId ?? null,
      itemEvent: this.s.itemEvent,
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
      held: { ...this.s.held },
      offer: this.s.offer ? { playerId: this.s.offer.playerId, itemId: this.s.offer.itemId } : null,
      plannedBoardId: this.plannedBoardId,
    };
  }
}
