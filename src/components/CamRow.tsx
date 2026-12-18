import { Fragment, type CSSProperties, type ReactNode } from 'react';
import type { PublicState } from '../../shared/types';
import { camGroups, teamHex, TEAM_BOX_PAD } from '../lib/teams';

/** Kamerareihe: im Teamspiel stehen Teammitglieder nebeneinander in einer gemeinsamen Box in Teamfarbe. */
export function CamRow<P extends { id: string; teamId: string | null }>({ state, players, gap, render }: { state: PublicState; players: P[]; gap: number; render: (p: P) => ReactNode }) {
  return (
    <>
      {camGroups(state, players).map((g, i) =>
        g.team ? (
          <div
            key={g.team.id}
            className="cam-team-box"
            style={{ gap, padding: TEAM_BOX_PAD - 3, ['--pc' as string]: teamHex(g.team).hex } as CSSProperties}
            data-testid={`cam-team-${g.team.name}`}
          >
            {g.players.map(render)}
          </div>
        ) : (
          <Fragment key={`solo-${i}`}>{g.players.map(render)}</Fragment>
        ),
      )}
    </>
  );
}
