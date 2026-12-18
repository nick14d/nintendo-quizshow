import { Fragment, type CSSProperties, type ReactNode } from 'react';
import type { PublicState } from '../../shared/types';
import { camGroups, teamHex } from '../lib/teams';
import { HeartsBadge } from './CameraTile';

export interface CamCtx {
  /** Steht in einer Teamgruppe: Herzen zeigt die Gruppe, nicht die Kamera. */
  inTeam: boolean;
  /** Zusätzliche Klasse für die Kamera (Platz für die Team-Herzen). */
  slot?: string;
}

/**
 * Kamerareihe. Im Teamspiel hängen die Kameras eines Teams direkt aneinander (Nick 18.12.):
 * gemeinsame Herzen einmal unten in der Mitte, und ist jemand aus dem Team dran, wird das ganze Team umrandet.
 */
export function CamRow<P extends { id: string; teamId: string | null; hearts?: number; maxHearts?: number }>({
  state,
  players,
  render,
  isActive,
  showHearts,
  tileW,
}: {
  state: PublicState;
  players: P[];
  render: (p: P, ctx: CamCtx) => ReactNode;
  isActive?: (p: P) => boolean;
  showHearts?: boolean;
  tileW: number;
}) {
  return (
    <>
      {camGroups(state, players).map((g, gi) => {
        if (!g.team) return <Fragment key={`solo-${gi}`}>{g.players.map((p) => render(p, { inTeam: false }))}</Fragment>;
        const n = g.players.length;
        const seam = Math.max(1, Math.floor(n / 2));
        const lead = g.players[0];
        const hearts = showHearts && lead.maxHearts !== undefined && n > 1;
        const active = !!isActive && g.players.some(isActive);
        const heartSize = Math.max(18, Math.min(26, Math.round(tileW / 11)));
        return (
          <div
            key={g.team.id}
            className={`cam-team-box ${active ? 'is-active' : ''} ${hearts ? 'has-hearts' : ''}`}
            style={{ ['--pc' as string]: teamHex(g.team).hex, ['--seam' as string]: `${(seam / n) * 100}%`, ['--team-hearts-w' as string]: `${(lead.maxHearts ?? 0) * (heartSize + 3) + 12}px` } as CSSProperties}
            data-testid={`cam-team-${g.team.name}`}
          >
            {g.players.map((p, i) => render(p, { inTeam: n > 1, slot: hearts ? (i === seam - 1 ? 'before-hearts' : i === seam ? 'after-hearts' : undefined) : undefined }))}
            {hearts && <HeartsBadge hearts={lead.hearts ?? 0} max={lead.maxHearts ?? 0} size={heartSize} className="cam-team-hearts" />}
          </div>
        );
      })}
    </>
  );
}
