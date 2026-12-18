import { describe, expect, it } from 'vitest';
import { Game } from '../../server/game';
import { JeopardyGame } from '../../server/jeopardy';
import { DEFAULT_DESIGN, type JBoard } from '../../shared/jeopardy';

function setup(n = 4) {
  const g = new Game('TEAMTEST');
  g.updateSettings({ categoryPlan: ['mk8dx', 'smash', 'powerups', 'mkworld', 'mk8dx'] });
  for (let i = 0; i < n; i++) {
    const p = g.addPlayer(`p${i}`, `tok${i}`, `Spieler ${i + 1}`);
    if (typeof p === 'string') throw new Error(p);
  }
  return g;
}

function board(): JBoard {
  return {
    id: 'aaaaaaaaaaaa',
    title: 'T',
    design: DEFAULT_DESIGN,
    createdAt: 1,
    updatedAt: 1,
    categories: [0, 1].map((ci) => ({
      id: `cat${ci}xx`,
      title: `K${ci}`,
      color: null,
      image: null,
      questions: [0, 1].map((ri) => ({ id: `q${ci}${ri}xxxx`, value: (ri + 1) * 100, question: 'F', answer: 'A', alt: [] })),
    })),
  };
}

describe('Teams', () => {
  it('legt Teams mit eindeutiger Farbe an, Spieler tragen die Teamfarbe', () => {
    const g = setup();
    const a = g.createTeam();
    const b = g.createTeam();
    if (typeof a === 'string' || typeof b === 'string') throw new Error('Team');
    expect(a.color).not.toBe(b.color);
    expect(a.name).toBe('Team Rot');
    expect(g.updateTeam(b.id, { color: a.color })).toMatch(/anderes Team/);
    expect(g.updateTeam(b.id, { color: 3 })).toBeNull();
    expect(g.teams[1].name).toBe('Team Grün');
    g.assignTeam('p0', a.id);
    const st = g.publicState();
    expect(st.players.find((p) => p.id === 'p0')!.color).toBe(a.color);
    expect(st.players.find((p) => p.id === 'p0')!.ownColor).toBe(0);
    expect(st.players.find((p) => p.id === 'p0')!.teamId).toBe(a.id);
    expect(st.teams.map((t) => t.name)).toEqual(['Team Rot', 'Team Grün']);
  });

  it('wechselt die Reihenfolge zwischen den Teams ab', () => {
    const g = setup();
    const a = g.createTeam() as { id: string };
    const b = g.createTeam() as { id: string };
    g.assignTeam('p0', a.id);
    g.assignTeam('p1', a.id);
    g.assignTeam('p2', b.id);
    g.assignTeam('p3', b.id);
    expect(g.players.map((p) => p.id)).toEqual(['p0', 'p2', 'p1', 'p3']);
  });

  it('Start nur, wenn alle in einem Team sind', () => {
    const g = setup(3);
    const a = g.createTeam() as { id: string };
    g.assignTeam('p0', a.id);
    expect(g.startGame()).toMatch(/Noch ohne Team: Spieler 2, Spieler 3/);
    g.assignTeam('p1', a.id);
    g.assignTeam('p2', a.id);
    expect(g.startGame()).toBeNull();
    expect(g.createTeam()).toMatch(/während einer Runde/);
  });

  it('zufällige Teams verteilen alle gleichmäßig', () => {
    const g = setup(5);
    expect(g.randomTeams(2)).toBeNull();
    const sizes = g.teams.map((t) => g.players.filter((p) => p.teamId === t.id).length).sort();
    expect(sizes).toEqual([2, 3]);
    expect(g.clearTeams()).toBeNull();
    expect(g.publicState().teams).toEqual([]);
  });

  it('Teamwertung Letztes Herz zählt Spielsiege und Wertung der Mitglieder', () => {
    const g = setup(4);
    const a = g.createTeam() as { id: string };
    const b = g.createTeam() as { id: string };
    g.assignTeam('p0', a.id);
    g.assignTeam('p1', a.id);
    g.assignTeam('p2', b.id);
    g.assignTeam('p3', b.id);
    expect(g.startGame()).toBeNull();
    // Alle außer p2 scheiden aus -> p2 (Team B) gewinnt
    for (const id of ['p0', 'p1', 'p3']) g.setEliminated(id, true);
    g.endRound();
    const rows = g.publicState().herzTeams;
    expect(rows[0].teamId).toBe(b.id);
    expect(rows[0].wins).toBe(1);
    expect(rows[0].rank).toBe(1);
    expect(rows[1].wins).toBe(0);
  });

  it('Letztes Herz: Teams teilen sich die Herzen und scheiden gemeinsam aus', () => {
    const g = setup(4);
    const a = g.createTeam() as { id: string };
    const b = g.createTeam() as { id: string };
    g.assignTeam('p0', a.id);
    g.assignTeam('p1', a.id);
    g.assignTeam('p2', b.id);
    g.assignTeam('p3', b.id);
    g.updateSettings({ heartsPerPlayer: 2 });
    expect(g.startGame()).toBeNull();
    const h = (id: string) => g.getPlayer(id)!.hearts;
    expect(g.round!.turnPlayerId).toBe('p0');
    g.markWrong(); // p0 (A) falsch
    expect([h('p0'), h('p1'), h('p2'), h('p3')]).toEqual([1, 1, 2, 2]);
    expect(g.round!.turnPlayerId).toBe('p2');
    g.markWrong(); // p2 (B)
    g.markWrong(); // p1 (A) -> Team A raus
    expect(g.getPlayer('p0')!.eliminated).toBe(true);
    expect(g.getPlayer('p1')!.eliminated).toBe(true);
    expect(g.round!.turnPlayerId).toBe('p3');
    g.adjustHearts('p3', 2);
    expect(h('p2')).toBe(3);
    g.setEliminated('p0', false);
    expect(g.getPlayer('p1')!.eliminated).toBe(false);
    expect(h('p1')).toBe(1);
  });

  it('Jeopardy: Teamkollegen dürfen nach Falschantwort nicht klauen, andere Teams schon', () => {
    const ps = [
      { id: 'p1', name: 'A1', teamId: 'A' },
      { id: 'p2', name: 'B1', teamId: 'B' },
      { id: 'p3', name: 'A2', teamId: 'A' },
      { id: 'p4', name: 'B2', teamId: 'B' },
    ];
    const j = new JeopardyGame(board(), () => ps);
    expect(j.open(0, 0)).toBeNull(); // p1 wählt und antwortet
    expect(j.judge(false)).toBeNull();
    expect(j.publicState().lockedOut).toEqual(['p1', 'p3']);
    expect(j.buzz('p3').error).toMatch(/Dein Team/);
    expect(j.buzz('p2').ok).toBe(true);
  });

  it('Jeopardy: Zug wechselt immer zum nächsten Team, auch bei ungleich großen Teams', () => {
    const ps = [
      { id: 'p1', name: 'A1', teamId: 'A' },
      { id: 'p2', name: 'B1', teamId: 'B' },
      { id: 'p3', name: 'A2', teamId: 'A' },
      { id: 'p4', name: 'A3', teamId: 'A' },
    ];
    const j = new JeopardyGame(board(), () => ps);
    const teams: string[] = [];
    for (let k = 0; k < 4; k++) {
      const t = j.publicState().turnId!;
      teams.push(ps.find((p) => p.id === t)!.teamId);
      const [ci, ri] = [k >> 1, k & 1];
      expect(j.open(ci, ri)).toBeNull();
      expect(j.reveal()).toBeNull();
      expect(j.close()).toBeNull();
    }
    expect(teams).toEqual(['A', 'B', 'A', 'B']);
  });

  it('Jeopardy: ein gemeinsames Item pro Team, beide sehen es und dürfen es einsetzen', () => {
    const ps = [
      { id: 'p1', name: 'A1', teamId: 'A' },
      { id: 'p2', name: 'B1', teamId: 'B' },
      { id: 'p3', name: 'A2', teamId: 'A' },
      { id: 'p4', name: 'B2', teamId: 'B' },
    ];
    const b = board();
    b.categories[0].questions[0].item = 'cherry';
    b.categories[1].questions[0].item = 'star';
    const j = new JeopardyGame(b, () => ps);
    expect(j.open(0, 0)).toBeNull(); // Team A (p1) wählt
    expect(j.judge(true)).toBeNull();
    // Beide Teammitglieder haben das Item und bekommen die Vorstellung "Neues Item!"
    expect(j.privateState('p1')).toMatchObject({ held: 'cherry', gainSeq: 1 });
    expect(j.privateState('p3')).toMatchObject({ held: 'cherry', gainSeq: 1 });
    expect(j.privateState('p2').held).toBeNull();
    expect(j.publicState().itemHolders).toEqual(['p1', 'p3']);
    expect(j.close()).toBeNull();
    // Team B ist dran, gewinnt das nächste Item-Feld
    expect(j.open(1, 0)).toBeNull();
    expect(j.judge(true)).toBeNull();
    expect(j.privateState('p4').held).toBe('star');
    expect(j.close()).toBeNull();
    // Team A am Zug (diesmal p3): die Doppelkirsche darf auch der Teamkollege einsetzen
    expect(j.publicState().turnId).toBe('p3');
    expect(j.useItem('p1')).toBeNull();
    expect(j.privateState('p3').held).toBeNull();
    // Wirkung gilt fürs Team: die nächste Frage von Team A zählt doppelt
    expect(j.open(0, 1)).toBeNull();
    expect(j.publicState().question!.mods.cherry).toBe(true);
  });

  it('Jeopardy: Item mit Spielerziel trifft das ganze Team', () => {
    const ps = [
      { id: 'p1', name: 'A1', teamId: 'A' },
      { id: 'p2', name: 'B1', teamId: 'B' },
      { id: 'p3', name: 'A2', teamId: 'A' },
      { id: 'p4', name: 'B2', teamId: 'B' },
    ];
    const b = board();
    b.categories[0].questions[0].item = 'bowser';
    const j = new JeopardyGame(b, () => ps);
    expect(j.open(0, 0)).toBeNull();
    expect(j.judge(true)).toBeNull();
    expect(j.close()).toBeNull();
    expect(j.useItem('p3', 'p1')).toMatch(/eigenes Team/);
    expect(j.useItem('p3', 'p4')).toBeNull();
    // Bowser liegt auf Team B, egal wer von B als Nächstes wählt
    expect(j.streamState().pending).toEqual({ p2: ['bowser'], p4: ['bowser'] });
    expect(j.open(1, 0)).toBeNull(); // p2 (Team B) wählt
    expect(j.publicState().question!.mods.half).toBe(true);
  });
});
