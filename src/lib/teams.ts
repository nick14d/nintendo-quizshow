import type { PublicState } from '../../shared/types';
import { colorFor } from '../../shared/colors';
import { rankTeams, teamsActive, type Team, type TeamRow } from '../../shared/teams';

/** Teams mit Mitgliedern (leer = jeder für sich). */
export function activeTeams(state: PublicState): Team[] {
  if (!teamsActive(state.teams, state.players)) return [];
  return state.teams.filter((t) => state.players.some((p) => p.teamId === t.id));
}

export function teamById(state: PublicState, id: string | null | undefined): Team | null {
  return state.teams.find((t) => t.id === id) ?? null;
}

export function teamOfPlayer(state: PublicState, playerId: string | null | undefined): Team | null {
  return teamById(state, state.players.find((p) => p.id === playerId)?.teamId);
}

/** Gemeinsames Team aller Gewinner (null, wenn keine Teams oder Gewinner aus verschiedenen Teams). */
export function winningTeam(state: PublicState, winnerIds: string[]): Team | null {
  if (!winnerIds.length || !activeTeams(state).length) return null;
  const t = teamOfPlayer(state, winnerIds[0]);
  return t && winnerIds.every((id) => teamOfPlayer(state, id)?.id === t.id) ? t : null;
}

/** Jeopardy-Teamwertung: Summe der Punkte aller Mitglieder. */
export function jTeamRows(state: PublicState, scores: Record<string, number>): TeamRow[] {
  if (!activeTeams(state).length) return [];
  return rankTeams(state.teams, state.players, (id) => scores[id] ?? 0);
}

export const teamHex = (t: Team | null) => colorFor(t?.color ?? null);

export interface CamGroup<P> {
  team: Team | null;
  players: P[];
}

/**
 * Kamerareihe im Teamspiel (Nick 18.12.): Teammitglieder stehen nebeneinander in einer gemeinsamen Box.
 * Ohne Teams eine einzige Gruppe ohne Box in der normalen Reihenfolge.
 */
export function camGroups<P extends { id: string; teamId: string | null }>(state: PublicState, players: P[]): CamGroup<P>[] {
  const teams = activeTeams(state);
  if (!teams.length) return [{ team: null, players }];
  const out: CamGroup<P>[] = [];
  for (const t of teams) {
    const m = players.filter((p) => p.teamId === t.id);
    if (m.length) out.push({ team: t, players: m });
  }
  const solo = players.filter((p) => !teams.some((t) => t.id === p.teamId));
  if (solo.length) out.push({ team: null, players: solo });
  return out;
}

/** Platz, den die Teamboxen in der Kamerareihe zusätzlich brauchen (Rahmen + Innenabstand je Seite). */
export const TEAM_BOX_PAD = 0;

/** Gleicher Spieler oder Teamkollege (für gemeinsames Aufleuchten bei Richtig/Falsch). */
export function sameTeam(state: PublicState, a: string | null | undefined, b: string): boolean {
  if (!a) return false;
  if (a === b) return true;
  const t = teamOfPlayer(state, a);
  return !!t && teamOfPlayer(state, b)?.id === t.id;
}

/** Name für Anzeigen wie "… antwortet": im Teamspiel der Teamname (Nick 18.12.), sonst der Spielername. */
export function unitName(state: PublicState, playerId: string | null | undefined, fallback = 'Jemand'): string {
  if (!playerId) return fallback;
  const t = activeTeams(state).length ? teamOfPlayer(state, playerId) : null;
  return t?.name ?? state.players.find((p) => p.id === playerId)?.name ?? fallback;
}

/** Farbe für solche Anzeigen: Teamfarbe bzw. Spielerfarbe (PublicPlayer.color ist im Team schon die Teamfarbe). */
export function unitColor(state: PublicState, playerId: string | null | undefined): number | null {
  return state.players.find((p) => p.id === playerId)?.color ?? null;
}
