import { Fragment, type CSSProperties, type ReactNode } from 'react';
import type { PublicState } from '../../shared/types';
import { camGroups, teamHex } from '../lib/teams';
import { HeartsBadge } from './CameraTile';

export interface CamCtx {
  /** Steht in einer Teamgruppe: Herzen zeigt die Gruppe, nicht die Kamera. */
  inTeam: boolean;
  /** Zusätzliche Klassen für die Kamera (Position in der Gruppe, Platz für die Team-Herzen). */
  cls?: string;
  /** Punkte zeigen: im Team nur an der letzten Kamera (gemeinsame Punkte stehen einmal da). */
  showPoints: boolean;
  /** Item-Slot zeigen: im Team nur einmal, oben rechts an der letzten Kamera (Nick 18.12.). */
  showSlot: boolean;
  /** Team ist am Zug/antwortet: nur an der ersten Kamera gesetzt, damit "Am Zug" einmal pro Team steht. */
  teamActive: boolean;
}

export interface CamFlash {
  kind: 'wrong' | 'correct';
  seq: number;
  playerId: string | null;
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
  flash,
  pickable,
  onPick,
}: {
  state: PublicState;
  players: P[];
  render: (p: P, ctx: CamCtx) => ReactNode;
  isActive?: (p: P) => boolean;
  showHearts?: boolean;
  tileW: number;
  /** Richtig/Falsch: leuchtet im Teamspiel um das ganze Team auf. */
  flash?: CamFlash | null;
  /** Item-Ziel wählen: im Teamspiel wackelt und zählt das ganze Team, egal welche Kamera man anklickt. */
  pickable?: (id: string) => boolean;
  onPick?: (id: string) => void;
}) {
  return (
    <>
      {camGroups(state, players).map((g, gi) => {
        if (!g.team) return <Fragment key={`solo-${gi}`}>{g.players.map((p) => render(p, { inTeam: false, showPoints: true, showSlot: true, teamActive: false }))}</Fragment>;
        const n = g.players.length;
        const seam = Math.max(1, Math.floor(n / 2));
        const lead = g.players[0];
        const hearts = showHearts && lead.maxHearts !== undefined && n > 1;
        const active = !!isActive && g.players.some(isActive);
        const pick = pickable ? g.players.find((p) => pickable(p.id)) ?? null : null;
        const heartSize = Math.max(18, Math.min(26, Math.round(tileW / 11)));
        return (
          <div
            key={g.team.id}
            className={['cam-team-box', active && 'is-active', hearts && 'has-hearts', pickable && (pick ? 'is-pickable' : 'not-pickable')].filter(Boolean).join(' ')}
            onClick={pick && onPick ? () => onPick(pick.id) : undefined}
            style={{ ['--pc' as string]: teamHex(g.team).hex, ['--seam' as string]: `${(seam / n) * 100}%`, ['--team-hearts-w' as string]: `${(lead.maxHearts ?? 0) * (heartSize + 3) + 12}px` } as CSSProperties}
            data-testid={`cam-team-${g.team.name}`}
          >
            {g.players.map((p, i) =>
              render(p, {
                inTeam: n > 1,
                showPoints: i === n - 1,
                showSlot: i === n - 1,
                teamActive: active && i === 0,
                cls: [i === 0 && 'is-team-first', i === n - 1 && 'is-team-last', hearts && i === seam - 1 && 'is-before-hearts', hearts && i === seam && 'is-after-hearts'].filter(Boolean).join(' '),
              }),
            )}
            {flash && g.players.some((p) => p.id === flash.playerId) && <div key={`f${flash.seq}`} className={`cam-team-flash ${flash.kind}`} />}
            {hearts && <HeartsBadge hearts={lead.hearts ?? 0} max={lead.maxHearts ?? 0} size={heartSize} className="cam-team-hearts" />}
          </div>
        );
      })}
    </>
  );
}
