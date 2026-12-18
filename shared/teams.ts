/** Teams (Nick 18.12.): Der Host bildet Teams mit eigener Farbe, z. B. 2 gegen 2. Gilt für beide Spielmodi. */
import { colorFor } from './colors';

export interface Team {
  id: string;
  name: string;
  /** Index in PLAYER_COLORS. Jede Farbe nur einmal. */
  color: number;
}

export const MAX_TEAMS = 6;

export interface TeamRow {
  team: Team;
  memberIds: string[];
  score: number;
  rank: number;
}

/**
 * Team-Rangliste: Summe der Punkte aller Mitglieder, geteilte Plätze bei Gleichstand.
 * Teams ohne Mitglieder fallen weg.
 */
export function rankTeams(teams: Team[], players: { id: string; teamId: string | null }[], scoreOf: (playerId: string) => number): TeamRow[] {
  const rows: TeamRow[] = teams
    .map((team) => {
      const memberIds = players.filter((p) => p.teamId === team.id).map((p) => p.id);
      return { team, memberIds, score: memberIds.reduce((s, id) => s + scoreOf(id), 0), rank: 0 };
    })
    .filter((r) => r.memberIds.length > 0);
  rows.sort((a, b) => b.score - a.score);
  rows.forEach((r, i) => (r.rank = i > 0 && rows[i - 1].score === r.score ? rows[i - 1].rank : i + 1));
  return rows;
}

/** Teams sind aktiv, sobald mindestens ein Team Mitglieder hat. */
export function teamsActive(teams: Team[], players: { teamId: string | null }[]): boolean {
  return teams.some((t) => players.some((p) => p.teamId === t.id));
}

export function teamColor(team: Team | null | undefined) {
  return colorFor(team?.color ?? null);
}
