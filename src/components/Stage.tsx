
import type { PublicState, RoundResult, FinalRow } from '../../shared/types';
import { StageScaler, STAGE_H, STAGE_W } from './StageScaler';
import { CameraTile } from './CameraTile';
import { CamRow } from './CamRow';
import { PodiumRestCams, PodiumView, TeamPodiumView } from './Podium';
import type { TeamRow } from '../../shared/teams';
import { FieldGrid } from './FieldGrid';
import { SmoothImg } from './SmoothImg';
import { Logo } from './Logo';
import { colorFor } from '../../shared/colors';
import { Hearts } from './Heart';
import { useCountdownRemaining } from './useCountdown';
import { useStageSounds } from './useStageSounds';
import { RoundIntro } from './RoundIntro';
import { introPlan, type IntroPlan } from './roundIntroPlan';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { themeVars } from '../../shared/themes';
import { activeTeams, camGroups, sameTeam, TEAM_BOX_PAD, teamById, teamHex, teamOfPlayer, winningTeam } from '../lib/teams';

/** Liefert den Intro-Zustand der aktuellen Runde: Plan + vergangene Zeit beim Einblenden, solange das Intro läuft. */
function useIntro(state: PublicState, clockOffset: number): { plan: IntroPlan; at: number } | null {
  const round = state.round;
  const key = round && state.phase === 'round' ? `${round.gameIndex}-${round.introStartedAt}` : null;
  const ref = useRef<{ key: string; plan: IntroPlan; at: number; endAt: number } | null>(null);
  if (key && round && ref.current?.key !== key) {
    const plan = introPlan(round);
    const at = Math.max(0, Date.now() + clockOffset - round.introStartedAt);
    ref.current = { key, plan, at, endAt: Date.now() + plan.total - at };
  }
  const [, rerender] = useState(0);
  useEffect(() => {
    const cur = ref.current;
    if (!key || !cur || cur.key !== key) return;
    const left = cur.endAt - Date.now();
    if (left <= 0) return;
    const t = setTimeout(() => rerender((x) => x + 1), left + 20);
    return () => clearTimeout(t);
  }, [key]);
  const cur = ref.current;
  return cur && cur.key === key && Date.now() < cur.endAt ? cur : null;
}

const PAD = 24;
const GAP = 24;
const SIDEBAR_W = 400;
/** Höhe des Namensschilds unter jeder Kamera (Teil der Karte). */
const NAME_H = 42;
/** Volle Kachelbreite; Host-Kamera ist genauso groß wie die Spielerkameras (bei vielen Spielern bleibt sie bei dieser Größe). */
const CAM_MAX_W = 310;
/** Namensschild der großen Spotlight-Kamera (muss zu .cam-tile.is-big passen). */
const SPOT_NAME_H = 64;
/** Anteil der Spotlight-Kamera an der Breite des Hauptfelds, wenn daneben das Brett steht. */
const SPOT_SHARE = 0.56;

interface Props {
  state: PublicState;
  clockOffset: number;
  streams: Map<string, MediaStream>;
  /** Eigene Spieler-ID und lokaler Stream (Teilnehmeransicht zeigt sich selbst ohne Umweg). */
  selfId?: string | null;
  localStream?: MediaStream | null;
}

function camTileWidth(n: number, boxes = 0) {
  const avail = STAGE_W - PAD * 2 - boxes * TEAM_BOX_PAD * 2;
  const gap = n > 8 ? 12 : 16;
  return { width: Math.floor(Math.min(CAM_MAX_W, (avail - gap * Math.max(0, n - 1)) / Math.max(1, n))), gap };
}

/** Die öffentliche Spieloberfläche (Streamview). Enthält ausschließlich öffentliche Informationen. */
export function Stage({ state, clockOffset, streams, selfId, localStream }: Props) {
  // Spotlight: die Person wandert aus der Kamerareihe (bzw. der Seitenleiste) nach oben ins Hauptfeld
  const spot = state.spotlight;
  const spotPlayer = spot && spot !== 'host' ? state.players.find((p) => p.id === spot) ?? null : null;
  const showSpot = spot === 'host' || !!spotPlayer;
  const rowPlayers = spotPlayer ? state.players.filter((p) => p.id !== spotPlayer.id) : state.players;
  const n = rowPlayers.length;
  const camBoxes = camGroups(state, rowPlayers).filter((g) => g.team).length;
  const { width: tileW, gap: camGap } = camTileWidth(n, camBoxes);
  // Ist niemand mehr unten (nur eine Person, die oben steht), bekommt das Hauptfeld die ganze Höhe
  const camRowH = n === 0 && showSpot ? 0 : Math.round(tileW * 0.75) + NAME_H;
  const mainW = STAGE_W - PAD * 2 - SIDEBAR_W - GAP;
  const mainH = STAGE_H - PAD * 2 - (camRowH ? GAP + camRowH : 0);
  const round = state.round;
  const ev = round?.lastEvent ?? null;

  useStageSounds(state, clockOffset);
  const intro = useIntro(state, clockOffset);

  const streamFor = (id: string) => (id === selfId && localStream ? localStream : streams.get(id) ?? null);
  const tileProps = (p: PublicState['players'][number]) => ({
    color: colorFor(p.color).hex,
    ink: colorFor(p.color).ink,
    name: p.name,
    stream: streamFor(p.id),
    showVideo: p.hasCamera || (p.id === selfId && !!localStream),
    mirrored: p.mirrored,
    hearts: state.phase === 'lobby' ? undefined : p.hearts,
    maxHearts: state.phase === 'lobby' ? undefined : p.maxHearts,
    // Teams haben gemeinsame Punkte: jede Kamera zeigt die Summe des Teams
    points: p.teamId ? state.players.filter((o) => o.teamId === p.teamId).reduce((sum, o) => sum + o.points, 0) : p.points,
    showPoints: state.showPoints,
    active: state.phase === 'round' && round?.turnPlayerId === p.id,
    eliminated: state.phase !== 'lobby' && p.eliminated,
    connected: p.connected,
    ready: p.ready,
    showReady: state.phase === 'lobby',
    // Im Teamspiel leuchtet das ganze Team auf
    wrongSeq: ev && (ev.type === 'wrong' || ev.type === 'timeout') && sameTeam(state, ev.playerId, p.id) ? ev.seq : null,
    correctSeq: ev && ev.type === 'correct' && sameTeam(state, ev.playerId, p.id) ? ev.seq : null,
  });
  // Während einer Runde stehen Kamera und (kleineres) Spielbrett nebeneinander, sonst die Kamera allein
  const spotWithBoard = showSpot && state.phase === 'round' && !!round;
  const spotW = Math.floor(Math.min(spotWithBoard ? mainW * SPOT_SHARE : mainW - 40, (mainH - SPOT_NAME_H) / 0.75));
  const boardW = mainW - spotW - GAP;
  const spotCam = !showSpot ? null : spotPlayer ? (
    <CameraTile {...tileProps(spotPlayer)} width={spotW} big testId="spotlight-cam" />
  ) : (
    <CameraTile
      name={state.hostName}
      width={spotW}
      stream={streams.get('host') ?? null}
      showVideo={state.hostHasCamera}
      mirrored={state.hostMirrored}
      isHost
      connected={state.hostConnected}
      color="#e4312b"
      big
      testId="spotlight-cam"
    />
  );
  const podiumFinal = state.phase === 'final' && !!state.finalRows && !showSpot;
  const stageTheme = state.round && (state.phase === 'round' || state.phase === 'roundResult') ? state.round.theme : 'default';

  return (
    <StageScaler>
      <div
        className={`stage-root phase-${state.phase} ${state.phase === 'lobby' && state.lobbyMode === 'jeopardy' ? 'jlobby' : ''}`}
        data-lobby={state.phase === 'lobby' ? state.lobbyMode : undefined}
        data-testid="stage"
        data-phase={state.phase}
        data-theme={stageTheme}
        style={themeVars(stageTheme) as CSSProperties}
      >
        <aside className="stage-sidebar" style={{ left: PAD, top: PAD, width: SIDEBAR_W, height: mainH }}>
          <Sidebar state={state} clockOffset={clockOffset} hostStream={streams.get('host') ?? null} hideHost={spot === 'host'} revealDelay={intro ? intro.plan.catStart - intro.at : null} />
        </aside>

        <main className="stage-main" style={{ left: PAD + SIDEBAR_W + GAP, top: PAD, width: mainW, height: mainH }}>
          {showSpot && !spotWithBoard && (
            <div className="spotlight" key={spot!} data-testid="spotlight">
              {spotCam}
            </div>
          )}
          {spotWithBoard && round && (
            <div className="spotlight spotlight-split" data-testid="spotlight">
              <div className="spotlight-cam" key={spot!}>{spotCam}</div>
              <div className="spotlight-board" style={{ width: boardW }}>
                <FieldGrid
                  fields={round.fields}
                  width={boardW}
                  height={mainH}
                  lastEvent={ev}
                  roundKey={`${round.gameIndex}-${round.categoryId}`}
                  wave={null}
                />
              </div>
            </div>
          )}
          {!showSpot && (
            <>
            {state.phase === 'lobby' && (state.lobbyMode === 'jeopardy' ? <JeopardyLobbyMain state={state} /> : <LobbyMain state={state} />)}
            {state.phase === 'round' && round && (
              <FieldGrid
                fields={round.fields}
                width={mainW}
                height={mainH}
                lastEvent={ev}
                roundKey={`${round.gameIndex}-${round.categoryId}`}
                wave={intro ? { startMs: intro.plan.waveStart - intro.at } : null}
              />
            )}
            {state.phase === 'roundResult' && state.lastResult && <ResultMain result={state.lastResult} state={state} />}
            {state.phase === 'final' && state.finalRows && (
              <FinalMain rows={state.finalRows} state={state} streamFor={streamFor} selfId={selfId ?? null} localStream={localStream ?? null} mainW={mainW} mainH={mainH} />
            )}
            </>
          )}
          {ev && (ev.type === 'wrong' || ev.type === 'timeout') && state.phase === 'round' && (
            <div key={`wf${ev.seq}`} className="main-flash wrong" data-testid="wrong-flash" />
          )}
          {state.paused && state.phase === 'round' && (
            <div className="pause-overlay">
              <span className="display">Pause</span>
            </div>
          )}
        </main>

        {intro && round && (
          <RoundIntro plan={intro.plan} at={intro.at} gameNo={round.gameIndex + 1} total={state.totalGames} categoryTitle={round.categoryTitle} />
        )}

        {podiumFinal && !state.herzTeams.length && (
          <PodiumRestCams rows={state.finalRows!} state={state} streamFor={streamFor} selfId={selfId ?? null} localStream={localStream ?? null} tileW={tileW} left={PAD} right={PAD} bottom={PAD} height={camRowH} gap={camGap} />
        )}
        <footer className={`stage-cams ${camRowH ? '' : 'is-empty'} ${podiumFinal ? 'jfinal-cams-out' : ''}`} style={{ left: PAD, right: PAD, bottom: PAD, height: camRowH, gap: camGap }} aria-hidden={podiumFinal || undefined}>
          <CamRow
            state={state}
            players={rowPlayers}
            tileW={tileW}
            showHearts={state.phase !== 'lobby'}
            isActive={(p) => state.phase === 'round' && round?.turnPlayerId === p.id}
            flash={ev && state.phase === 'round' && ev.type !== 'skip' && ev.type !== 'undo' && ev.type !== 'reveal' ? { kind: ev.type === 'correct' ? 'correct' : 'wrong', seq: ev.seq, playerId: ev.playerId } : null}
            render={(p, ctx) => {
              const t = tileProps(p);
              return (
                <CameraTile
                  key={p.id}
                  {...t}
                  maxHearts={ctx.inTeam ? undefined : t.maxHearts}
                  active={ctx.inTeam ? ctx.teamActive : t.active}
                  showPoints={t.showPoints && ctx.showPoints}
                  extraClass={ctx.cls || undefined}
                  width={tileW}
                />
              );
            }}
          />
          {state.players.length === 0 && <div className="cams-empty">Noch keine Spieler in der Lobby</div>}
        </footer>
      </div>
    </StageScaler>
  );
}

function Sidebar({ state, clockOffset, hostStream, revealDelay, hideHost }: { state: PublicState; clockOffset: number; hostStream: MediaStream | null; revealDelay: number | null; hideHost?: boolean }) {
  const round = state.round;
  const turnPlayer = state.players.find((p) => p.id === round?.turnPlayerId);
  const turnTeam = teamOfPlayer(state, turnPlayer?.id);
  const ev = round?.lastEvent ?? null;
  const gameNo = state.phase === 'lobby' ? 1 : state.phase === 'final' ? state.totalGames : (round?.gameIndex ?? state.gamesPlayed) + 1;
  const { ref: bodyRef, fit } = useSidebarFit([
    state.phase, round?.gameIndex, round?.speed, round?.double, round?.categoryTitle, ev?.type, ev?.seq, state.players.length, state.hostHasCamera, state.gamesPlayed, hideHost,
  ]);

  return (
    <div className="sidebar-inner">
      {state.phase === 'lobby' && state.lobbyMode === 'jeopardy' ? (
      <div className="sidebar-band jband" data-testid="lobby-band-jeopardy">
        <div className="jlogo">
          <span className="jlogo-word display">Jeopardy</span>
          <span className="jlogo-board">Nintendo-Quiz</span>
        </div>
        <div className="game-progress">
          <span className="game-progress-label">Lobby</span>
        </div>
      </div>
      ) : (
      <div className="sidebar-band">
        <Logo size="sm" />
        <div className="game-progress" data-testid="game-progress">
          <span className="game-progress-label">
            Spiel {Math.min(gameNo, state.totalGames)} von {state.totalGames}
          </span>
          <div className="game-pips">
            {Array.from({ length: state.totalGames }, (_, i) => (
              <span key={i} className={`pip ${i < state.gamesPlayed ? 'done' : ''} ${state.phase === 'round' && i === round?.gameIndex ? 'current' : ''}`} />
            ))}
          </div>
        </div>
      </div>
      )}
      <div className={`sidebar-body fit-${fit}`} ref={bodyRef} data-fit={fit}>
      {!hideHost && (
      <div className="host-cam">
        <CameraTile name={state.hostName} width={fit >= 3 ? HOST_CAM_TIGHT_W : CAM_MAX_W} stream={hostStream} showVideo={state.hostHasCamera} mirrored={state.hostMirrored} isHost connected={state.hostConnected} color="#e4312b" />
      </div>
      )}

      {state.phase === 'round' && round ? (
        <>
          <div
            className={`category-block ${revealDelay != null ? 'intro-reveal' : ''}`}
            style={revealDelay != null ? { animationDelay: `${revealDelay}ms` } : undefined}
          >
            {(round.speed || round.double) && (
              <div className="round-badges">
                {round.speed && <span className="round-badge speed">Speedrunde</span>}
                {round.double && <span className="round-badge double">Doppelte Punkte</span>}
              </div>
            )}
            <div className="category-title display" data-testid="category-title">{round.categoryTitle}</div>
            <div className="category-count">
              <span className="count-now display">{round.usedCount}</span>
              <span className="count-sep display">/</span>
              <span className="count-total display">{round.fields.length}</span>
              <span className="count-label">genannt</span>
            </div>
            <div className="count-bar" aria-hidden="true">
              <span style={{ width: `${round.fields.length ? (round.usedCount / round.fields.length) * 100 : 0}%` }} />
            </div>
          </div>
          <div className="turn-row">
            {round.over ? (
              <div className="turn-card is-over" key="over" data-testid="turn-card">
                <span className="turn-card-label">Runde vorbei</span>
                <span className="turn-card-name display">{round.over === 'allEliminated' ? 'Keine Herzen mehr' : round.over === 'oneLeft' ? 'Nur noch eine' : round.over === 'allUsed' ? 'Alles genannt' : 'Ende'}</span>
              </div>
            ) : (
            <div className="turn-card" key={round.turnPlayerId ?? 'none'} data-testid="turn-card">
              <span className="turn-card-label">
                {state.paused ? 'Pausiert' : 'Am Zug'}
                {turnTeam && (
                  <span className="turn-card-team" style={{ background: teamHex(turnTeam).hex, color: teamHex(turnTeam).ink }} data-testid="turn-team">{turnTeam.name}</span>
                )}
              </span>
              <span className="turn-card-name display">{turnPlayer?.name ?? '—'}</span>
            </div>
            )}
            <CountdownDisplay state={state} clockOffset={clockOffset} />
          </div>
          <LastEventCard state={state} />
        </>
      ) : (
        <div className="sidebar-status">
          <span className="status-label">Status</span>
          <span className="status-text display" data-testid="status-text">
            {state.phase === 'lobby' && 'Lobby'}
            {state.phase === 'roundResult' && (state.gamesPlayed >= state.totalGames ? 'Alle Spiele gespielt' : 'Spiel beendet')}
            {state.phase === 'final' && finalWinnerText(state)}
          </span>
          {state.phase !== 'lobby' && <Standings state={state} />}
          {state.phase === 'lobby' && (
            <span className="status-sub">
              {state.players.length} {state.players.length === 1 ? 'Spieler' : 'Spieler'} · {state.players.filter((p) => p.ready).length} bereit
            </span>
          )}
        </div>
      )}

      </div>
      {ev && <span className="sr-only" aria-live="polite">{ev.type}</span>}
    </div>
  );
}

const HOST_CAM_TIGHT_W = 250;
const MAX_FIT = 3;

/**
 * Die Seitenleiste hat eine feste Höhe. Passt der Inhalt nicht hinein (z. B. mit Rundenabzeichen und
 * "Zuletzt falsch"-Karte), wird sie stufenweise kompakter: kleinere Schrift/Abstände, zuletzt kleinere Host-Kamera.
 */
function useSidebarFit(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  const key = JSON.stringify(deps);
  const lastKey = useRef(key);
  useLayoutEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      if (fit !== 0) { setFit(0); return; }
    }
    const el = ref.current;
    if (el && fit < MAX_FIT && el.scrollHeight > el.clientHeight + 1) setFit(fit + 1);
  });
  return { ref, fit };
}

/** Zwischenstand zwischen den Spielen: Spielsiege (und Punkte, falls eingeblendet). */
function Standings({ state }: { state: PublicState }) {
  if (state.herzTeams.length)
    return (
      <div className="standings" data-testid="team-standings">
        <span className="status-label">Zwischenstand Teams</span>
        {state.herzTeams.map((r) => {
          const t = teamById(state, r.teamId);
          return (
            <div key={r.teamId} className="standing-row is-team" style={{ ['--pc' as string]: teamHex(t).hex }}>
              <span className="standing-name">{t?.name}</span>
              <span className="standing-wins">{r.wins} {r.wins === 1 ? 'Sieg' : 'Siege'}</span>
              <span className="standing-points">{r.score} P</span>
            </div>
          );
        })}
      </div>
    );
  // Nach dem letzten Spiel: Reihenfolge und Wertung genau wie auf dem Podium
  if (state.phase === 'final' && state.finalRows)
    return (
      <div className="standings" data-testid="final-standings">
        <span className="status-label">Gesamtwertung</span>
        {state.finalRows.map((r) => (
          <div key={r.playerId} className="standing-row">
            <span className="standing-name">{r.rank}. {r.name}</span>
            <span className="standing-wins">{r.roundWins} {r.roundWins === 1 ? 'Sieg' : 'Siege'}</span>
            <span className="standing-points">{r.score}</span>
          </div>
        ))}
      </div>
    );
  const rows = [...state.players].sort((a, b) => b.roundWins - a.roundWins || b.points - a.points);
  return (
    <div className="standings">
      <span className="status-label">Zwischenstand</span>
      {rows.map((p) => (
        <div key={p.id} className="standing-row">
          <span className="standing-name">{p.name}</span>
          <span className="standing-wins">{p.roundWins} {p.roundWins === 1 ? 'Sieg' : 'Siege'}</span>
          {state.showPoints && <span className="standing-points">{p.points} P</span>}
        </div>
      ))}
    </div>
  );
}

function CountdownDisplay({ state, clockOffset }: { state: PublicState; clockOffset: number }) {
  const cd = state.round?.countdown;
  const remaining = useCountdownRemaining(cd, clockOffset);
  if (!cd || cd.status === 'idle') return null;
  const secs = Math.ceil(remaining / 1000);
  const frac = cd.durationMs ? remaining / cd.durationMs : 0;
  const R = 40;
  const C = 2 * Math.PI * R;
  const urgent = cd.status === 'running' && remaining <= 3000;
  return (
    <div className={`countdown status-${cd.status} ${urgent ? 'urgent' : ''}`} data-testid="countdown">
      <svg viewBox="0 0 100 100" width="84" height="84" aria-hidden="true">
        <circle cx="50" cy="50" r={R} className="cd-track" />
        <circle cx="50" cy="50" r={R} className="cd-bar" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} transform="rotate(-90 50 50)" />
      </svg>
      <div className="cd-text">
        {cd.status === 'expired' ? (
          <span className="cd-expired display">Zeit!</span>
        ) : (
          <>
            <span className="cd-secs display" data-testid="countdown-secs">{secs}</span>
            <span className="cd-label">{cd.status === 'paused' ? 'Halt' : 'Sek.'}</span>
          </>
        )}
      </div>
    </div>
  );
}

function LastEventCard({ state }: { state: PublicState }) {
  const round = state.round!;
  const ev = round.lastEvent;
  const last = [...round.history].reverse().find((h) => h.type !== 'skip');
  if (!ev || !last)
    return (
      <div className="last-card empty">
        <span className="last-label">Letzte Antwort</span>
        <span className="last-empty-text">Noch keine Antwort</span>
      </div>
    );
  const field = last.fieldId ? round.fields.find((f) => f.id === last.fieldId) : undefined;
  return (
    <div key={last.seq} className={`last-card ${last.type}`} data-testid="last-card">
      <span className="last-label">{last.type === 'correct' ? 'Zuletzt bestätigt' : 'Zuletzt falsch'}</span>
      <div className="last-body">
        {last.type === 'correct' && field?.image ? (
          <SmoothImg className="last-img" src={field.image} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
        ) : (
          <span className="last-icon">{last.type === 'correct' ? '✓' : '✕'}</span>
        )}
        <div className="last-text">
          <span className="last-answer display">{last.type === 'correct' ? last.fieldName : last.note ?? 'Falsche Antwort'}</span>
          <span className="last-player">{last.playerName}{last.type === 'wrong' ? ' · −1 Herz' : ''}</span>
        </div>
      </div>
    </div>
  );
}

function LobbyMain({ state }: { state: PublicState }) {
  return (
    <div className="lobby-main">
      <div className="lobby-head">
        <span className="eyebrow">Gleich geht's los</span>
        <h1 className="lobby-title">Wer nennt den letzten Begriff?</h1>
      </div>
      <ol className="rules">
        <li><b>Reihum nennen.</b> Jede Runde hat eine Kategorie. Wer am Zug ist, nennt einen passenden Begriff, der noch nicht gefallen ist.</li>
        <li><b>Richtig?</b> Das Feld wird aufgedeckt und der Nächste ist dran.</li>
        {activeTeams(state).length ? (
          <li><b>Falsch oder doppelt?</b> Das kostet dein Team ein Herz. Jedes Team hat gemeinsame Herzen, ohne Herzen ist das Team raus.</li>
        ) : (
          <li><b>Falsch oder doppelt?</b> Das kostet ein Herz. Ohne Herzen ist man für die Runde raus.</li>
        )}
        <li><b>Wer am längsten durchhält,</b> gewinnt das Spiel. Nach {state.totalGames} {state.totalGames === 1 ? 'Spiel' : 'Spielen'} gibt es die Gesamtwertung.</li>
      </ol>
    </div>
  );
}

function JeopardyLobbyMain({ state }: { state: PublicState }) {
  return (
    <div className="lobby-main jlobby-main" data-testid="lobby-jeopardy">
      <div className="lobby-head">
        <span className="eyebrow">Jeopardy · Gleich geht's los</span>
        <h1 className="lobby-title">Wer räumt das Brett ab?</h1>
      </div>
      <div className="jlobby-strip" aria-hidden="true">
        {[100, 200, 300, 400, 500].map((v, i) => (
          <span key={v} className="jlobby-tile display" style={{ animationDelay: `${i * 70}ms` }}>{v}</span>
        ))}
      </div>
      <ol className="rules">
        <li><b>Reihum wählen.</b> Wer am Zug ist, sucht sich ein Feld aus und antwortet sofort, ohne Buzzer.</li>
        <li><b>Richtig?</b> Du bekommst die Punkte des Felds. <b>Falsch?</b> Sie werden dir abgezogen.</li>
        <li><b>Klauen.</b> Nach einer falschen Antwort dürfen die {activeTeams(state).length ? 'anderen Teams' : 'anderen'} buzzern, für die halben Punkte.</li>
        <li><b>Zwei Boards.</b> Im zweiten Board zählt alles doppelt. Wer am Ende vorn liegt, gewinnt.</li>
      </ol>
    </div>
  );
}

function ResultMain({ result, state, still }: { result: RoundResult; state: PublicState; still?: boolean }) {
  const winners = result.rows.filter((r) => result.winnerIds.includes(r.playerId));
  const reasonText = {
    allEliminated: 'Alle Herzen sind aufgebraucht.',
    oneLeft: 'Nur noch ein Spieler ist übrig.',
    allUsed: 'Alle Felder wurden genannt.',
    host: 'Der Host hat die Runde beendet.',
  }[result.reason];
  const wTeam = winningTeam(state, result.winnerIds);
  return (
    <div className={`result-main ${still ? '' : 'round-enter'}`} data-testid={still ? undefined : 'round-result'}>
      <div className="result-head">
        <span className="eyebrow">Spiel {result.gameIndex + 1} · {result.categoryTitle}</span>
        <h1 className="result-title">
          {wTeam
            ? `${wTeam.name} gewinnt!`
            : winners.length === 1
            ? `${winners[0].name} gewinnt!`
            : winners.length === 2
              ? `Unentschieden zwischen ${winners[0].name} und ${winners[1].name}`
              : winners.length > 2
                ? `Unentschieden zwischen ${winners.length} Spielern`
                : 'Spiel beendet'}
        </h1>
        <span className="muted result-reason">{reasonText}</span>
      </div>
      {/* Platzierung gilt nur für dieses Spiel. Punkte: groß was in diesem Spiel dazukam, klein der Gesamtstand,
          damit "5. Platz mit 12 P" nicht wie ein Fehler aussieht (Nick 21.12.). */}
      <div className={`result-table ${state.showPoints ? 'with-points' : ''}`}>
        <div className="result-row header">
          <span className="rank" />
          <span className="rname">Platzierung in diesem Spiel</span>
          <span />
          <span />
          <span />
          {state.showPoints && <span className="rpoints">Dieses Spiel</span>}
          {state.showPoints && <span className="rtotal">Gesamt</span>}
        </div>
        {result.rows.map((r) => (
          <div key={r.playerId} className={`result-row ${result.winnerIds.includes(r.playerId) ? 'winner' : ''} ${r.eliminated ? 'out' : ''}`}>
            <span className="rank display">{r.rank}.</span>
            <span className="rname"><TeamDot state={state} playerId={r.playerId} />{r.name}</span>
            <Hearts hearts={r.hearts} max={r.maxHearts} size={24} />
            <span className="rstat">{r.correct} richtig</span>
            {r.eliminated ? <span className="rtag out">Ausgeschieden</span> : <span className="rtag">Im Spiel</span>}
            {state.showPoints && <span className="rpoints" data-testid={`round-points-${r.name}`}>{(r.roundPoints ?? 0) >= 0 ? '+' : '−'}{Math.abs(r.roundPoints ?? 0)} P</span>}
            {state.showPoints && <span className="rtotal" data-testid={`total-points-${r.name}`}>{r.points} P</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Gesamtwertung: Siegerehrung mit Podium wie bei Jeopardy (Nick 21.12.). */
function FinalMain({ rows, state, streamFor, selfId, localStream, mainW, mainH }: { rows: FinalRow[]; state: PublicState; streamFor: (id: string) => MediaStream | null; selfId: string | null; localStream: MediaStream | null; mainW: number; mainH: number }) {
  const wins = (n: number) => `${n} ${n === 1 ? 'Spielsieg' : 'Spielsiege'}`;
  const common = { state, streamFor, selfId, localStream, mainW, mainH, testId: 'final-result' };
  const teamRows = herzTeamPodiumRows(state);
  return (
    <>
      {/* Übergang: Das letzte Rundenergebnis fliegt nach rechts weg, dann beginnt die Siegerehrung */}
      {state.lastResult && (
        <div className="jfinal-board-out" aria-hidden="true">
          <ResultMain result={state.lastResult} state={state} still />
        </div>
      )}
      {teamRows.length ? (
        <TeamPodiumView {...common} rows={teamRows} subOf={(r) => wins(state.herzTeams.find((t) => t.teamId === r.team.id)?.wins ?? 0)} />
      ) : (
        <PodiumView {...common} rows={rows.map((r) => ({ playerId: r.playerId, name: r.name, score: r.score, rank: r.rank, sub: wins(r.roundWins) }))} />
      )}
    </>
  );
}

/** "X gewinnt die Show!" für die Seitenleiste während der Siegerehrung. */
function finalWinnerText(state: PublicState): string {
  if (state.herzTeams.length) {
    const top = state.herzTeams.filter((r) => r.rank === 1);
    return top.length === 1 ? `${teamById(state, top[0].teamId)?.name ?? 'Team'} gewinnt die Show!` : 'Gleichstand an der Spitze';
  }
  const top = state.finalRows?.filter((r) => r.rank === 1) ?? [];
  return top.length === 1 ? `${top[0].name} gewinnt die Show!` : top.length > 1 ? 'Gleichstand an der Spitze' : 'Gesamtwertung';
}

/** Teamwertung von Letztes Herz als Podium-Zeilen. */
function herzTeamPodiumRows(state: PublicState): TeamRow[] {
  return state.herzTeams
    .map((r) => {
      const team = teamById(state, r.teamId);
      return team ? { team, memberIds: state.players.filter((p) => p.teamId === r.teamId).map((p) => p.id), score: r.score, rank: r.rank } : null;
    })
    .filter((r): r is TeamRow => !!r);
}


/** Farbiger Punkt vor einem Namen, wenn Teams gespielt werden. */
function TeamDot({ state, playerId }: { state: PublicState; playerId: string }) {
  const t = teamOfPlayer(state, playerId);
  if (!t) return null;
  return <span className="team-dot" style={{ background: teamHex(t).hex }} title={t.name} />;
}
