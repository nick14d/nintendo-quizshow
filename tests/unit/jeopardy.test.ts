import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JeopardyGame } from '../../server/jeopardy';
import { JeopardyBoards, sniffMedia } from '../../server/jeopardyBoards';
import { createStore } from '../../server/storage';
import { boardProblems, DEFAULT_DESIGN, emptyClue, type JBoard } from '../../shared/jeopardy';

function board(cats = 2, rows = 3): JBoard {
  return {
    id: 'aaaaaaaaaaaa',
    title: 'Testboard',
    design: DEFAULT_DESIGN,
    createdAt: 1,
    updatedAt: 1,
    categories: Array.from({ length: cats }, (_, ci) => ({
      id: `cat${ci}xx`,
      title: `Kategorie ${ci + 1}`,
      color: null,
      image: null,
      questions: Array.from({ length: rows }, (_, ri) => ({
        id: `q${ci}${ri}xxxx`,
        value: (ri + 1) * 100,
        question: `Frage ${ci}/${ri}`,
        answer: `Antwort ${ci}/${ri}`,
        alt: [],
      })),
    })),
  };
}

const players = [
  { id: 'p1', name: 'Testspieler 1' },
  { id: 'p2', name: 'Testspieler 2' },
  { id: 'p3', name: 'Testspieler 3' },
  { id: 'p4', name: 'Testspieler 4' },
];

describe('Jeopardy-Engine', () => {
  let j: JeopardyGame;
  beforeEach(() => {
    j = new JeopardyGame(board(), () => players);
  });

  it('Nächstes Board mit doppelten Punkten: Punkte bleiben, Brett frisch, rückgängig möglich', () => {
    j.open(0, 1); // 200, p1 wählt
    j.judge(true);
    j.close();
    expect(j.publicState().scores.p1).toBe(200);
    j.open(0, 0);
    expect(j.nextBoard({ ...board(), id: 'bbbbbbbbbbbb', title: 'Zweites' }, true)).not.toBeNull(); // offene Frage
    j.close();
    expect(j.nextBoard({ ...board(), id: 'bbbbbbbbbbbb', title: 'Zweites' }, true)).toBeNull();
    let st = j.publicState();
    expect(st.round).toBe(2);
    expect(st.double).toBe(true);
    expect(st.boardTitle).toBe('Zweites');
    expect(st.phase).toBe('board');
    expect(st.playedCount).toBe(0);
    expect(st.scores.p1).toBe(200);
    expect(st.categories[0].tiles.map((t) => t.value)).toEqual([200, 400, 600]);
    expect(j.hostState().firstBoardId).toBe('aaaaaaaaaaaa');
    // Gewinne zählen doppelt und addieren sich
    const who = st.turnId!;
    j.open(1, 0);
    j.judge(true);
    expect(j.publicState().scores[who]).toBe((who === 'p1' ? 200 : 0) + 200);
    // Auch nach dem Endstand kann es weitergehen
    j.close();
    j.end();
    expect(j.publicState().phase).toBe('final');
    expect(j.nextBoard(board(), false)).toBeNull();
    st = j.publicState();
    expect(st.phase).toBe('board');
    expect(st.final).toBeNull();
    expect(st.round).toBe(3);
    expect(st.double).toBe(false);
    // Rückgängig holt den Endstand und Runde 2 zurück
    j.undo();
    st = j.publicState();
    expect(st.phase).toBe('final');
    expect(st.round).toBe(2);
    expect(st.boardTitle).toBe('Zweites');
  });

  it('verrät ungespielte Fragen und Antworten nicht', () => {
    const pub = JSON.stringify(j.publicState());
    expect(pub).not.toContain('Frage 0/0');
    expect(pub).not.toContain('Antwort');
    expect(j.open(0, 0)).toBeNull();
    const st = j.publicState();
    expect(st.question?.question).toBe('Frage 0/0');
    expect(st.question?.answer).toBeNull();
    expect(JSON.stringify(st)).not.toContain('Antwort 0/0');
  });

  it('Zug reihum: wer wählt, antwortet ohne Buzzer; nach Falsch klauen die anderen für die Hälfte', () => {
    expect(j.publicState().turnId).toBe('p1');
    j.open(0, 0); // 100
    let st = j.publicState();
    expect(st.answeringId).toBe('p1');
    expect(st.answeringBy).toBe('turn');
    expect(st.buzzer).toBe('locked');
    expect(j.buzz('p2').ok).toBe(false); // niemand kann dazwischenbuzzern
    j.judge(false);
    st = j.publicState();
    expect(st.scores.p1).toBe(-50);
    expect(st.steal).toBe(true);
    expect(st.stealValue).toBe(50);
    expect(st.buzzer).toBe('open'); // geht von selbst auf
    expect(j.buzz('p1').ok).toBe(false); // wer falsch lag, ist raus
    expect(j.buzz('p3').ok).toBe(true);
    j.judge(false);
    expect(j.publicState().scores.p3).toBe(-50);
    expect(j.publicState().buzzer).toBe('open'); // die Übrigen dürfen weiter
    expect(j.buzz('p2').ok).toBe(true);
    j.judge(true);
    expect(j.publicState().scores.p2).toBe(50);
    j.close();
    st = j.publicState();
    expect(st.turnId).toBe('p2'); // der Nächste nach dem, der gewählt hat
    expect(st.steal).toBe(false);
    j.open(1, 1); // 200
    expect(j.publicState().answeringId).toBe('p2');
    j.judge(true);
    expect(j.publicState().scores.p2).toBe(250);
    j.close();
    expect(j.publicState().turnId).toBe('p3');
  });

  it('Zug: Zurücklegen behält den Zug, Überspringen gibt ihn weiter, Host kann ihn setzen, Rückgängig stellt ihn her', () => {
    j.open(0, 0);
    j.close(); // ohne Bewertung zurückgelegt
    expect(j.publicState().turnId).toBe('p1');
    j.open(0, 0);
    j.skip();
    expect(j.publicState().turnId).toBe('p2');
    expect(j.setTurn('p4')).toBeNull();
    expect(j.publicState().turnId).toBe('p4');
    expect(j.setTurn('niemand')).toMatch(/nicht gefunden/);
    j.open(0, 1);
    j.judge(true);
    j.close();
    expect(j.publicState().turnId).toBe('p1'); // nach dem Letzten wieder der Erste
    j.undo();
    expect(j.publicState().turnId).toBe('p4');
    // 75 Punkte: Hälfte wird gerundet
    const b = board();
    b.categories[0].questions[0].value = 75;
    const k = new JeopardyGame(b, () => players);
    k.open(0, 0);
    k.judge(false);
    expect(k.publicState().stealValue).toBe(38);
  });

  it('Zug: geht der Spieler am Zug, wählt der Erste', () => {
    const ps = [...players];
    const k = new JeopardyGame(board(), () => ps);
    k.setTurn('p3');
    ps.splice(2, 1);
    expect(k.publicState().turnId).toBe('p1');
  });

  it('erster Buzzer gewinnt, danach ist gesperrt; Doppelklicks zählen nicht', () => {
    j.open(0, 0);
    expect(j.buzz('p2').ok).toBe(false); // Buzzer noch gesperrt
    j.setBuzzer(true);
    expect(j.buzz('p2')).toEqual({ ok: true, first: true });
    expect(j.buzz('p2').ok).toBe(false);
    expect(j.buzz('p3')).toMatchObject({ ok: false, error: 'Zu spät.' });
    expect(j.publicState().answeringId).toBe('p2');
  });

  it('richtig: Punkte, gespielt, Antwort aufgedeckt', () => {
    j.open(0, 1);
    j.setBuzzer(true);
    j.buzz('p2');
    expect(j.judge(true)).toBeNull();
    const st = j.publicState();
    expect(st.scores.p2).toBe(200);
    expect(st.question?.answer).toBe('Antwort 0/1');
    expect(st.categories[0].tiles[1]).toMatchObject({ played: true, wonBy: 'p2' });
    expect(j.judge(true)).toMatch(/abgeschlossen/);
    j.close();
    expect(j.open(0, 1)).toMatch(/schon gespielt/);
  });

  it('falsch: Abzug, Sperre für diese Frage, andere dürfen weiter; manuelles Antwortrecht', () => {
    j.open(1, 2);
    j.setBuzzer(true);
    j.buzz('p3');
    j.judge(false);
    expect(j.publicState().scores.p3).toBe(-150);
    j.setBuzzer(true);
    expect(j.buzz('p3').ok).toBe(false);
    expect(j.grant('p1')).toBeNull();
    j.judge(false);
    expect(j.publicState().lockedOut).toEqual(['p3', 'p1']);
    j.reveal();
    const st = j.publicState();
    expect(st.question?.answer).toBe('Antwort 1/2');
    expect(st.categories[1].tiles[2].played).toBe(true);
  });

  it('Rückgängig stellt Punkte und Antwortrecht wieder her', () => {
    j.open(0, 0);
    j.setBuzzer(true);
    j.buzz('p1');
    j.judge(false);
    expect(j.publicState().scores.p1).toBe(-50);
    j.undo();
    const st = j.publicState();
    expect(st.scores.p1 ?? 0).toBe(0);
    expect(st.answeringId).toBe('p1');
    expect(j.judge(true)).toBeNull();
    expect(j.publicState().scores.p1).toBe(100);
  });

  it('versehentlich geöffnete Frage wird zurückgelegt, bewertete gilt als gespielt', () => {
    j.open(0, 0);
    j.close();
    expect(j.publicState().categories[0].tiles[0].played).toBe(false);
    j.open(0, 0);
    j.setBuzzer(true);
    j.buzz('p4');
    j.judge(false);
    j.close();
    expect(j.publicState().categories[0].tiles[0].played).toBe(true);
  });

  it('Spielende mit geteilten Plätzen, auch während einer offenen Frage', () => {
    j.adjust('p1', 300);
    j.adjust('p2', 300);
    j.adjust('p3', 100);
    j.open(1, 0);
    expect(j.end()).toBeNull();
    const st = j.publicState();
    expect(st.phase).toBe('final');
    expect(st.question).toBeNull();
    expect(st.final!.map((r) => r.rank)).toEqual([1, 1, 3, 4]);
    expect(st.categories[1].tiles[0].played).toBe(false);
  });

  it('Korrekturen und Zurücksetzen', () => {
    j.setScore('p1', 1234);
    expect(j.publicState().scores.p1).toBe(1234);
    expect(j.adjust('p1', 0)).toMatch(/Ungültig/);
    expect(j.adjust('nobody', 10)).toMatch(/nicht gefunden/);
    j.resetScores();
    expect(j.publicState().scores).toEqual({});
  });

  it('Pause sperrt den Buzzer', () => {
    j.open(0, 0);
    j.setBuzzer(true);
    j.setPaused(true);
    expect(j.buzz('p1').ok).toBe(false);
    expect(j.setBuzzer(true)).toMatch(/pausiert/);
  });

  it('Vorlage bleibt unverändert', () => {
    const b = board();
    const g = new JeopardyGame(b, () => players);
    g.open(0, 0);
    g.setBuzzer(true);
    g.buzz('p1');
    g.judge(true);
    expect(b).toEqual(board());
  });
});

describe('Vollständigkeit', () => {
  it('meldet fehlende Pflichtfelder', () => {
    const b = board(1, 2);
    b.categories[0].questions[1].answer = ' ';
    b.categories[0].questions[0].value = 0;
    const p = boardProblems(b);
    expect(p).toHaveLength(2);
    expect(p[0].what).toContain('Punktwert');
    expect(p[1].what).toContain('Antwort');
  });
});

describe('Board-Speicher', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-'));
    process.env.CUSTOM_DIR = dir;
    process.env.GITHUB_TOKEN = '';
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.CUSTOM_DIR;
  });

  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);

  it('speichert, lädt neu, dupliziert, löscht und räumt Medien auf', async () => {
    const boards = new JeopardyBoards(createStore());
    await boards.ready;
    const media = await boards.uploadMedia(png);
    expect(media.kind).toBe('image');
    expect((await boards.uploadMedia(png)).id).toBe(media.id); // dedupliziert
    const input = board(2, 2) as any;
    input.categories[0].questions[0].image = media.id;
    input.categories[0].questions[0].video = media.id; // falscher Typ → verworfen
    const saved = await boards.save(input);
    expect(saved.id).toMatch(/^[a-z0-9]{12}$/);
    expect(saved.categories[0].questions[0].image).toBe(media.id);
    expect(saved.categories[0].questions[0].video).toBeNull();

    const reloaded = new JeopardyBoards(createStore());
    await reloaded.ready;
    expect(reloaded.get(saved.id)?.categories[0].questions[0].image).toBe(media.id);
    expect(reloaded.mediaFile(media.id)?.mime).toBe('image/png');

    const copy = await reloaded.duplicate(saved.id);
    expect(copy.title).toBe('Testboard (Kopie)');
    expect(copy.categories[0].id).not.toBe(saved.categories[0].id);
    await reloaded.remove(saved.id);
    expect(reloaded.list().map((b) => b.id)).toEqual([copy.id]);
    await reloaded.remove(copy.id);
    expect(reloaded.list()).toEqual([]);
    // frisch hochgeladen → Schonfrist, danach weg
    reloaded.now = () => Date.now() + 7 * 3600_000;
    await reloaded.save(board(1, 1));
    expect(reloaded.mediaFile(media.id)).toBeNull();
  });

  it('lehnt unbekannte Dateitypen und zu große Boards ab', async () => {
    const boards = new JeopardyBoards(createStore());
    await boards.ready;
    await expect(boards.uploadMedia(Buffer.from('<html><script>alert(1)</script></html>'))).rejects.toThrow(/Dateiformat/);
    await expect(boards.save(board(9, 1))).rejects.toThrow(/Höchstens 8 Kategorien/);
    expect(sniffMedia(Buffer.from('ID3\u0003\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000'))).toBe('mp3');
  });
});

describe('Jeopardy-Items', () => {
  function itemBoard(): JBoard {
    const b = board();
    b.categories[0].questions[0].item = 'bowser';
    b.categories[0].questions[1].item = 'oneup';
    b.categories[1].questions[0].item = 'cherry';
    return b;
  }

  it('Richtig auf Item-Feld: Item geht in den Slot, nur die Person sieht welches', () => {
    const j = new JeopardyGame(itemBoard(), () => players);
    expect(j.publicState().items.map((i) => i.id)).toEqual(['bowser', 'oneup', 'cherry']);
    j.open(0, 0);
    expect(j.publicState().question!.hasItem).toBe(true);
    // Die öffentliche Sicht verrät nicht, welches Item auf dem Feld liegt
    expect(JSON.stringify(j.publicState().question)).not.toContain('bowser');
    j.judge(true);
    const pub = j.publicState();
    expect(pub.itemHolders).toEqual(['p1']);
    expect(pub.itemEvent).toMatchObject({ kind: 'gain', playerId: 'p1', itemId: null });
    expect(j.privateState('p1')).toMatchObject({ held: 'bowser', offer: null, gainSeq: 1 });
    expect(j.privateState('p2').held).toBeNull();
    expect(JSON.stringify(pub)).not.toMatch(/"held"/);
  });

  it('Schon ein Item: behalten oder tauschen, das andere fliegt sichtbar raus', () => {
    const j = new JeopardyGame(itemBoard(), () => players);
    j.open(0, 0);
    j.judge(true); // p1 bekommt item1
    j.close();
    j.setTurn('p1');
    j.open(0, 1);
    j.judge(true); // p1 hat schon eins -> Angebot item2
    expect(j.privateState('p1').offer).toEqual({ itemId: 'oneup', oldItemId: 'bowser' });
    expect(j.privateState('p2').offer).toBeNull();
    expect(j.publicState().itemOffer).toBe('p1');
    expect(j.chooseItem('p2', true)).toMatch(/jemand anderes/);
    expect(j.chooseItem('p1', true)).toBeNull();
    expect(j.privateState('p1').held).toBe('oneup');
    const pub = j.publicState();
    expect(pub.itemOffer).toBeNull();
    expect(pub.categories[0].tiles[1].dropped).toBe('bowser');
    expect(pub.itemEvent).toMatchObject({ kind: 'drop', itemId: 'bowser' });
    // Rückgängig stellt das Angebot wieder her
    j.undo();
    expect(j.privateState('p1').offer).toEqual({ itemId: 'oneup', oldItemId: 'bowser' });
    j.chooseItem(null, false); // Host entscheidet: behalten
    expect(j.privateState('p1').held).toBe('bowser');
    expect(j.publicState().categories[0].tiles[1].dropped).toBe('oneup');
  });

  it('Feld ohne richtige Antwort: Item fliegt raus; Items bleiben beim nächsten Board', () => {
    const j = new JeopardyGame(itemBoard(), () => players);
    j.open(1, 0);
    j.reveal();
    expect(j.publicState().categories[1].tiles[0].dropped).toBe('cherry');
    j.close();
    j.open(0, 0);
    j.judge(true);
    j.close();
    const second = board();
    second.id = 'bbbbbbbbbbbb';
    second.categories[0].questions[2].item = 'chomp';
    expect(j.nextBoard(second, true)).toBeNull();
    expect(j.privateState(j.publicState().categories[0].tiles[0].wonBy ?? 'p1').held ?? j.privateState('p2').held).toBeTruthy();
    expect(j.publicState().itemHolders.length).toBe(1);
    expect(j.publicState().items.map((i) => i.id).sort()).toEqual(['bowser', 'cherry', 'chomp', 'oneup']);
  });
});

describe('Jeopardy-Items einsetzen', () => {
  function game() {
    const b = board(2, 3);
    b.categories[0].questions[0].lumaTip = 'Denk an Mario';
    const j = new JeopardyGame(b, () => players);
    j.setTurn('p1');
    return j;
  }
  // Item direkt in den Slot legen (im Spiel kommt es über ein Item-Feld)
  const give = (j: JeopardyGame, pid: string, item: string) => void ((j as unknown as { s: { held: Record<string, string> } }).s.held[pid] = item);
  const score = (j: JeopardyGame, pid: string) => j.publicState().scores[pid] ?? 0;

  it('Bowser-Feld: Ziel geheim, nächste eigene Frage des Ziels nur halbe Punkte', () => {
    const j = game();
    give(j, 'p1', 'bowser');
    expect(j.useItem('p1', 'p1')).toMatch(/selbst/);
    expect(j.useItem('p1', 'p2')).toBeNull();
    expect(j.privateState('p1').held).toBeNull();
    expect(j.publicState().itemUse).toMatchObject({ playerId: 'p1', itemId: 'bowser', targetId: null });
    expect(j.streamState().pending.p2).toEqual(['bowser']);
    j.setTurn('p2');
    j.open(0, 2);
    expect(j.publicState().question!.mods.half).toBe(true);
    j.judge(false); // Abzug bleibt normal: 300er -> -150
    expect(score(j, 'p2')).toBe(-150);
    j.grant('p2');
    j.judge(true); // Gewinn halbiert (beim Klauen-Wert 150 -> 75)
    expect(score(j, 'p2')).toBe(-150 + 150);
    expect(j.streamState().pending.p2).toBeUndefined();
  });

  it('Doppelkirsche und Superstern nur am Zug vor der Feldwahl', () => {
    const j = game();
    give(j, 'p2', 'cherry');
    expect(j.useItem('p2')).toMatch(/am Zug/);
    give(j, 'p1', 'cherry');
    expect(j.useItem('p1')).toBeNull();
    j.open(0, 2);
    j.judge(true);
    expect(score(j, 'p1')).toBe(600);
    j.close();
    j.setTurn('p1');
    give(j, 'p1', 'star');
    expect(j.useItem('p1')).toBeNull();
    j.open(1, 2);
    j.judge(false);
    expect(score(j, 'p1')).toBe(600);
  });

  it('1-UP: erster Fehlversuch kostet nichts, zweiter Versuch zählt', () => {
    const j = game();
    give(j, 'p1', 'oneup');
    expect(j.useItem('p1')).toMatch(/eigene Frage/);
    j.open(0, 1);
    expect(j.useItem('p1')).toBeNull();
    j.judge(false);
    expect(score(j, 'p1')).toBe(0);
    expect(j.publicState().answeringId).toBe('p1');
    j.judge(true);
    expect(score(j, 'p1')).toBe(200);
  });

  it('Blitz: trifft jeden, keine Items, kein Ziel, nächster Fehler doppelt', () => {
    const j = game();
    give(j, 'p1', 'lightning');
    expect(j.useItem('p1')).toBeNull();
    expect(j.publicState().paralyzed.sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
    give(j, 'p2', 'luma');
    expect(j.useItem('p2')).toMatch(/Blitz/);
    give(j, 'p1', 'bowser');
    expect(j.useItem('p1', 'p3')).toMatch(/Blitz/);
    j.setTurn('p2');
    j.open(0, 0);
    j.judge(false);
    expect(score(j, 'p2')).toBe(-100); // 100er: Hälfte 50, doppelt 100
    expect(j.publicState().paralyzed).not.toContain('p2');
    // Klauen: auch doppelt, aber gelähmt bleibt man bis zur eigenen Frage
    expect(j.buzz('p3').ok).toBe(true);
    j.judge(false);
    expect(score(j, 'p3')).toBe(-100); // Klauen: 50, doppelt 100
    expect(j.publicState().paralyzed).toContain('p3');
  });

  it('Boo-Hoo: nicht auf Tintenmine; Kirsche bleibt beim Abgebenden', () => {
    const j = game();
    give(j, 'p2', 'ink');
    j.useItem('p2', { ci: 0, ri: 0 });
    j.open(0, 0);
    give(j, 'p1', 'boo');
    expect(j.useItem('p1', 'p3')).toMatch(/Tintenmine/);
    j.skip();
    j.setTurn('p1');
    give(j, 'p1', 'cherry');
    j.useItem('p1');
    j.open(0, 1);
    give(j, 'p1', 'boo');
    expect(j.useItem('p1', 'p3')).toBeNull();
    expect(j.publicState().question!.mods.cherry).toBe(false);
    expect(j.buzz('p1').ok).toBe(false);
    j.judge(true);
    expect(score(j, 'p3')).toBe(200);
    expect(j.streamState().pending.p1).toEqual(['cherry']);
  });

  it('Boo-Hoo: Frage geht an jemand anderen, danach geht der Zug normal weiter', () => {
    const j = game();
    j.open(0, 1);
    give(j, 'p1', 'boo');
    expect(j.useItem('p1', 'p3')).toBeNull();
    const pub = j.publicState();
    expect(pub.answeringId).toBe('p3');
    expect(pub.itemUse!.targetId).toBe('p3');
    j.judge(true);
    expect(score(j, 'p3')).toBe(200);
    expect(score(j, 'p1')).toBe(0);
    j.close();
    expect(j.publicState().turnId).toBe('p2');
  });

  it('Luma: Felder und Tipp erst sichtbar, wenn Luma eingesetzt ist', () => {
    const j = game();
    expect(j.publicState().categories[0].tiles[0].luma).toBeFalsy();
    give(j, 'p3', 'luma');
    expect(j.useItem('p3')).toBeNull();
    expect(j.publicState().luma).toBe(true);
    expect(j.publicState().categories[0].tiles[0].luma).toBe(true);
    j.open(0, 0);
    expect(j.publicState().question!.lumaTip).toBe('Denk an Mario');
    give(j, 'p4', 'ink');
    expect(j.useItem('p4', { ci: 1, ri: 1 })).toMatch(/Frage offen/);
  });

  it('Tintenmine: nur Leger und Streamview sehen sie, Feld bekommt 10 Sekunden', () => {
    const j = game();
    give(j, 'p2', 'ink');
    expect(j.useItem('p2', { ci: 1, ri: 1 })).toBeNull();
    expect(j.privateState('p2').mines).toEqual([{ ci: 1, ri: 1 }]);
    expect(j.privateState('p1').mines).toEqual([]);
    expect(j.streamState().mines).toEqual([{ ci: 1, ri: 1, by: 'p2' }]);
    expect(JSON.stringify(j.publicState())).not.toMatch(/"mines"/);
    j.open(1, 1);
    const q = j.publicState().question!;
    expect(q.mods.mine).toBe(true);
    expect(q.timer).toMatchObject({ durationMs: 10000, ink: true });
  });

  it('Kettenhund: beginnt der Zug des Ziels, geht automatisch ein Feld auf', () => {
    const j = game();
    give(j, 'p1', 'chomp');
    expect(j.useItem('p1', 'p3')).toBeNull();
    expect(j.publicState().phase).toBe('board');
    j.setTurn('p3');
    const pub = j.publicState();
    expect(pub.phase).toBe('question');
    expect(pub.chompRun).toMatchObject({ targetId: 'p3' });
    expect(pub.chompRun!.path.length).toBe(2);
    expect(pub.question!.ownerId).toBe('p3');
    expect(pub.question!.mods.chomp).toBe(true);
  });

  it('Auge der Wahrheit: nur die Person und die Streamview sehen die Frage', () => {
    const j = game();
    give(j, 'p1', 'lens');
    expect(j.useItem('p1')).toBeNull();
    expect(j.publicState().lensBy).toBe('p1');
    expect(j.publicState().lensShown).toBe(false);
    expect(j.lensShow(1, 2)).toBeNull();
    expect(j.privateState('p1').lens).toMatchObject({ question: 'Frage 1/2', value: 300 });
    expect(j.privateState('p2').lens).toBeNull();
    expect(j.publicState().lensShown).toBe(true);
    expect(j.streamState().lens).not.toBeNull();
    expect(JSON.stringify(j.publicState())).not.toContain('Frage 1/2');
    j.open(0, 0);
    expect(j.publicState().lensBy).toBeNull();
  });

  it('Host-Timer: 5/10/15/20 Sekunden, sonst Fehler', () => {
    const j = game();
    j.open(0, 0);
    expect(j.setTimer(7)).toMatch(/Ungültig/);
    expect(j.setTimer(10)).toBeNull();
    expect(j.publicState().question!.timer).toMatchObject({ durationMs: 10000, ink: false });
    expect(j.setTimer(null)).toBeNull();
    expect(j.publicState().question!.timer).toBeNull();
  });
});

describe('Ton/Video-Steuerung durch den Host', () => {
  it('Abspielen, Pause, Springen, Lautstärke und von vorn', () => {
    const b = board(1, 1);
    b.categories[0].questions[0].video = 'abcdefghabcdefgh.webm';
    const g = new JeopardyGame(b, () => players);
    let t = 1000;
    g.now = () => t;
    g.open(0, 0);
    const m = () => g.publicState().question!.media;
    expect(g.media('play')).toBeNull();
    expect(m()).toMatchObject({ playing: true, pos: 0, at: 1000, volume: 1 });
    t = 6000; // 5 s gelaufen
    g.media('pause');
    expect(m()).toMatchObject({ playing: false, pos: 5 });
    g.media({ seek: 42.5 });
    expect(m()).toMatchObject({ playing: false, pos: 42.5 });
    g.media('play');
    t = 8000;
    g.media({ volume: 0.4 });
    expect(m()).toMatchObject({ playing: true, pos: 44.5, volume: 0.4 });
    g.media({ volume: 7 });
    expect(m().volume).toBe(1);
    g.media('restart');
    expect(m()).toMatchObject({ playing: true, pos: 0, volume: 1 });
    expect(g.media({ seek: 'x' })).toMatch(/Ungültig/);
    expect(g.media({ seek: -3 })).toBeNull();
    expect(m().pos).toBe(0);
  });
});

describe('Countdown-Felder', () => {
  const WORDS = ['weiblich', 'adlig', 'blond', 'pink', 'Schloss'];
  const PX = ['a', 'b', 'c', 'd', 'e'].map((x) => `data:image/png;base64,${x.repeat(8)}`);
  let t = 1000;
  let j: JeopardyGame;
  let b: JBoard;
  const make = (over: Partial<JBoard> = {}) => {
    b = { ...board(), ...over };
    b.categories[0].questions[2].clue = { ...emptyClue('words'), words: WORDS }; // Feld zeigt 300
    b.categories[0].questions[1].clue = { ...emptyClue('pixel'), levels: PX, levelsOf: 'x.png', ratio: 1.5 };
    b.categories[0].questions[1].image = 'abcdefabcdefabcd.png';
    t = 1000;
    const g = new JeopardyGame(b, () => players);
    g.now = () => t;
    return g;
  };
  /** Wie der Server: bis zum Zeitpunkt t alle fälligen Stufen abarbeiten. */
  const go = (ms: number) => {
    const end = t + ms;
    for (let due = j.clueNextAt(); due !== null && due <= end; due = j.clueNextAt()) {
      t = due;
      expect(j.tickClue(due)).toBe(true);
    }
    t = end;
  };
  const q = () => j.publicState().question!;
  const run = () => j.clueControl('run');
  const hint = (i: number) => j.clueControl({ hint: i });
  const give = (pid: string, item: string) => ((j as any).s.held[pid] = item);
  beforeEach(() => void (j = make()));

  it('gehört niemandem: alle dürfen buzzern, Punkte sinken mit dem Balken, Hinweise kommen nur vom Host', () => {
    j.open(0, 2);
    expect(j.publicState().answeringId).toBeNull();
    expect(j.buzz('p2').ok).toBe(false); // noch nicht gestartet
    expect(JSON.stringify(j.publicState())).not.toContain('weiblich');
    expect(run()).toBeNull();
    expect(q().clue).toMatchObject({ phase: 0, words: [], running: true, steps: [500, 400, 300, 200, 100] });
    go(8000 * 2 + 10);
    expect(q().clue).toMatchObject({ phase: 2, words: [] }); // ohne Klick kein Hinweis
    hint(0);
    hint(2); // Reihenfolge frei
    expect(q().clue).toMatchObject({ phase: 2, shown: [0, 2], words: ['weiblich', 'blond'] });
    expect(JSON.stringify(j.publicState())).not.toContain('adlig');
    hint(2); // verklickt: wieder verbergen
    expect(q().clue!.words).toEqual(['weiblich']);
    expect(j.buzz('p3').ok).toBe(true);
    go(20_000); // Balken steht, solange geantwortet wird
    j.judge(true);
    expect(j.publicState().scores.p3).toBe(300);
    j.close();
    expect(j.publicState().turnId).toBe('p2'); // Zug geht reihum weiter, egal wer gewonnen hat
  });

  it('der Feldwert zählt nicht, falsch kostet die halbe Stufe die anderen dürfen weiter buzzern, den Balken setzt der Host fort', () => {
    j.open(0, 2);
    run();
    go(1000);
    j.buzz('p1');
    j.judge(false);
    let st = j.publicState();
    expect(st.scores.p1).toBe(-250);
    expect(st.steal).toBe(false);
    expect(st.buzzer).toBe('open');
    expect(st.question!.clue!.running).toBe(false);
    expect(j.buzz('p1').ok).toBe(false);
    go(60_000);
    expect(q().clue!.phase).toBe(0);
    run();
    go(7000);
    expect(q().clue!.phase).toBe(1);
    j.buzz('p2');
    j.judge(true);
    st = j.publicState();
    expect(st.scores.p2).toBe(400);
  });

  it('leerer Balken schließt den Buzzer, der Host kann für die letzten Punkte wieder öffnen', () => {
    j.open(0, 2);
    run();
    go(60_000);
    expect(j.publicState().buzzer).toBe('locked');
    expect(q().clue).toMatchObject({ done: true, running: false, phase: 4 });
    expect(j.buzz('p2').ok).toBe(false);
    expect(run()).toMatch(/leer/);
    j.setBuzzer(true);
    expect(j.clueNextAt()).toBeNull();
    expect(j.buzz('p2').ok).toBe(true);
    j.judge(true);
    expect(j.publicState().scores.p2).toBe(100);
  });

  it('Pause, Brett zeigen, Sperren und Rückgängig halten den Balken an', () => {
    j.open(0, 2);
    run();
    go(9000);
    j.setPaused(true);
    go(50_000);
    expect(q().clue!.phase).toBe(1);
    j.setPaused(false);
    run();
    j.peek(true);
    go(50_000);
    expect(q().clue!.phase).toBe(1);
    run();
    expect(q().peek).toBe(false);
    j.buzz('p2');
    j.judge(false);
    run();
    go(8000);
    j.undo();
    expect(q().clue).toMatchObject({ phase: 1, running: false });
    expect(j.publicState().answeringId).toBe('p2');
    expect(j.publicState().scores.p2 ?? 0).toBe(0);
  });

  it('Host pausiert nur den Balken: Buzzer bleibt frei, die Punkte bleiben stehen', () => {
    j.open(0, 2);
    expect(hint(0)).toBeNull(); // geht auch vor dem Start
    expect(j.buzz('p2').ok).toBe(false);
    run();
    go(9000);
    j.clueControl('pause');
    go(50_000);
    expect(q().clue).toMatchObject({ phase: 1, running: false });
    expect(j.publicState().buzzer).toBe('open');
    run();
    go(8000);
    expect(q().clue!.phase).toBe(2);
    j.clueControl('pause');
    expect(j.buzz('p2').ok).toBe(true);
    expect(run()).toMatch(/Bewerte/);
    j.judge(true);
    expect(j.publicState().scores.p2).toBe(300);
    expect(q().clue!.words).toEqual(WORDS); // aufgelöst: alle Hinweise
    expect(hint(1)).toMatch(/abgeschlossen/);
  });

  it('nur der Buzzer frei: der Balken bleibt stehen; ungültige Aktionen werden abgelehnt', () => {
    j.open(0, 2);
    j.setBuzzer(true);
    go(60_000);
    expect(q().clue).toMatchObject({ phase: 0, running: false });
    for (const a of [{ hint: 5 }, { hint: -1 }, { hint: 1.5 }, 'x', null, {}]) expect(j.clueControl(a)).toMatch(/Ungültig/);
    j.close();
    j.open(0, 0);
    expect(run()).toMatch(/kein Countdown-Feld/);
  });

  it('Pixelbild: das echte Bild kommt erst beim Auflösen', () => {
    j.open(0, 1);
    expect(q().clue!.pixel).toBeNull();
    run();
    hint(0);
    expect(q().clue!.pixel).toBe(PX[0]);
    go(8000 * 4 + 1);
    expect(q().clue!.pixel).toBe(PX[0]);
    hint(4);
    expect(q().clue).toMatchObject({ pixel: PX[4], shown: [4] });
    expect(JSON.stringify(j.publicState())).not.toContain('abcdefabcdefabcd');
    j.reveal();
    expect(q().image!.id).toBe('abcdefabcdefabcd.png');
  });

  it('gestartetes Feld ist verbraucht, ungestartetes lässt sich zurücklegen', () => {
    j.open(0, 2);
    j.close();
    expect(j.publicState().categories[0].tiles[2].played).toBe(false);
    j.open(0, 2);
    hint(0);
    j.close();
    expect(j.publicState().categories[0].tiles[2].played).toBe(true);
    j.open(0, 1);
    run();
    j.close();
    expect(j.publicState().categories[0].tiles[1].played).toBe(true);
  });

  it('doppelte Punkte: Stufen verdoppelt', () => {
    j.nextBoard({ ...b, id: 'bbbbbbbbbbbb' }, true);
    j.open(0, 2);
    expect(q().clue!.steps).toEqual([1000, 800, 600, 400, 200]);
  });

  it('Items: Kirsche, Stern und Bowser bleiben für die nächste normale Frage', () => {
    for (const it of ['cherry', 'star']) {
      give('p1', it);
      expect(j.useItem('p1')).toBeNull();
    }
    give('p2', 'bowser');
    expect(j.useItem('p2', 'p1')).toBeNull();
    j.open(0, 2);
    expect(q().mods).toMatchObject({ half: false, cherry: false, star: false });
    run();
    j.buzz('p1');
    j.judge(true);
    expect(j.publicState().scores.p1).toBe(500);
    expect(j.streamState().pending.p1.sort()).toEqual(['bowser', 'cherry', 'star']);
    j.close();
    j.setTurn('p1');
    j.open(1, 0);
    expect(q().mods).toMatchObject({ half: true, cherry: true, star: true });
  });

  it('Items: 1-UP und Boo-Hoo gehen nicht und bleiben erhalten', () => {
    give('p1', 'oneup');
    give('p2', 'boo');
    j.open(0, 2);
    run();
    j.buzz('p1');
    expect(j.useItem('p1')).toMatch(/Countdown-Feld/);
    expect(j.useItem('p2', 'p3')).toMatch(/Countdown-Feld/);
    expect(j.privateState('p1').held).toBe('oneup');
  });

  it('Items: Blitz verdoppelt den Abzug und bleibt bis zur eigenen normalen Frage', () => {
    give('p2', 'lightning');
    j.useItem('p2');
    j.open(0, 2);
    run();
    j.buzz('p1');
    j.judge(false);
    expect(j.publicState().scores.p1).toBe(-500);
    expect(j.publicState().paralyzed).toContain('p1');
  });

  it('Items: Tintenmine lässt den ganzen Balken in 10 Sekunden ablaufen', () => {
    give('p2', 'ink');
    j.useItem('p2', { ci: 0, ri: 2 });
    j.open(0, 2);
    expect(q().timer).toBeNull();
    expect(q().clue!.stepMs).toBe(2000);
    run();
    go(10_000);
    expect(q().clue!.done).toBe(true);
  });

  it('Items: Kettenhund darf ein Countdown-Feld schnappen, Start erst nach der Animation', () => {
    b.categories[0].questions = [b.categories[0].questions[2]];
    b.categories = [b.categories[0]];
    j = new JeopardyGame(b, () => players);
    j.now = () => t;
    give('p2', 'chomp');
    j.useItem('p2', 'p1');
    expect(j.phase).toBe('question');
    expect(run()).toMatch(/Kettenhund/);
    t += 6300;
    expect(run()).toBeNull();
    expect(j.buzz('p4').ok).toBe(true);
  });

  it('Items: Auge der Wahrheit zeigt nur den ersten Hinweis, Luma-Tipp erst nach dem Start', () => {
    b.categories[0].questions[2].lumaTip = 'Peachs Tipp';
    j = new JeopardyGame(b, () => players);
    j.now = () => t;
    give('p1', 'lens');
    j.useItem('p1');
    j.lensShow(0, 2);
    expect(j.privateState('p1').lens!.clue).toMatchObject({ kind: 'words', word: 'weiblich' });
    expect(JSON.stringify(j.privateState('p1'))).not.toContain('adlig');
    j.lensClose();
    give('p3', 'luma');
    j.useItem('p3');
    j.open(0, 2);
    expect(q().lumaTip).toBeNull();
    run();
    expect(q().lumaTip).toBe('Peachs Tipp');
  });

  it('Items: Itembox geht an den, der richtig buzzert, sonst fliegt sie raus', () => {
    b.categories[0].questions[2].item = 'star';
    j = new JeopardyGame(b, () => players);
    j.open(0, 2);
    run();
    j.buzz('p4');
    j.judge(true);
    expect(j.privateState('p4').held).toBe('star');
  });

  it('Teams: nach einer falschen Antwort ist das ganze Team gesperrt', () => {
    const team = players.map((p, i) => ({ ...p, teamId: i < 2 ? 'a' : 'b' }));
    j = new JeopardyGame(b, () => team);
    j.open(0, 2);
    run();
    j.buzz('p2');
    j.judge(false);
    expect(j.buzz('p1').ok).toBe(false);
    expect(j.buzz('p3').ok).toBe(true);
  });

  it('Vollständigkeit und Speichern: fünf Hinweise Pflicht, fremde Pixeldaten fliegen raus', async () => {
    const boards = new JeopardyBoards({ kind: 'local', loadAll: async () => new Map(), commit: async () => {} } as any);
    await boards.ready;
    const raw = board(1, 2);
    raw.categories[0].questions[0].question = '';
    raw.categories[0].questions[0].clue = { ...emptyClue('words'), words: ['a', 'b', ' ', 'd'] };
    raw.categories[0].questions[1].clue = { ...emptyClue('pixel'), levels: ['javascript:1', ...PX.slice(1)], levelsOf: 'x.png', seconds: 999 };
    const saved = boards.normalize(raw, 'aaaaaaaaaaaa', 1);
    expect(saved.categories[0].questions[0].clue!.words).toEqual(['a', 'b', '', 'd', '']);
    expect(saved.categories[0].questions[1].clue).toMatchObject({ levels: [], levelsOf: null, seconds: 8 });
    expect(boardProblems(saved).map((p) => p.what)).toEqual(['2 Hinweise', 'Bild']);
  });

  it('Schärfe: begrenzt und gerundet, Stufen mit alter Schärfe zählen nicht, ältere Boards bleiben gültig', async () => {
    const boards = new JeopardyBoards({ kind: 'local', loadAll: async () => new Map(), commit: async () => {} } as any);
    await boards.ready;
    const img = 'a'.repeat(16) + '.png';
    const clue = (c: object) => {
      const raw = board(1, 1);
      raw.categories[0].questions[0].image = img;
      raw.categories[0].questions[0].clue = { ...emptyClue('pixel'), levels: PX, levelsOf: img, ...c };
      return boards.normalize(raw, 'aaaaaaaaaaaa', 1, true).categories[0].questions[0];
    };
    expect(clue({ sharp: 99 }).clue!.sharp).toBe(2.5);
    expect(clue({ sharp: 0.01 }).clue!.sharp).toBe(0.5);
    expect(clue({ sharp: 1.5000001, levelsSharp: 1.5 }).clue).toMatchObject({ sharp: 1.5, levels: PX });
    expect(clue({ sharp: 1.5, levelsSharp: 1 }).clue!.levels).toEqual([]);
    expect(clue({ sharp: undefined, levelsSharp: undefined }).clue).toMatchObject({ sharp: 1, levels: PX });
  });
});
