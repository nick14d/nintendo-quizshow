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
