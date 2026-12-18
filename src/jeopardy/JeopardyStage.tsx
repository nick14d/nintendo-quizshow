import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { PublicState } from '../../shared/types';
import type { JPublicQuestion, JPublicState } from '../../shared/jeopardy';
import { StageScaler, STAGE_H, STAGE_W } from '../components/StageScaler';
import { CameraTile } from '../components/CameraTile';
import { colorFor } from '../../shared/colors';
import { camGroups, jTeamRows, sameTeam, TEAM_BOX_PAD, teamHex, teamOfPlayer, unitName } from '../lib/teams';
import { CamRow } from '../components/CamRow';
import type { TeamRow } from '../../shared/teams';
import { BoardView, designVars } from './BoardView';
import { SmoothImg } from '../components/SmoothImg';
import { ItemSlot, ItemIcon, ITEMBOX_IMG } from './ItemSlot';
import type { JPrivateState, JStreamState, JChompRun } from '../../shared/jeopardy';
import { BigTimer, BowserIntro, ChompCallout, ChompRun, CHOMP_MS, LensVeil, ItemUseBanner, LensCard, ModBadges } from './ItemEffects';
import type { PublicItem } from '../../shared/items';
import { sfx, soundEnabled, soundVolume, useSoundEnabled, useSoundVolume } from '../lib/sound';

const PAD = 24;
const GAP = 24;
const SIDEBAR_W = 400;
const NAME_H = 42;
const CAM_MAX_W = 310;

function camTileWidth(n: number, boxes = 0) {
  const avail = STAGE_W - PAD * 2 - boxes * TEAM_BOX_PAD * 2;
  const gap = n > 8 ? 12 : 16;
  return { width: Math.floor(Math.min(CAM_MAX_W, (avail - gap * Math.max(0, n - 1)) / Math.max(1, n))), gap };
}

interface Props {
  state: PublicState;
  clockOffset: number;
  streams: Map<string, MediaStream>;
  selfId?: string | null;
  localStream?: MediaStream | null;
  /** Vorschau im Editor: kein Fenster-Vollbild, keine Töne. */
  contained?: boolean;
  /** Nur Teilnehmer: eigenes Item (alle anderen sehen nur ein ?). */
  jPrivate?: JPrivateState | null;
  /** Nur Streamview: geheime Item-Infos (Minen, Auge der Wahrheit). */
  jStream?: JStreamState | null;
  /** Nur Teilnehmer: eigenes Item einsetzen (Ziel: Spieler-ID oder Feld). Liefert Fehlertext oder null. */
  onUseItem?: (target?: unknown) => Promise<string | null>;
}

/** Öffentliche Jeopardy-Bühne (Streamview und Teilnehmer). Enthält nur, was der Server öffentlich schickt. */
export function JeopardyStage({ state, clockOffset, streams, selfId, localStream, contained, jPrivate, jStream, onUseItem }: Props) {
  const j = state.jeopardy!;
  const n = state.players.length;
  const camBoxes = camGroups(state, state.players).filter((g) => g.team).length;
  const { width: tileW, gap: camGap } = camTileWidth(n, camBoxes);
  const camRowH = Math.round(tileW * 0.75) + NAME_H;
  const mainW = STAGE_W - PAD * 2 - SIDEBAR_W - GAP;
  const mainH = STAGE_H - PAD * 2 - GAP - camRowH;
  const q = j.question;
  const mainRef = useRef<HTMLDivElement>(null);
  const chomp = useChompPhase(j.chompRun, clockOffset);
  const showQuestion = j.phase === 'question' && q && !q.peek && !chomp.hold;
  const silent = !!contained;
  const use = useItemUse(j, jPrivate ?? null, selfId ?? null, onUseItem);
  const teamRows = jTeamRows(state, j.scores);
  const winners = new Set(
    !j.final ? [] : teamRows.length ? teamRows.filter((r) => r.rank === 1).flatMap((r) => r.memberIds) : j.final.filter((r) => r.rank === 1).map((r) => r.playerId),
  );
  const lj = j.lastJudgement;

  useJeopardySounds(j, !contained);

  const streamFor = (id: string) => (id === selfId && localStream ? localStream : streams.get(id) ?? null);
  const itemById = (id: string | null | undefined) => (id ? j.items.find((it) => it.id === id) ?? null : null);
  const slotSize = Math.max(38, Math.min(62, Math.round(tileW * 0.19)));
  const slotFor = (pid: string) => {
    const mine = selfId && sameTeam(state, selfId, pid) && jPrivate?.held ? itemById(jPrivate.held) : null;
    if (mine)
      return (
        <ItemSlot
          mode="item"
          item={mine}
          size={slotSize}
          tip={use.dialog || use.targeting ? null : { title: mine.name, text: mine.description, usage: `${mine.usage} Klicken zum Einsetzen.` }}
          testId={`item-slot-${pid}`}
          pulseKey={jPrivate?.gainSeq}
          onClick={onUseItem && !use.targeting ? use.open : undefined}
        />
      );
    if (j.itemHolders.includes(pid)) return <ItemSlot mode="hidden" size={slotSize} testId={`item-slot-${pid}`} />;
    return <ItemSlot mode="empty" size={slotSize} testId={`item-slot-${pid}`} />;
  };
  const hasItems = j.items.length > 0;
  const mines = jPrivate?.mines ?? jStream?.mines ?? [];
  const lens = jPrivate?.lens ?? jStream?.lens ?? null;
  const paralyzed = new Set(j.paralyzed);
  const myTeam = teamOfPlayer(state, selfId);
  const pickable = (pid: string) => use.targeting === 'player' && pid !== selfId && !paralyzed.has(pid) && !(myTeam && teamOfPlayer(state, pid)?.id === myTeam.id);

  return (
    <StageScaler contained={contained}>
      <div className={`stage-root jstage phase-${j.phase} ${use.targeting ? `is-targeting target-${use.targeting}` : ''}`} data-testid="jeopardy-stage" data-phase={j.phase} style={{ ...designVars(j.design), ['--t-bg' as string]: j.design.background } as CSSProperties}>
        <aside className="stage-sidebar" style={{ left: PAD, top: PAD, width: SIDEBAR_W, height: mainH }}>
          <JSidebar state={state} j={j} hostStream={streams.get('host') ?? null} chompHold={chomp.hold} />
        </aside>

        <main className="stage-main" ref={mainRef} style={{ left: PAD + SIDEBAR_W + GAP, top: PAD, width: mainW, height: mainH }}>
          {j.phase === 'final' && j.final ? (
            <>
              {/* Übergang: Das Brett fliegt nach rechts weg, dann beginnt die Siegerehrung */}
              <div className="jfinal-board-out" aria-hidden="true">
                <BoardView categories={j.categories} rows={j.rows} design={j.design} width={mainW} height={mainH} active={null} animKey={j.gameSeq} still />
              </div>
              {teamRows.length ? (
                <TeamFinalView rows={teamRows} state={state} streamFor={streamFor} selfId={selfId ?? null} localStream={localStream ?? null} mainW={mainW} mainH={mainH} />
              ) : (
                <FinalView j={j} state={state} streamFor={streamFor} selfId={selfId ?? null} localStream={localStream ?? null} mainW={mainW} mainH={mainH} />
              )}
            </>
          ) : showQuestion ? (
            <QuestionCard key={`${q.categoryIndex}-${q.rowIndex}-${q.openedAt}`} q={q} j={j} state={state} width={mainW} height={mainH} clockOffset={clockOffset} silent={silent} />
          ) : (
            <BoardView
              categories={j.categories}
              rows={j.rows}
              design={j.design}
              width={mainW}
              height={mainH}
              active={q && !chomp.hold ? { ci: q.categoryIndex, ri: q.rowIndex } : null}
              animKey={j.gameSeq}
              onTile={use.targeting === 'field' ? (ci, ri) => use.pick({ ci, ri }) : undefined}
              tileExtra={(ci, ri) => {
                const t = j.categories[ci]?.tiles[ri];
                const d = t?.dropped;
                // Icons passen sich der Feldhöhe an (bei 5×5 kleiner), zwei übereinander müssen ins Feld passen
                const slotPx = Math.max(24, Math.min(50, Math.round(mainH / Math.max(1, j.rows) / 4)));
                const mined = mines.some((m) => m.ci === ci && m.ri === ri);
                return (
                  <>
                    {d && <ItemSlot className="tile-item" mode="item" item={itemById(d)} size={slotPx} greyed testId={`tile-item-${ci}-${ri}`} />}
                    {t?.hadItem && (
                      <img className="tile-itembox" src={ITEMBOX_IMG} alt="Hier lag ein Item" style={{ width: slotPx, top: d ? 10 + slotPx : 6 }} draggable={false} data-testid={`tile-itembox-${ci}-${ri}`} />
                    )}
                    {t?.luma && !t.played && (
                      <span className="tile-luma" data-testid={`tile-luma-${ci}-${ri}`}>
                        <img src="/items/luma.webp" alt="Luma" style={{ width: slotPx }} />
                      </span>
                    )}
                    {mined && !t?.played && (
                      <>
                        {/* Gestrichelter Rahmen, der um das verminte Feld herumläuft */}
                        <svg className="tile-mine-ring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                          <rect x="1.2" y="1.6" width="97.6" height="96.8" rx="2.5" ry="4" pathLength={100} vectorEffect="non-scaling-stroke" />
                        </svg>
                        <img className="tile-mine" src="/items/ink.webp" alt="Tintenmine" style={{ width: slotPx }} data-testid={`tile-mine-${ci}-${ri}`} />
                      </>
                    )}
                  </>
                );
              }}
            />
          )}
          {j.chompRun && q && j.phase === 'question' && q.categoryIndex === j.chompRun.ci && q.rowIndex === j.chompRun.ri && (
            <ChompCallout key={`cc${j.chompRun.seq}`} run={j.chompRun} clockOffset={clockOffset} category={q.categoryTitle} value={q.value} who={unitName(state, j.chompRun!.targetId)} />
          )}
          {chomp.run && <ChompRun key={chomp.run.seq} run={chomp.run} mainRef={mainRef} clockOffset={clockOffset} silent={silent} onDone={chomp.done} />}
          {lens && j.phase !== 'final' && <LensCard lens={lens} state={state} silent={silent} />}
          {!lens && j.lensShown && j.lensBy && j.phase === 'board' && <LensVeil who={unitName(state, j.lensBy)} />}
          <ItemUseBanner j={j} state={state} itemById={itemById} silent={silent} />
          <ItemFx j={j} state={state} itemById={itemById} silent={silent} selfId={selfId ?? null} />
          {lj && j.phase === 'question' && <div key={`jf${lj.seq}`} className={`main-flash ${lj.correct ? 'correct' : 'wrong'}`} data-testid={lj.correct ? 'correct-flash' : 'wrong-flash'} />}
          {j.paused && j.phase !== 'final' && (
            <div className="pause-overlay">
              <span className="display">Pause</span>
            </div>
          )}
        </main>

        {use.targeting && (
          <div className="jtarget-dim" data-testid="target-dim">
            <div className="jtarget-hint">
              <ItemIcon item={itemById(jPrivate?.held)} size={54} />
              <span className="display">{use.targeting === 'player' ? 'Wähle einen Spieler' : 'Wähle ein Feld für die Tintenmine'}</span>
              <button className="btn btn-sm" onClick={use.cancel} data-testid="target-cancel">Abbrechen</button>
            </div>
            {use.error && <div className="jtarget-error" data-testid="item-use-error">{use.error}</div>}
          </div>
        )}
        {j.phase === 'final' && j.final && j.final.length > 3 && !teamRows.length && (
          <footer className="stage-cams jfinal-rest-cams" style={{ left: PAD, right: PAD, bottom: PAD, height: camRowH, gap: camGap }} data-testid="final-rest-cams">
            {j.final.slice(3).map((r, i) => {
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
        )}
        <footer className={`stage-cams ${j.phase === 'final' ? 'jfinal-cams-out' : ''}`} style={{ left: PAD, right: PAD, bottom: PAD, height: camRowH, gap: camGap }} aria-hidden={j.phase === 'final' || undefined}>
          <CamRow
            state={state}
            players={state.players}
            tileW={tileW}
            flash={lj ? { kind: lj.correct ? 'correct' : 'wrong', seq: lj.seq, playerId: lj.playerId } : null}
            isActive={(p) => (j.phase === 'question' && j.answeringId === p.id) || (j.phase === 'board' && j.turnId === p.id)}
            pickable={use.targeting === 'player' ? pickable : undefined}
            onPick={(id) => use.pick(id)}
            render={(p, ctx) => {
            const locked = j.phase === 'question' && j.lockedOut.includes(p.id) && j.answeringId !== p.id;
            const won = winners.has(p.id);
            return (
              <CameraTile
                key={p.id}
                width={tileW}
                color={colorFor(p.color).hex}
                ink={colorFor(p.color).ink}
                name={p.name}
                stream={streamFor(p.id)}
                showVideo={p.hasCamera || (p.id === selfId && !!localStream)}
                mirrored={p.mirrored}
                points={teamRows.find((r) => r.memberIds.includes(p.id))?.score ?? j.scores[p.id] ?? 0}
                showPoints={ctx.showPoints}
                active={ctx.inTeam ? ctx.teamActive || won : (j.phase === 'question' && j.answeringId === p.id) || (j.phase === 'board' && j.turnId === p.id) || won}
                activeLabel={won ? 'Sieger' : j.phase === 'board' ? 'Am Zug' : 'Antwortet'}
                connected={p.connected}
                badge={locked ? 'Gesperrt' : undefined}
                wrongSeq={lj && !lj.correct && sameTeam(state, lj.playerId, p.id) ? lj.seq : null}
                correctSeq={lj && lj.correct && sameTeam(state, lj.playerId, p.id) ? lj.seq : null}
                corner={hasItems && ctx.showSlot ? slotFor(p.id) : undefined}
                extraClass={[ctx.cls, paralyzed.has(p.id) && 'is-paralyzed', use.targeting === 'player' && !ctx.inTeam && (pickable(p.id) ? 'is-pickable' : 'not-pickable')].filter(Boolean).join(' ')}
                onClick={!ctx.inTeam && pickable(p.id) ? () => use.pick(p.id) : undefined}
              />
            );
          }} />
          {n === 0 && <div className="cams-empty">Noch keine Spieler in der Lobby</div>}
        </footer>
        {showQuestion && q.mods.half && !q.resolved && <BowserIntro key={`b${q.openedAt}`} q={q} clockOffset={clockOffset} delay={q.mods.chomp ? CHOMP_MS : 0} silent={silent} />}
        {use.dialog && jPrivate?.held && <ItemUseDialog item={itemById(jPrivate.held)} busy={use.busy} error={use.error} onUse={use.confirm} onClose={use.cancel} />}
      </div>
    </StageScaler>
  );
}

/** Punktzahl mit echtem Minuszeichen. */
export const fmtScore = (n: number) => (n < 0 ? `−${Math.abs(n)}` : String(n));

/**
 * Passt die Seitenleiste stufenweise an, bis die Rangliste vollständig hineinpasst
 * (wie useSidebarFit bei Letztes Herz): 1 = kompakte Zeilen, 2 = kleinere Host-Kamera, 3 = noch kleiner.
 */
function useRankFit(key: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  const last = useRef(key);
  useLayoutEffect(() => {
    if (last.current !== key) {
      last.current = key;
      if (fit !== 0) return setFit(0);
    }
    const el = ref.current;
    if (el && fit < 3 && el.scrollHeight > el.clientHeight + 1) setFit(fit + 1);
  });
  return { ref, fit };
}

function JSidebar({ state, j, hostStream, chompHold }: { state: PublicState; j: JPublicState; hostStream: MediaStream | null; chompHold: boolean }) {
  const rows = rankRows(state, j);
  const teamRows = jTeamRows(state, j.scores);
  const { ref: rankRef, fit } = useRankFit(`${state.players.length}-${j.phase}-${state.hostHasCamera}-${teamRows.length}`);
  const topTeams = j.phase === 'final' ? teamRows.filter((r) => r.rank === 1) : [];
  const camW = fit >= 3 ? 190 : fit >= 2 ? 240 : CAM_MAX_W;
  const top = j.final?.filter((r) => r.rank === 1) ?? [];
  const answering = state.players.find((p) => p.id === j.answeringId);
  const turnName = j.phase === 'board' && j.turnId ? unitName(state, j.turnId) : null;
  const q = j.question;
  return (
    <div className="sidebar-inner">
      {/* Nur der Schriftzug, ohne Boardname und Fortschritt (Nick 17.12.) */}
      <div className="sidebar-band jband jband-solo">
        <span className="jlogo-word jlogo-big display">Jeopardy</span>
      </div>
      <div className={`sidebar-body jfit-${fit}`}>
        <div className="host-cam">
          <CameraTile name={state.hostName} width={camW} stream={hostStream} showVideo={state.hostHasCamera} mirrored={state.hostMirrored} isHost connected={state.hostConnected} color="#e4312b" />
        </div>
        <div className="jstatus" data-testid="jeopardy-status">
          {(j.round > 1 || j.double) && j.phase !== 'final' && (
            <div className="round-badges jround-badges" data-testid="jeopardy-round-badge">
              {j.round > 1 && <span className="round-badge">Runde {j.round}</span>}
              {j.double && <span className="round-badge double">Doppelte Punkte</span>}
            </div>
          )}
          <span className="status-label">{j.phase === 'final' ? 'Endstand' : j.phase === 'question' && q && !chompHold ? `${q.categoryTitle} · ${q.value}` : 'Spielbrett'}</span>
          <span className={`jstatus-text display ${answering ? 'is-answering' : j.buzzer === 'open' ? 'is-open' : ''}`} key={`${j.phase}-${j.answeringId}-${j.buzzer}`}>
            {chompHold
              ? 'Der Kettenhund wählt!'
              : j.phase === 'final'
              ? teamRows.length
                ? topTeams.length === 1 ? `${topTeams[0].team.name} gewinnt` : 'Gleichstand'
                : top.length === 1 ? `${top[0].name} gewinnt` : top.length > 1 ? 'Gleichstand' : 'Spiel beendet'
              : j.phase !== 'question'
                ? turnName
                  ? `${turnName} wählt`
                  : 'Frage wählen'
                : q?.resolved
                  ? 'Aufgelöst'
                  : answering
                    ? `${unitName(state, answering.id)} antwortet`
                    : j.buzzer === 'open'
                      ? j.steal
                        ? `Klauen: ${j.stealValue}`
                        : 'Buzzer frei'
                      : 'Buzzer gesperrt'}
          </span>
        </div>
        <div className="jrank" ref={rankRef} data-testid="jeopardy-ranking">
          {teamRows.length > 0 && (
            <>
              <span className="status-label">Teams</span>
              {teamRows.map((r) => (
                <div key={r.team.id} className={`jrank-row is-team ${r.rank === 1 && r.score > 0 ? 'is-lead' : ''}`} style={{ ['--pc' as string]: teamHex(r.team).hex, ['--pc-ink' as string]: teamHex(r.team).ink }} data-testid={`jteam-${r.team.name}`}>
                  <span className="jrank-pos display">{r.rank}</span>
                  <span className="jrank-dot" />
                  <span className="jrank-name">{r.team.name}</span>
                  <span className="jrank-score display">{fmtScore(r.score)}</span>
                </div>
              ))}
            </>
          )}
          {!teamRows.length && <span className="status-label">Rangliste</span>}
          {!teamRows.length && rows.map((r) => (
            <div key={r.id} className={`jrank-row ${r.rank === 1 && r.score > 0 ? 'is-lead' : ''} ${j.answeringId === r.id && j.phase === 'question' ? 'is-answering' : ''}`} style={{ ['--pc' as string]: r.color }}>
              <span className="jrank-pos display">{r.rank}</span>
              <span className="jrank-dot" />
              <span className="jrank-name">{r.name}</span>
              <span className="jrank-score display">{fmtScore(r.score)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function rankRows(state: PublicState, j: JPublicState) {
  const rows = state.players.map((p) => ({ id: p.id, name: p.name, score: j.scores[p.id] ?? 0, color: colorFor(p.color).hex, rank: 0 }));
  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'de'));
  rows.forEach((r, i) => (r.rank = i > 0 && rows[i - 1].score === r.score ? rows[i - 1].rank : i + 1));
  return rows;
}

function questionFont(len: number, hasMedia: boolean) {
  const base = len < 50 ? 64 : len < 100 ? 56 : len < 180 ? 46 : len < 300 ? 38 : 32;
  return Math.round(base * (hasMedia ? 0.78 : 1));
}

function QuestionCard({ q, j, state, width, height, clockOffset, silent }: { q: JPublicQuestion; j: JPublicState; state: PublicState; width: number; height: number; clockOffset: number; silent: boolean }) {
  const cat = j.categories[q.categoryIndex];
  const answering = state.players.find((p) => p.id === j.answeringId);
  const lj = j.lastJudgement;
  const ljPlayer = lj ? state.players.find((p) => p.id === lj.playerId) : null;
  // Im Teamspiel steht überall das Team statt der einzelnen Person (Nick 18.12.)
  const ansName = answering ? unitName(state, answering.id) : '';
  const hasVisual = !!(q.image || q.video);
  // Video füllt fast das ganze Feld, die Frage steht klein darunter (Nick 17.12.)
  const font = Math.round(questionFont(q.question.length, hasVisual) * (q.video ? 0.72 : 1));
  // Tintenmine: Geräusch, sobald das verminte Feld aufgeht (nur frisch, nicht beim Nachladen)
  useEffect(() => {
    if (!q.mods.mine || silent || !soundEnabled() || soundVolume() === 0) return;
    if (Date.now() + clockOffset - q.openedAt > (q.mods.chomp ? CHOMP_MS : 0) + 3000) return;
    sfx.item('ink');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="jq-card" style={{ width, height, ...(cat?.color ? { ['--jb-cat' as string]: cat.color } : {}) }} data-testid="jeopardy-question">
      {q.hasItem && <img className="jq-itembox" src={ITEMBOX_IMG} alt="Itembox" data-testid="jq-itembox" draggable={false} />}
      {q.timer && !q.resolved && <BigTimer key={q.timer.endsAt} timer={q.timer} clockOffset={clockOffset} />}
      <div className="jq-head">
        <span className="jq-cat display">{q.categoryTitle}</span>
        {j.steal && !q.resolved ? (
          <span className="jq-value is-steal display" data-testid="jq-steal">
            <small>Klauen</small> {j.stealValue}
          </span>
        ) : (
          <span className="jq-value display">{q.value}</span>
        )}
      </div>
      <div className={`jq-body ${hasVisual ? 'has-visual' : ''} ${q.video ? 'has-video' : ''} ${q.revealed ? 'is-revealed' : ''}`}>
        {q.image && <SmoothImg className="jq-image" src={q.image.url} alt="" data-testid="jq-image" />}
        {q.video && <SyncedMedia kind="video" url={q.video.url} media={q.media} clockOffset={clockOffset} silent={silent} />}
        <p className="jq-text" style={{ fontSize: font }} data-testid="jq-text">{q.question}</p>
        {q.audio && (
          <div className={`jq-audio ${q.media.playing ? 'is-playing' : ''}`}>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" /><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            <span>{q.media.playing ? 'Ton läuft' : 'Tonfrage'}</span>
            <SyncedMedia kind="audio" url={q.audio.url} media={q.media} clockOffset={clockOffset} silent={silent} />
          </div>
        )}
        {q.hint && !q.revealed && <p className="jq-hint">Hinweis: {q.hint}</p>}
        {q.lumaTip && !q.revealed && (
          <p className="jq-luma" data-testid="jq-luma">
            <img src="/items/luma.webp" alt="" /> Luma-Tipp: {q.lumaTip}
          </p>
        )}
        {q.revealed && q.answer && (
          <div className="jq-answer" data-testid="jq-answer">
            <span className="jq-answer-label">Antwort</span>
            <span className="jq-answer-text display">{q.answer}</span>
            {q.explanation && <span className="jq-explain">{q.explanation}</span>}
            {q.source && <span className="jq-source">Quelle: {q.source}</span>}
          </div>
        )}
      </div>
      <ModBadges q={q} state={state} />
      <div className="jq-foot">
        {lj && ljPlayer && (
          <span key={lj.seq} className={`jq-verdict ${lj.correct ? 'ok' : 'bad'}`} data-testid="jq-verdict">
            {lj.correct ? 'Richtig' : 'Falsch'} · {unitName(state, ljPlayer.id)} {lj.delta > 0 ? '+' : '−'}{Math.abs(lj.delta)}
          </span>
        )}
        {!q.resolved && answering && (
          <span key={`a${answering.id}`} className="jq-turn" style={{ ['--pc' as string]: colorFor(answering.color).hex, ['--pc-ink' as string]: colorFor(answering.color).ink }} data-testid="jq-answering">
            {ansName} {j.answeringBy === 'buzzer' ? (j.steal ? 'will klauen' : 'hat gebuzzert') : 'antwortet'}
          </span>
        )}
        {j.itemOffer && (
          <span className="jq-item-note" data-testid="jq-item-offer">{unitName(state, j.itemOffer)} entscheidet: Item behalten oder tauschen</span>
        )}
        {!q.resolved && !answering && j.buzzer === 'open' && <span className="jq-buzz-open" data-testid="jq-buzz-open">{j.steal ? `Buzzer frei · ${j.stealValue} Punkte klauen` : 'Buzzer frei'}</span>}
      </div>
    </div>
  );
}

/** Aktuelle Stelle von Ton/Video in Sekunden laut Host. */
export function mediaPosition(m: JPublicQuestion['media'], clockOffset: number): number {
  return Math.max(0, m.playing ? m.pos + (Date.now() + clockOffset - m.at) / 1000 : m.pos);
}

/** Spielt Ton/Video synchron zum Host: Start, Pause, Springen und Lautstärke kommen vom Server. */
function SyncedMedia({ kind, url, media, clockOffset, silent }: { kind: 'audio' | 'video'; url: string; media: JPublicQuestion['media']; clockOffset: number; silent: boolean }) {
  const ref = useRef<HTMLMediaElement | null>(null);
  const seen = useRef<number | null>(null);
  const [enabled] = useSoundEnabled();
  const [volume] = useSoundVolume();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Eigener Regler mal Host-Lautstärke
    el.volume = silent || !enabled ? 0 : Math.min(1, (volume / 100) ** 1.5 * media.volume);
    el.muted = silent || !enabled;
  }, [enabled, volume, silent, media.volume]);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen.current === media.seq) return;
    seen.current = media.seq;
    // Alle springen an die Stelle, die der Host vorgibt (auch wer später dazukommt)
    const sync = () => {
      const target = mediaPosition(media, clockOffset);
      if (Math.abs(el.currentTime - target) > 0.35) {
        try {
          el.currentTime = target;
        } catch {
          /* Metadaten noch nicht geladen */
        }
      }
      if (media.playing) void el.play().catch(() => {});
      else el.pause();
    };
    if (el.readyState >= 1) sync();
    else el.addEventListener('loadedmetadata', sync, { once: true });
    if (!media.playing) el.pause();
  }, [media, clockOffset]);
  if (kind === 'video')
    return <video ref={(e) => void (ref.current = e)} className="jq-video" src={url} playsInline preload="auto" data-testid="jq-video" />;
  return <audio ref={(e) => void (ref.current = e)} src={url} preload="auto" />;
}

/**
 * Endstand: Zuerst steht groß "X gewinnt!", dann schiebt sich die Überschrift nach oben weg und ein Podium
 * fährt hoch (3., 2., dann 1. Platz), oben drauf die Kameras der drei Besten. Ab Platz 4 eine Reihe darunter.
 */
/** Zeitplan der Siegerehrung in Sekunden (muss zu den Animationen in jeopardy.css passen). */
const FINAL_T = { podium: 4.3, first: 5.4, rest: 6.6 };

function FinalView({ j, state, streamFor, selfId, localStream, mainW, mainH }: { j: JPublicState; state: PublicState; streamFor: (id: string) => MediaStream | null; selfId: string | null; localStream: MediaStream | null; mainW: number; mainH: number }) {
  const rows = j.final!;
  const player = (id: string) => state.players.find((p) => p.id === id);
  const podium = rows.slice(0, 3);
  // Reihenfolge auf dem Podium: 2. links, 1. Mitte, 3. rechts
  const order = [podium[1], podium[0], podium[2]].filter(Boolean);
  const restH = 0;
  const blockH = [Math.round(mainH * 0.3), Math.round(mainH * 0.22), Math.round(mainH * 0.165)];
  const camW = Math.min(340, Math.floor((mainW - 120) / 3), Math.floor(((mainH - restH - blockH[0] - 60) - NAME_H) / 0.75));
  // Aufbau: 3. Platz zuerst, dann 2., zuletzt der Sieger
  const delayOf = [FINAL_T.first - FINAL_T.podium, 0.5, 0];
  const base = FINAL_T.podium;
  return (
    <div className="jfinal jfinal-pod" data-testid="jeopardy-final">
      <div className="jfinal-head">
        <h1 className="result-title">Siegerehrung</h1>
      </div>
      <div className="jpodium" style={{ bottom: restH }}>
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
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Siegerehrung im Teamspiel: gleicher Ablauf wie FinalView, aber je Podestplatz ein Team mit den Kameras
 * aller Mitglieder nebeneinander und dem Teamnamen im Block.
 */
function TeamFinalView({ rows, state, streamFor, selfId, localStream, mainW, mainH }: { rows: TeamRow[]; state: PublicState; streamFor: (id: string) => MediaStream | null; selfId: string | null; localStream: MediaStream | null; mainW: number; mainH: number }) {
  const podium = rows.slice(0, 3);
  const order = [podium[1], podium[0], podium[2]].filter(Boolean);
  // Mindesthöhen: Platz, Teamname und Punkte müssen auch auf dem niedrigsten Block Platz haben (Nick 18.12.)
  const blockH = [Math.max(220, Math.round(mainH * 0.3)), Math.max(185, Math.round(mainH * 0.22)), Math.max(160, Math.round(mainH * 0.165))];
  const colW = Math.min(620, Math.floor((mainW - 60) / Math.max(1, Math.min(3, rows.length))));
  const maxCamH = mainH - blockH[0] - 60 - NAME_H;
  const delayOf = [FINAL_T.first - FINAL_T.podium, 0.5, 0];
  const base = FINAL_T.podium;
  return (
    <div className="jfinal jfinal-pod" data-testid="jeopardy-final">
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
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Kurze Einblendung bei Item-Ereignissen: Jemand bekommt ein Item (alle sehen nur die Itembox),
 * oder ein Item fliegt aus dem Spiel (das sehen alle).
 */
function ItemFx({ j, state, itemById, silent, selfId }: { j: JPublicState; state: PublicState; itemById: (id: string | null | undefined) => PublicItem | null; silent: boolean; selfId: string | null }) {
  const ev = j.itemEvent;
  const first = useRef(ev?.seq ?? null);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!ev || ev.seq === first.current) return;
    setShown(ev.seq);
    // Nick: Zelda-"Item erhalten"-Sound, sobald jemand ein Item bekommt
    if (ev.kind === 'gain' && !silent && soundEnabled() && soundVolume() > 0) sfx.item('get');
    const t = setTimeout(() => setShown(null), 2900);
    return () => clearTimeout(t);
  }, [ev?.seq]);
  if (!ev || shown !== ev.seq) return null;
  // Wer das Item selbst bekommt, sieht stattdessen das Fenster "Neues Item!" (Nick 17.12.)
  // Im Teamspiel gilt das fürs ganze Team: alle Mitglieder sehen "Neues Item!"
  if (ev.kind === 'gain' && selfId && sameTeam(state, ev.playerId, selfId)) return null;
  const who = ev.playerId ? unitName(state, ev.playerId) : null;
  const item = itemById(ev.itemId);
  return (
    <div className="item-fx" data-testid={`item-fx-${ev.kind}`}>
      {ev.kind === 'gain' ? (
        <div className="item-fx-card gain">
          <img src={ITEMBOX_IMG} alt="" width={120} draggable={false} />
          <span className="item-fx-title display">{who ?? 'Jemand'} hat ein Item!</span>
          <span className="item-fx-sub">Welches, bleibt geheim.</span>
        </div>
      ) : (
        <div className="item-fx-card drop">
          <ItemIcon item={item} size={110} />
          <span className="item-fx-title display">{item?.name ?? 'Item'} fliegt raus</span>
          <span className="item-fx-sub">{who ? `${who} hat getauscht oder behalten` : 'Niemand hat das Feld gewonnen'}</span>
        </div>
      )}
    </div>
  );
}

/** Töne: richtig/falsch wie bei Letztes Herz, leiser Tick beim Buzzern, Fanfare beim Endstand. */
function useJeopardySounds(j: JPublicState, enabled: boolean) {
  const prev = useRef<{ judge: number | null; answering: string | null; phase: string } | null>(null);
  useEffect(() => {
    const cur = { judge: j.lastJudgement?.seq ?? null, answering: j.answeringId, phase: j.phase };
    const p = prev.current;
    prev.current = cur;
    if (!p || !enabled || !soundEnabled() || soundVolume() === 0) return;
    if (cur.phase === 'final' && p.phase !== 'final') return sfx.final();
    if (cur.judge !== null && cur.judge !== p.judge) return j.lastJudgement!.correct ? sfx.correct() : sfx.wrong();
    if (cur.answering && cur.answering !== p.answering && j.answeringBy === 'buzzer') sfx.tick();
  }, [j, enabled]);
}

/** Kettenhund: solange er läuft, bleibt das Spielbrett zu sehen (hold), danach geht die Frage auf. */
function useChompPhase(run: JChompRun | null, clockOffset: number) {
  const [, force] = useState(0);
  const [doneSeq, setDoneSeq] = useState<number | null>(null);
  const now = Date.now() + clockOffset;
  const hold = !!run && now < run.at + CHOMP_MS;
  const active = !!run && doneSeq !== run.seq && now < run.at + CHOMP_MS + 2500;
  useEffect(() => {
    if (!run) return;
    const left = run.at + CHOMP_MS - (Date.now() + clockOffset);
    if (left <= 0) return;
    const t = setTimeout(() => force((x) => x + 1), left + 20);
    return () => clearTimeout(t);
  }, [run, clockOffset]);
  return { hold, run: active ? run : null, done: () => run && setDoneSeq(run.seq) };
}

/** Eigenes Item einsetzen: Fenster, dann ggf. Spieler- oder Feldauswahl. */
function useItemUse(j: JPublicState, priv: JPrivateState | null, selfId: string | null, onUse?: (target?: unknown) => Promise<string | null>) {
  const [dialog, setDialog] = useState(false);
  const [targeting, setTargeting] = useState<'player' | 'field' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const held = priv?.held ?? null;
  const item = held ? j.items.find((x) => x.id === held) ?? null : null;
  // Item weg (eingesetzt, getauscht, Spiel vorbei): alles schließen
  useEffect(() => {
    if (!held) {
      setDialog(false);
      setTargeting(null);
    }
  }, [held]);
  useEffect(() => {
    if (!targeting) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setTargeting(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [targeting]);
  const send = async (target?: unknown) => {
    if (!onUse) return;
    setBusy(true);
    const err = await onUse(target);
    setBusy(false);
    setError(err);
    if (!err) {
      setDialog(false);
      setTargeting(null);
    }
  };
  return {
    dialog,
    targeting,
    busy,
    error,
    open: () => {
      setError(null);
      setDialog(true);
    },
    cancel: () => {
      setDialog(false);
      setTargeting(null);
      setError(null);
    },
    confirm: () => {
      if (!item) return;
      setError(null);
      if (item.target) {
        setDialog(false);
        setTargeting(item.target);
      } else void send();
    },
    pick: (target: unknown) => void send(target),
    selfId,
  };
}

function ItemUseDialog({ item, busy, error, onUse, onClose }: { item: PublicItem | null; busy: boolean; error: string | null; onUse: () => void; onClose: () => void }) {
  if (!item) return null;
  return (
    <div className="item-modal-back in-stage" onClick={onClose} data-testid="item-use-dialog">
      <div className="item-modal" onClick={(e) => e.stopPropagation()}>
        <h2>Dein Item</h2>
        <ItemIcon item={item} size={130} />
        <span className="item-name">{item.name}</span>
        <p>{item.description}</p>
        {item.usage && <p className="item-usage">{item.usage}</p>}
        {error && <p className="item-error" data-testid="item-use-error">{error}</p>}
        <div className="item-modal-actions">
          <button className="btn btn-lg" onClick={onClose}>Behalten</button>
          <button className="btn btn-primary btn-lg" disabled={busy} onClick={onUse} data-testid="item-use-go">
            {item.target === 'player' ? 'Spieler wählen' : item.target === 'field' ? 'Feld wählen' : 'Einsetzen'}
          </button>
        </div>
      </div>
    </div>
  );
}
