import type { PublicState } from '../../shared/types';
import type { TeamRow } from '../../shared/teams';
import { colorFor } from '../../shared/colors';
import { teamHex } from '../lib/teams';
import { CameraTile } from './CameraTile';

/**
 * Siegerehrung mit Podium, gemeinsam für Jeopardy und Letztes Herz (Nick 21.12.: "das gleiche Podium").
 * Zuerst steht "Siegerehrung", dann schiebt sich die Überschrift nach oben weg und das Podium fährt hoch
 * (3., 2., dann 1. Platz), oben drauf die Kameras der drei Besten. Ab Platz 4 kommen sie unten wieder rein.
 */

/** Zeitplan der Siegerehrung in Sekunden (muss zu den Animationen in jeopardy.css passen). */
export const FINAL_T = { podium: 4.3, first: 5.4, rest: 6.6 };

/** Höhe des Namensschilds unter jeder Kamera (wie in den Bühnen). */
const NAME_H = 42;

export const fmtScore = (n: number) => (n < 0 ? `−${Math.abs(n)}` : String(n));

export interface PodiumRow {
  playerId: string;
  name: string;
  score: number;
  rank: number;
  /** Kleine Zusatzzeile im Block, z. B. "2 Spielsiege". */
  sub?: string;
}

interface Common {
  state: PublicState;
  streamFor: (id: string) => MediaStream | null;
  selfId: string | null;
  localStream: MediaStream | null;
  mainW: number;
  mainH: number;
  testId?: string;
}

export function PodiumView({ rows, state, streamFor, selfId, localStream, mainW, mainH, testId = 'podium-final' }: Common & { rows: PodiumRow[] }) {
  const player = (id: string) => state.players.find((p) => p.id === id);
  const podium = rows.slice(0, 3);
  // Reihenfolge auf dem Podium: 2. links, 1. Mitte, 3. rechts
  const order = [podium[1], podium[0], podium[2]].filter(Boolean);
  // Mit Zusatzzeile (Letztes Herz: Spielsiege) brauchen die Blöcke etwas Mindesthöhe
  const minH = rows.some((r) => r.sub) ? [200, 170, 150] : [0, 0, 0];
  const blockH = [Math.round(mainH * 0.3), Math.round(mainH * 0.22), Math.round(mainH * 0.165)].map((h, i) => Math.max(minH[i], h));
  const camW = Math.min(340, Math.floor((mainW - 120) / 3), Math.floor((mainH - blockH[0] - 60 - NAME_H) / 0.75));
  // Aufbau: 3. Platz zuerst, dann 2., zuletzt der Sieger
  const delayOf = [FINAL_T.first - FINAL_T.podium, 0.5, 0];
  const base = FINAL_T.podium;
  return (
    <div className="jfinal jfinal-pod" data-testid={testId}>
      <div className="jfinal-head">
        <h1 className="result-title">Siegerehrung</h1>
      </div>
      <div className="jpodium" style={{ bottom: 0 }}>
        {order.map((r) => {
          const place = rows.indexOf(r); // 0 = Mitte/1., 1 = links, 2 = rechts
          const p = player(r.playerId);
          const c = colorFor(p?.color ?? null);
          const d = base + delayOf[place];
          return (
            <div key={r.playerId} className={`jpod jpod-${place + 1} ${r.rank === 1 ? 'is-first' : ''}`} data-testid={`podium-${place + 1}`}>
              <div className="jpod-cam" style={{ animationDelay: `${d + 0.55}s` }}>
                <CameraTile
                  width={place === 0 ? camW : Math.round(camW * 0.86)}
                  color={c.hex}
                  ink={c.ink}
                  name={r.name}
                  stream={streamFor(r.playerId)}
                  showVideo={!!p?.hasCamera || (r.playerId === selfId && !!localStream)}
                  mirrored={p?.mirrored}
                  connected={p?.connected}
                  active={r.rank === 1}
                  activeLabel="Sieger"
                  testId={`podium-cam-${r.name}`}
                />
              </div>
              <div className="jpod-block" style={{ height: blockH[place], animationDelay: `${d}s`, ['--pc' as string]: c.hex }}>
                <span className="jpod-rank display">{r.rank}</span>
                <span className="jpod-score display">{fmtScore(r.score)}</span>
                {r.sub && <span className="jpod-sub">{r.sub}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Siegerehrung im Teamspiel: gleicher Ablauf, aber je Podestplatz ein Team mit den Kameras
 * aller Mitglieder nebeneinander und dem Teamnamen im Block.
 */
export function TeamPodiumView({ rows, state, streamFor, selfId, localStream, mainW, mainH, subOf, testId = 'podium-final' }: Common & { rows: TeamRow[]; subOf?: (r: TeamRow) => string | undefined }) {
  const podium = rows.slice(0, 3);
  const order = [podium[1], podium[0], podium[2]].filter(Boolean);
  // Mindesthöhen: Platz, Teamname und Punkte müssen auch auf dem niedrigsten Block Platz haben (Nick 18.12.)
  const blockH = [Math.max(220, Math.round(mainH * 0.3)), Math.max(185, Math.round(mainH * 0.22)), Math.max(160, Math.round(mainH * 0.165))];
  const colW = Math.min(620, Math.floor((mainW - 60) / Math.max(1, Math.min(3, rows.length))));
  const maxCamH = mainH - blockH[0] - 60 - NAME_H;
  const delayOf = [FINAL_T.first - FINAL_T.podium, 0.5, 0];
  const base = FINAL_T.podium;
  return (
    <div className="jfinal jfinal-pod" data-testid={testId}>
      <div className="jfinal-head">
        <h1 className="result-title">Siegerehrung</h1>
      </div>
      <div className="jpodium" style={{ bottom: 0 }}>
        {order.map((r) => {
          const place = rows.indexOf(r);
          const c = teamHex(r.team);
          const d = base + delayOf[place];
          const members = r.memberIds.map((id) => state.players.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
          const scale = place === 0 ? 1 : 0.86;
          const camW = Math.floor(Math.min((colW * scale - 8 * (members.length - 1)) / Math.max(1, members.length), maxCamH / 0.75, 340));
          const sub = subOf?.(r);
          return (
            <div key={r.team.id} className={`jpod jpod-${place + 1} ${r.rank === 1 ? 'is-first' : ''}`} style={{ width: Math.round(colW * scale) }} data-testid={`podium-${place + 1}`}>
              <div className="jpod-cam jpod-team-cams" style={{ animationDelay: `${d + 0.55}s` }}>
                {members.map((p) => (
                  <CameraTile
                    key={p.id}
                    width={camW}
                    color={c.hex}
                    ink={c.ink}
                    name={p.name}
                    stream={streamFor(p.id)}
                    showVideo={p.hasCamera || (p.id === selfId && !!localStream)}
                    mirrored={p.mirrored}
                    connected={p.connected}
                    active={r.rank === 1}
                    activeLabel="Sieger"
                    testId={`podium-cam-${p.name}`}
                  />
                ))}
              </div>
              <div className="jpod-block" style={{ height: blockH[place], animationDelay: `${d}s`, ['--pc' as string]: c.hex }}>
                <span className="jpod-rank display">{r.rank}</span>
                <span className="jpod-team display" style={{ background: c.hex, color: c.ink }}>{r.team.name}</span>
                <span className="jpod-score display">{fmtScore(r.score)}</span>
                {sub && <span className="jpod-sub">{sub}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Plätze ab 4: kommen nach dem Podium unten in der Kamerareihe wieder herein. */
export function PodiumRestCams({ rows, state, streamFor, selfId, localStream, tileW, left, right, bottom, height, gap }: {
  rows: PodiumRow[];
  state: PublicState;
  streamFor: (id: string) => MediaStream | null;
  selfId: string | null;
  localStream: MediaStream | null;
  tileW: number;
  left: number;
  right: number;
  bottom: number;
  height: number;
  gap: number;
}) {
  if (rows.length <= 3) return null;
  return (
    <footer className="stage-cams jfinal-rest-cams" style={{ left, right, bottom, height, gap }} data-testid="final-rest-cams">
      {rows.slice(3).map((r, i) => {
        const p = state.players.find((x) => x.id === r.playerId);
        const c = colorFor(p?.color ?? null);
        return (
          <div key={r.playerId} className="jfinal-rest-cam" style={{ animationDelay: `${FINAL_T.rest + i * 0.12}s` }}>
            <CameraTile
              width={tileW}
              color={c.hex}
              ink={c.ink}
              name={r.name}
              stream={streamFor(r.playerId)}
              showVideo={!!p?.hasCamera || (r.playerId === selfId && !!localStream)}
              mirrored={p?.mirrored}
              connected={p?.connected}
              points={r.score}
              showPoints
              badge={`${r.rank}. Platz`}
              testId={`final-cam-${r.name}`}
            />
          </div>
        );
      })}
    </footer>
  );
}
