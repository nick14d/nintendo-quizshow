import { describe, expect, it, beforeEach } from 'vitest';
import { Game } from '../../server/game';

function setup(n = 4, hearts = 3) {
  const g = new Game('TESTCODE');
  let t = 1_000_000;
  g.now = () => t;
  const advance = (ms: number) => (t += ms);
  g.updateSettings({ heartsPerPlayer: hearts, categoryPlan: ['mk8dx', 'smash', 'powerups', 'mkworld', 'mk8dx'] });
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const p = g.addPlayer(`p${i}`, `tok${i}`, `Spieler ${i + 1}`);
    if (typeof p === 'string') throw new Error(p);
    ids.push(p.id);
  }
  return { g, ids, advance };
}

describe('Beitritt', () => {
  it('lehnt doppelte und leere Namen ab', () => {
    const { g } = setup(1);
    expect(g.addPlayer('x', 't', 'spieler 1')).toMatch(/schon vergeben/);
    expect(g.addPlayer('x', 't', '   ')).toBe('Bitte gib einen Namen ein.');
  });
  it('kürzt Namen und entfernt Steuerzeichen', () => {
    const g = new Game('AAAAAAAA');
    const p = g.addPlayer('x', 't', '  Max\u0000  Mustermann mit sehr langem Namen ');
    expect(typeof p).toBe('object');
    expect((p as any).name).toBe('Max Mustermann mit s');
  });
  it('respektiert geschlossenen Beitritt', () => {
    const { g } = setup(1);
    g.updateSettings({ joinOpen: false });
    expect(g.addPlayer('y', 'ty', 'Neu')).toMatch(/geschlossen/);
  });
});

describe('Spielerfarben', () => {
  it('vergibt beim Beitritt freie Farben und erlaubt eindeutige Wahl vor der Runde', () => {
    const { g, ids } = setup(3);
    expect(g.publicState().players.map((p) => p.color)).toEqual([0, 1, 2]);
    expect(g.setColor(ids[0], 1)).toMatch(/vergeben/);
    expect(g.setColor(ids[0], 16)).toMatch(/Ungültig/);
    expect(g.setColor(ids[0], 1.5)).toMatch(/Ungültig/);
    expect(g.setColor(ids[0], 7)).toBeNull();
    expect(g.getPlayer(ids[0])!.color).toBe(7);
    // freigewordene Farbe 0 bekommt der nächste Neue
    const n = g.addPlayer('n', 'tn', 'Neu');
    expect((n as any).color).toBe(0);
  });
  it('sperrt Farbwechsel während einer Runde', () => {
    const { g, ids } = setup(2);
    expect(g.startGame()).toBeNull();
    expect(g.setColor(ids[0], 5)).toMatch(/nur in der Lobby/);
  });
});

describe('Spielablauf', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
    expect(ctx.g.startGame()).toBeNull();
  });

  it('startet mit Spieler 1 und voller Herzanzahl', () => {
    const s = ctx.g.publicState();
    expect(s.phase).toBe('round');
    expect(s.round!.turnPlayerId).toBe(ctx.ids[0]);
    expect(s.players.every((p) => p.hearts === 3)).toBe(true);
    expect(s.round!.gameIndex).toBe(0);
  });

  it('richtige Antwort markiert Feld und wechselt zum nächsten Spieler', () => {
    expect(ctx.g.markCorrect('mario')).toBeNull();
    const s = ctx.g.publicState();
    const f = s.round!.fields.find((x) => x.id === 'mario')!;
    expect(f.name).toBe('Mario');
    expect(f.usedBy).toBe(ctx.ids[0]);
    expect(s.round!.turnPlayerId).toBe(ctx.ids[1]);
    expect(s.round!.lastEvent!.type).toBe('correct');
    expect(s.round!.history).toHaveLength(1);
  });

  it('verhindert doppelte Antworten', () => {
    ctx.g.markCorrect('mario');
    expect(ctx.g.markCorrect('mario')).toMatch(/bereits/);
    expect(ctx.g.publicState().round!.turnPlayerId).toBe(ctx.ids[1]);
  });

  it('falsche Antwort kostet ein Herz und wechselt den Spieler', () => {
    ctx.g.markWrong();
    const s = ctx.g.publicState();
    expect(s.players[0].hearts).toBe(2);
    expect(s.round!.turnPlayerId).toBe(ctx.ids[1]);
    expect(s.round!.lastEvent!.type).toBe('wrong');
  });

  it('überspringt ausgeschiedene Spieler', () => {
    // Spieler 2 (Index 1) verliert alle Herzen
    for (let i = 0; i < 3; i++) {
      ctx.g.setTurn(ctx.ids[1]);
      ctx.g.markWrong();
    }
    const p1 = ctx.g.getPlayer(ctx.ids[1])!;
    expect(p1.eliminated).toBe(true);
    ctx.g.setTurn(ctx.ids[0]);
    ctx.g.markCorrect('luigi');
    expect(ctx.g.publicState().round!.turnPlayerId).toBe(ctx.ids[2]);
    ctx.g.markCorrect('peach');
    ctx.g.markCorrect('daisy');
    expect(ctx.g.publicState().round!.turnPlayerId).toBe(ctx.ids[0]);
  });

  it('beendet die Runde nicht von selbst, wenn alle ausgeschieden sind: Host deckt auf und zeigt das Ergebnis', () => {
    // Reihum falsch: Reihenfolge des Ausscheidens 0,1,2,3 in der dritten Runde
    for (let i = 0; i < 12; i++) ctx.g.markWrong();
    let s = ctx.g.publicState();
    expect(s.phase).toBe('round');
    expect(s.round!.over).toBe('allEliminated');
    expect(s.round!.turnPlayerId).toBeNull();
    expect(ctx.g.markWrong()).not.toBeNull();
    // Felder bleiben verdeckt, bis der Host sie aufdeckt
    expect(s.round!.fields.every((f) => !f.name)).toBe(true);
    expect(ctx.g.revealField('mario')).toBeNull();
    s = ctx.g.publicState();
    const mario = s.round!.fields.find((f) => f.id === 'mario')!;
    expect(mario.name).toBeTruthy();
    expect(mario.revealed).toBe(true);
    expect(mario.usedBy).toBeUndefined();
    expect(s.round!.usedCount).toBe(0);
    expect(ctx.g.revealAll()).toBeNull();
    expect(ctx.g.publicState().round!.fields.every((f) => f.name)).toBe(true);
    expect(ctx.g.endRound()).toBeNull();
    s = ctx.g.publicState();
    expect(s.phase).toBe('roundResult');
    expect(s.lastResult!.reason).toBe('allEliminated');
    expect(s.lastResult!.winnerIds).toEqual([ctx.ids[3]]);
    expect(s.gamesPlayed).toBe(1);
  });

  it('Option: Runde endet bei einem Überlebenden', () => {
    const { g, ids } = setup(3, 1);
    g.updateSettings({ endWhenOneLeft: true });
    g.startGame();
    g.markWrong();
    expect(g.phase).toBe('round');
    g.markWrong();
    expect(g.phase).toBe('round');
    expect(g.publicState().round!.over).toBe('oneLeft');
    g.endRound();
    expect(g.phase).toBe('roundResult');
    expect(g.results[0].reason).toBe('oneLeft');
    expect(g.results[0].winnerIds).toEqual([ids[2]]);
  });

  it('beendet die Runde, wenn alle Felder verwendet sind', () => {
    const fields = ctx.g.hostState('k').roundFields!;
    for (const f of fields) expect(ctx.g.markCorrect(f.id)).toBeNull();
    expect(ctx.g.publicState().round!.over).toBe('allUsed');
    expect(ctx.g.phase).toBe('round');
    ctx.g.endRound();
    const s = ctx.g.publicState();
    expect(s.phase).toBe('roundResult');
    expect(s.lastResult!.reason).toBe('allUsed');
  });

  it('Aufdecken geht erst nach Rundenende; Rückholen eines Spielers setzt die Runde fort', () => {
    expect(ctx.g.revealField('mario')).not.toBeNull();
    for (let i = 0; i < 12; i++) ctx.g.markWrong();
    expect(ctx.g.publicState().round!.over).toBe('allEliminated');
    expect(ctx.g.adjustHearts(ctx.ids[2], 1)).toBeNull();
    const r = ctx.g.publicState().round!;
    expect(r.over).toBeNull();
    expect(r.turnPlayerId).toBe(ctx.ids[2]);
    // Rückgängig holt den Endzustand zurück
    ctx.g.undo();
    expect(ctx.g.publicState().round!.over).toBe('allEliminated');
  });

  it('Rückgängig stellt Herzen, Feld und Zug wieder her', () => {
    ctx.g.markCorrect('mario');
    ctx.g.markWrong();
    expect(ctx.g.getPlayer(ctx.ids[1])!.hearts).toBe(2);
    ctx.g.undo();
    expect(ctx.g.getPlayer(ctx.ids[1])!.hearts).toBe(3);
    expect(ctx.g.publicState().round!.turnPlayerId).toBe(ctx.ids[1]);
    ctx.g.undo();
    expect(ctx.g.publicState().round!.fields.find((f) => f.id === 'mario')!.name).toBeUndefined();
    expect(ctx.g.publicState().round!.turnPlayerId).toBe(ctx.ids[0]);
    expect(ctx.g.undo()).not.toBeNull();
  });

  it('Rückgängig nach manuellem Rundenende öffnet die Runde wieder', () => {
    ctx.g.endRound();
    expect(ctx.g.phase).toBe('roundResult');
    ctx.g.undo();
    expect(ctx.g.phase).toBe('round');
    expect(ctx.g.results).toHaveLength(0);
    expect(ctx.g.getPlayer(ctx.ids[0])!.roundWins).toBe(0);
  });

  it('nächstes Spiel nutzt die nächste Kategorie und setzt Herzen zurück', () => {
    ctx.g.markWrong();
    ctx.g.endRound();
    expect(ctx.g.startNextGame()).toBeNull();
    const s = ctx.g.publicState();
    expect(s.round!.categoryId).toBe('smash');
    expect(s.round!.gameIndex).toBe(1);
    expect(s.players.every((p) => p.hearts === 3 && !p.eliminated)).toBe(true);
    expect(s.round!.usedCount).toBe(0);
  });

  it('Gesamtwertung nach allen Spielen nutzt konfigurierbare Gewichte', () => {
    expect(ctx.g.updateSettings({ totalGames: 2 })).toMatch(/gesperrt/);
    ctx.g.resetSession();
    ctx.g.updateSettings({ totalGames: 2 });
    ctx.g.startGame();
    // Spiel 1: Spieler 1 verliert ein Herz → Gleichstand der anderen
    ctx.g.markWrong();
    ctx.g.endRound();
    ctx.g.startNextGame();
    ctx.g.adjustPoints(ctx.ids[0], 10);
    ctx.g.endRound();
    expect(ctx.g.startNextGame()).toMatch(/Alle Spiele/);
    ctx.g.updateSettings({ scoring: { roundWin: 0, heart: 0, point: 1 } });
    expect(ctx.g.showFinal()).toBeNull();
    const rows = ctx.g.publicState().finalRows!;
    expect(rows[0].playerId).toBe(ctx.ids[0]);
    ctx.g.phase = 'roundResult';
    ctx.g.updateSettings({ scoring: { roundWin: 5, heart: 1, point: 0 } });
    const rows2 = ctx.g.finalRows();
    expect(rows2[0].playerId).not.toBe(ctx.ids[0]);
  });

  it('Punkte und Herzen sind unabhängig', () => {
    ctx.g.adjustPoints(ctx.ids[0], 5);
    ctx.g.adjustHearts(ctx.ids[0], -1);
    const p = ctx.g.getPlayer(ctx.ids[0])!;
    expect(p.points).toBe(5);
    expect(p.hearts).toBe(2);
    ctx.g.setPoints(ctx.ids[0], 42);
    expect(p.points).toBe(42);
    expect(p.hearts).toBe(2);
  });

  it('Herz-Korrektur auf 0 eliminiert, Herz hinzufügen reaktiviert', () => {
    ctx.g.adjustHearts(ctx.ids[0], -3);
    expect(ctx.g.getPlayer(ctx.ids[0])!.eliminated).toBe(true);
    expect(ctx.g.publicState().round!.turnPlayerId).toBe(ctx.ids[1]);
    ctx.g.adjustHearts(ctx.ids[0], 1);
    expect(ctx.g.getPlayer(ctx.ids[0])!.eliminated).toBe(false);
  });

  it('kritische Einstellungen sind während der Runde gesperrt', () => {
    expect(ctx.g.updateSettings({ heartsPerPlayer: 5 })).toMatch(/gesperrt/);
    expect(ctx.g.updateSettings({ countdownSeconds: 15 })).toBeNull();
    // laufendes Spiel darf nicht umgeplant werden
    ctx.g.updateSettings({ categoryPlan: ['powerups', 'powerups', 'powerups', 'powerups', 'powerups'] });
    expect(ctx.g.settings.categoryPlan[0]).toBe('mk8dx');
    expect(ctx.g.settings.categoryPlan[1]).toBe('powerups');
  });

  it('Reihenfolge ändern und Spieler überspringen', () => {
    ctx.g.movePlayer(ctx.ids[2], -1);
    expect(ctx.g.players.map((p) => p.id)).toEqual([ctx.ids[0], ctx.ids[2], ctx.ids[1], ctx.ids[3]]);
    ctx.g.skipTurn();
    expect(ctx.g.publicState().round!.turnPlayerId).toBe(ctx.ids[2]);
  });

  it('Pause blockiert Antworten', () => {
    ctx.g.setPaused(true);
    expect(ctx.g.markCorrect('mario')).toMatch(/pausiert/);
    ctx.g.setPaused(false);
    expect(ctx.g.markCorrect('mario')).toBeNull();
  });
});

describe('Countdown', () => {
  it('läuft serverseitig ab und kann gestoppt/zurückgesetzt werden', () => {
    const { g, advance } = setup(2);
    g.updateSettings({ countdownSeconds: 5 });
    g.startGame();
    g.countdownStart();
    expect(g.publicState().round!.countdown.status).toBe('running');
    advance(2000);
    g.countdownStop();
    const cd = g.publicState().round!.countdown;
    expect(cd.status).toBe('paused');
    expect(cd.remainingMs).toBe(3000);
    g.countdownStart();
    advance(2999);
    expect(g.tickCountdown()).toBe(false);
    advance(1);
    expect(g.tickCountdown()).toBe(true);
    expect(g.publicState().round!.countdown.status).toBe('expired');
    expect(g.publicState().round!.lastEvent!.type).toBe('timeout');
    // Host entscheidet: falsch
    g.markWrong();
    expect(g.publicState().round!.countdown.status).toBe('idle');
    g.countdownStart();
    g.countdownReset();
    expect(g.publicState().round!.countdown.status).toBe('idle');
  });
});

describe('Datenschutz der Streamview', () => {
  it('verrät keine Namen unbenutzter Felder', () => {
    const { g } = setup(2);
    g.startGame();
    g.markCorrect('mario');
    const json = JSON.stringify(g.publicState());
    expect(json).toContain('"Mario"');
    expect(json).not.toContain('Luigi');
    expect(json).not.toContain('Waluigi');
    expect(json).not.toContain('tok0');
    expect(json).not.toContain('categoryPlan');
  });
});

describe('Wiedereinstieg', () => {
  it('übernimmt den Platz einer getrennten Person mit Herzen und Punkten', () => {
    const { g, ids } = setup(2);
    g.startGame();
    g.adjustPoints(ids[0], 7);
    g.markWrong();
    const p = g.getPlayer(ids[0])!;
    p.connected = true;
    expect(g.reclaimPlayer('spieler 1', 'neu')).toBeNull(); // verbunden → kein Übernehmen
    p.connected = false;
    const r = g.reclaimPlayer('Spieler 1', 'neu')!;
    expect(r.id).toBe(ids[0]);
    expect(r.points).toBe(7);
    expect(r.hearts).toBe(2);
    expect(g.findByToken('tok0')).toBeUndefined();
    expect(g.findByToken('neu')!.id).toBe(ids[0]);
  });
});

describe('Zufällige Anordnung', () => {
  it('mischt die Felder pro Spiel, Host-Liste bleibt geordnet', () => {
    const { g } = setup(2);
    g.startGame();
    const pub = g.publicState().round!.fields.map((f) => f.id);
    const host = g.hostState('k').roundFields!.map((f) => f.id);
    expect([...pub].sort()).toEqual([...host].sort());
    expect(pub).not.toEqual(host); // 50! Möglichkeiten – Gleichheit praktisch ausgeschlossen
    expect(host[0]).toBe('mario');
  });
});

describe('Herzen pro Spiel', () => {
  it('nutzt die Herzen aus dem Plan, sonst den Standard', () => {
    const { g, ids } = setup(2, 3);
    g.updateSettings({ heartsPlan: [2, null, 5, null, null] });
    g.startGame();
    expect(g.getPlayer(ids[0])!.hearts).toBe(2);
    expect(g.publicState().players[0].maxHearts).toBe(2);
    g.markWrong();
    g.endRound();
    expect(g.results[0].rows[0].maxHearts).toBe(2);
    // Plan für kommende Spiele ist zwischen den Spielen änderbar, das gespielte bleibt gesperrt
    expect(g.updateSettings({ heartsPlan: [4, 1, 5, null, null] })).toBeNull();
    expect(g.settings.heartsPlan.slice(0, 2)).toEqual([2, 1]);
    g.startNextGame();
    expect(g.getPlayer(ids[1])!.hearts).toBe(1);
    g.endRound();
    g.startNextGame();
    expect(g.getPlayer(ids[1])!.hearts).toBe(5);
    g.endRound();
    g.startNextGame();
    expect(g.getPlayer(ids[1])!.hearts).toBe(3);
  });
  it('lehnt ungültige Werte ab und begrenzt auf 1 bis 10', () => {
    const { g } = setup(1);
    expect(g.updateSettings({ heartsPlan: ['x' as any] })).toMatch(/Ungültige/);
    g.updateSettings({ heartsPlan: [0, 99, null, null, null] });
    expect(g.settings.heartsPlan).toEqual([1, 10, null, null, null]);
  });
});

describe('Speedrunde und doppelte Punkte', () => {
  it('wartet auf den Host, startet dann den Countdown (Standard 10 s) und wertet Zeitablauf als falsch', () => {
    const { g, ids, advance } = setup(2);
    g.updateSettings({ speedPlan: [true, false, false, false, false] });
    expect(g.startGame()).toBeNull();
    const r0 = g.publicState().round!;
    expect(r0.speed).toBe(true);
    expect(r0.speedStarted).toBe(false);
    expect(r0.countdown.status).toBe('idle');
    // Auch nach dem Intro läuft nichts von selbst (Host erklärt die Kategorie)
    advance(r0.introEndsAt - g.now() + 60_000);
    expect(g.tickCountdown()).toBe(false);
    expect(g.getPlayer(ids[0])!.hearts).toBe(3);
    // Antworten werten geht schon vorher, startet aber keinen Countdown
    expect(g.publicState().round!.countdown.status).toBe('idle');
    // Start per Countdown-Taste (Leertaste) startet die Speedrunde
    expect(g.countdownStart()).toBeNull();
    const r = g.publicState().round!;
    expect(r.speedStarted).toBe(true);
    expect(r.countdown.status).toBe('running');
    expect(r.countdown.durationMs).toBe(10_000);
    expect(r.countdown.endsAt).toBe(g.now() + 10_000);
    expect(g.startSpeed()).toBeNull(); // zweiter Start ändert nichts
    expect(g.publicState().round!.countdown.endsAt).toBe(r.countdown.endsAt);
    // nach richtiger Antwort läuft sofort ein neuer Countdown für den Nächsten
    advance(3000);
    expect(g.markCorrect('mario')).toBeNull();
    const r2 = g.publicState().round!;
    expect(r2.turnPlayerId).toBe(ids[1]);
    expect(r2.countdown.status).toBe('running');
    expect(r2.countdown.endsAt).toBe(g.now() + 10_000);
    // Zeit läuft ab -> Herz weg, nächster Spieler, neuer Countdown
    advance(10_001);
    expect(g.tickCountdown()).toBe(true);
    const r3 = g.publicState().round!;
    expect(g.getPlayer(ids[1])!.hearts).toBe(2);
    expect(r3.lastEvent?.type).toBe('timeout');
    expect(r3.turnPlayerId).toBe(ids[0]);
    expect(r3.countdown.status).toBe('running');
  });
  it('Start während des Intros: Countdown läuft erst nach dem Intro', () => {
    const { g } = setup(2);
    g.updateSettings({ speedPlan: [true, false, false, false, false] });
    g.startGame();
    expect(g.startSpeed()).toBeNull();
    const r = g.publicState().round!;
    expect(r.countdown.endsAt).toBe(r.introEndsAt + 10_000);
  });
  it('Pause vor dem Start der Speedrunde startet beim Fortsetzen keinen Countdown', () => {
    const { g } = setup(2);
    g.updateSettings({ speedPlan: [true, false, false, false, false] });
    g.startGame();
    g.setPaused(true);
    g.setPaused(false);
    expect(g.publicState().round!.countdown.status).toBe('idle');
    expect(g.startSpeed()).toBeNull();
    expect(g.publicState().round!.countdown.status).toBe('running');
  });
  it('normale Runde startet keinen Countdown von selbst', () => {
    const { g } = setup(2);
    g.startGame();
    expect(g.publicState().round!.countdown.status).toBe('idle');
    expect(g.publicState().round!.speed).toBe(false);
  });
  it('doppelte Punkte verdoppeln Punkte, Rundensieg und Herzen in der Gesamtwertung', () => {
    const { g, ids } = setup(2, 1);
    g.updateSettings({ pointsPerCorrect: 1, doublePlan: [true, false, false, false, false] });
    g.startGame();
    expect(g.publicState().round!.double).toBe(true);
    g.markCorrect('mario'); // Spieler 1: +2
    g.markWrong(); // Spieler 2 raus
    expect(g.phase).toBe('round');
    g.markWrong(); // Spieler 1 raus -> Runde vorbei, Spieler 1 gewinnt (später ausgeschieden)
    expect(g.publicState().round!.over).toBe('allEliminated');
    g.endRound();
    expect(g.phase).toBe('roundResult');
    const p1 = g.getPlayer(ids[0])!;
    expect(p1.points).toBe(2);
    expect(p1.roundWins).toBe(1);
    const row = g.finalRows().find((r) => r.playerId === ids[0])!;
    // Gewichte 3/1/1: Sieg zählt doppelt (2*3) + Punkte 2
    expect(row.score).toBe(2 * 3 + 0 + 2);
  });
});

describe('Rundenergebnis: Punkte dieses Spiels', () => {
  it('zeigt neben dem Gesamtstand, wie viele Punkte im Spiel dazukamen', () => {
    const { g, ids } = setup(2, 1);
    g.updateSettings({ pointsPerCorrect: 1, pointsForRoundWin: 2, totalGames: 2 });
    g.startGame();
    g.markCorrect('mario'); // Spieler 1: +1
    g.markWrong(); // Spieler 2 raus
    g.markWrong(); // Spieler 1 raus, gewinnt (später ausgeschieden): +2
    g.endRound();
    let rows = g.publicState().lastResult!.rows;
    expect(rows.find((r) => r.playerId === ids[0])).toMatchObject({ points: 3, roundPoints: 3 });
    expect(rows.find((r) => r.playerId === ids[1])).toMatchObject({ points: 0, roundPoints: 0 });
    expect(g.startNextGame()).toBeNull();
    g.markWrong(); // Spieler 2 ist dran (reihum) und fliegt raus
    g.markWrong();
    g.endRound();
    rows = g.publicState().lastResult!.rows;
    const r1 = rows.find((r) => r.playerId === ids[0])!;
    expect(r1.points - r1.roundPoints).toBe(3); // Gesamtstand vor dem Spiel bleibt erhalten
  });
});

describe('Countdown-Dauer und Startreihenfolge', () => {
  it('Speedrunde nutzt die eingestellte Countdown-Dauer, auch bei Änderung mitten im Zug', () => {
    const { g } = setup(2);
    g.updateSettings({ speedPlan: [true, false, false, false, false], countdownSeconds: 5 });
    g.startGame();
    const r0 = g.publicState().round!;
    expect(r0.countdown.durationMs).toBe(5_000);
    g.startSpeed();
    expect(g.publicState().round!.countdown.endsAt).toBe(r0.introEndsAt + 5_000);
    g.updateSettings({ countdownSeconds: 20 });
    const r = g.publicState().round!;
    expect(r.countdown.status).toBe('running');
    expect(r.countdown.durationMs).toBe(20_000);
    g.markCorrect('mario');
    expect(g.publicState().round!.countdown.durationMs).toBe(20_000);
  });

  it('reihum: jedes Spiel beginnt der nächste Spieler', () => {
    const { g, ids } = setup(3, 1);
    g.startGame();
    expect(g.publicState().round!.turnPlayerId).toBe(ids[0]);
    g.endRound();
    g.startNextGame();
    expect(g.publicState().round!.turnPlayerId).toBe(ids[1]);
    g.endRound();
    g.startNextGame();
    expect(g.publicState().round!.turnPlayerId).toBe(ids[2]);
    g.endRound();
    g.startNextGame();
    expect(g.publicState().round!.turnPlayerId).toBe(ids[0]);
  });

  it('wenigste Punkte: der Letzte in der Gesamtwertung beginnt, bei Gleichstand reihum', () => {
    const { g, ids } = setup(3, 1);
    g.updateSettings({ startOrder: 'lowest' });
    g.startGame();
    expect(g.publicState().round!.turnPlayerId).toBe(ids[0]);
    g.markCorrect('mario'); // Spieler 1 richtig
    g.markWrong(); // Spieler 2 raus
    g.markWrong(); // Spieler 3 raus
    g.endRound();
    // Spieler 2 und 3 haben gleich wenig: Spiel 2 -> Rotation startet bei Spieler 2
    g.startNextGame();
    expect(g.publicState().round!.turnPlayerId).toBe(ids[1]);
    const scores = new Map(g.finalRows().map((r) => [r.playerId, r.score]));
    expect(scores.get(ids[0])!).toBeGreaterThan(scores.get(ids[1])!);
  });

  it('lehnt eine ungültige Startreihenfolge ab', () => {
    const { g } = setup(1);
    expect(g.updateSettings({ startOrder: 'quatsch' as any })).toMatch(/Startreihenfolge/);
  });
});

describe('Bilder vorladen', () => {
  it('liefert erst mit laufender Runde alle Bilder der Kategorie', () => {
    const { g } = setup(2);
    expect(g.preloadImages()).toEqual([]);
    g.startGame();
    const urls = g.preloadImages();
    expect(urls.length).toBe(g.hostState('k').roundFields!.length);
    expect(urls.every((u) => /^\/assets\/mk8dx\/.+\.png$/.test(u))).toBe(true);
  });
});
