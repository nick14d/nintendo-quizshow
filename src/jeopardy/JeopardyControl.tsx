import { useEffect, useRef, useState } from 'react';
import type { HostState } from '../../shared/types';
import type { JeopardyCommand, JMediaState, JPublicClue } from '../../shared/jeopardy';
import { mediaPosition } from './JeopardyStage';
import { colorFor } from '../../shared/colors';
import { jTeamRows, sameTeam, teamHex, unitName } from '../lib/teams';
import { BoardView } from './BoardView';
import { CLUE_NAME, ClueBar, PixelImage } from './ClueStage';
import { SmoothImg } from '../components/SmoothImg';
import { mediaUrl, jApi } from './api';
import type { JBoardSummary } from '../../shared/jeopardy';
import { TIMER_OPTIONS } from '../../shared/items';

interface Props {
  hs: HostState;
  send: (cmd: JeopardyCommand) => Promise<boolean>;
  onBoards: () => void;
  onExit: () => void;
  streamUrl: string;
  adminKey: string;
  clockOffset: number;
}

type StepMode = 'q' | 'half' | 10 | 20 | 50;
/** Schritte für die Punkte-Knöpfe: Punktwert der Frage, die Hälfte (halb richtig) oder feste Beträge. */
const STEP_MODES: StepMode[] = ['q', 'half', 10, 20, 50];

type Confirm = 'reset' | 'end' | 'exit' | 'restart' | null;

/** Host-Pult während eines Jeopardy-Spiels. Zeigt Lösungen – nur im Host-Panel. */
export function JeopardyControl({ hs, send, onBoards, onExit, streamUrl, adminKey, clockOffset }: Props) {
  const st = hs.publicState;
  const j = st.jeopardy!;
  const jh = hs.jeopardy!;
  const [confirm, setConfirm] = useState<Confirm>(null);
  const boardBox = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 900, h: 520 });
  const q = j.question;
  const fullQ = q ? jh.board.categories[q.categoryIndex]?.questions[q.rowIndex] : undefined;
  const answering = st.players.find((p) => p.id === j.answeringId);
  const nameOf = (id: string | null | undefined) => st.players.find((p) => p.id === id)?.name ?? '';
  /** Im Teamspiel der Teamname (Zug, Items gehören dem Team). */
  const unitOf = (id: string | null | undefined) => unitName(st, id, '');
  const fire = (cmd: JeopardyCommand) => void send(cmd);
  const allPlayed = j.playedCount === j.totalCount;
  const itemName = (id: string) => j.items.find((x) => x.id === id)?.name ?? id;
  const lensPending = !!j.lensBy && !jh.stream.lens;
  const mineAt = (ci: number, ri: number) => jh.stream.mines.find((m) => m.ci === ci && m.ri === ri);
  const PENDING_TEXT: Record<string, string> = { bowser: 'Bowser wartet', chomp: 'Kettenhund wartet', cherry: 'Doppelkirsche', star: 'Superstern' };

  useEffect(() => {
    const el = boardBox.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [j.phase]);

  // Tastenkürzel (nicht beim Tippen in Eingabefeldern)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'p' && j.phase !== 'final') fire({ type: 'jPause', paused: !j.paused });
      if (j.phase !== 'question' || !q) return;
      if (q.clue && !q.resolved) {
        if (k === 'b' && !j.answeringId) fire(clueMain(q.clue, j.buzzer === 'open').cmd);
        const hint = k === 'h' ? nextHint(q.clue) : /^[1-5]$/.test(k) ? Number(k) - 1 : null;
        if (hint !== null) fire({ type: 'jClue', action: { hint } });
      } else if (k === 'b' && !q.resolved) fire({ type: 'jBuzzer', open: j.buzzer !== 'open' });
      if (k === 'r' && j.answeringId && !q.resolved) fire({ type: 'jJudge', correct: true });
      if (k === 'f' && j.answeringId && !q.resolved) fire({ type: 'jJudge', correct: false });
      if (k === 'a' && !q.revealed) fire({ type: 'jReveal' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const confirmBox = (text: string, ok: string, run: () => void, testId: string) => (
    <div className="confirm">
      <span className="small">{text}</span>
      <div className="confirm-actions">
        <button className="btn btn-danger btn-sm" onClick={() => { run(); setConfirm(null); }} data-testid={testId}>{ok}</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>Abbrechen</button>
      </div>
    </div>
  );

  const [stepMode, setStepMode] = useState<StepMode>('q');
  /** Countdown-Feld: Punkte der aktuellen Stufe. */
  const clue = q?.clue ?? null;
  const clueNow = clue ? clue.steps[clue.phase] : null;
  const qValue = clueNow ?? q?.value ?? (j.double ? 200 : 100);
  const step = stepMode === 'q' ? qValue : stepMode === 'half' ? Math.max(1, Math.round(qValue / 2)) : stepMode;
  /** Punkte, um die es bei der aktuellen Antwort geht (beim Klauen die Hälfte). */
  const pts = clueNow ?? (q ? (j.steal ? j.stealValue ?? q.value : q.value) : 0);
  /** Abzug bei Falsch: immer die Hälfte des Feldwerts (beim Klauen ebenso). */
  const wrongPts = clueNow !== null ? clueNow / 2 : q ? (j.steal ? j.stealValue ?? Math.round(q.value / 2) : Math.round(q.value / 2)) : 0;

  return (
    <div className="host-body jcontrol" data-testid="jeopardy-control">
      {/* ---------- Teilnehmer und Punkte ---------- */}
      <section className="host-col panel">
        <div className="col-head">
          <h2>Punkte</h2>
        </div>
        <div className="jstep" data-testid="jstep">
          <span className="muted small">Schritt</span>
          <div className="segmented small">
            {STEP_MODES.map((m) => (
              <button key={String(m)} className={stepMode === m ? 'on' : ''} onClick={() => setStepMode(m)} title={m === 'q' ? `Punktwert der Frage (${qValue})` : m === 'half' ? `Halber Punktwert der Frage (${Math.round(qValue / 2)})` : undefined} data-testid={`jstep-${m}`}>
                {m === 'q' ? qValue : m === 'half' ? `½ (${Math.max(1, Math.round(qValue / 2))})` : m}
              </button>
            ))}
          </div>
        </div>
        {jh.offer && (
          <div className="jc-offer" data-testid="jc-offer">
            <span><b>{unitOf(jh.offer.playerId)}</b> entscheidet: {jh.held[jh.offer.playerId] ? itemName(jh.held[jh.offer.playerId]) : 'altes Item'} behalten oder gegen <b>{itemName(jh.offer.itemId)}</b> tauschen.</span>
            <span className="small muted">Falls die Person nicht reagiert, kannst du für sie entscheiden:</span>
            <div className="confirm-actions">
              <button className="btn btn-sm" onClick={() => fire({ type: 'jItemChoice', swap: false })} data-testid="jc-item-keep">Behalten</button>
              <button className="btn btn-sm" onClick={() => fire({ type: 'jItemChoice', swap: true })} data-testid="jc-item-swap">Tauschen</button>
            </div>
          </div>
        )}
        {jTeamRows(st, j.scores).length > 0 && (
          <div className="jc-teams" data-testid="jc-teams">
            {jTeamRows(st, j.scores).map((r) => (
              <span key={r.team.id} className="jc-team" style={{ ['--pc' as string]: teamHex(r.team).hex, ['--pc-ink' as string]: teamHex(r.team).ink }}>
                {r.rank}. {r.team.name} <b>{r.score}</b>
              </span>
            ))}
          </div>
        )}
        <div className="jplayers">
          {st.players.length === 0 && <p className="muted">Keine Spieler.</p>}
          {[...st.players].map((p) => {
            const score = j.scores[p.id] ?? 0;
            const locked = j.lockedOut.includes(p.id);
            return (
              <div key={p.id} className={`jplayer ${j.answeringId === p.id ? 'is-answering' : ''} ${locked ? 'is-locked' : ''}`} data-testid={`jplayer-${p.name}`}>
                <span className="jplayer-name">
                  <span className="pm-dot" style={{ background: colorFor(p.color).hex }} />
                  {p.name}
                  {!p.connected && <span className="pm-tag out">getrennt</span>}
                  {j.answeringId === p.id && <span className="pm-tag turn">antwortet</span>}
                  {j.phase === 'board' && sameTeam(st, j.turnId, p.id) && <span className="pm-tag turn" data-testid={`jturn-tag-${p.name}`}>am Zug</span>}
                  {locked && <span className="pm-tag">gesperrt</span>}
                  {jh.held[p.id] && <span className="pm-tag item" title="Item (nur du und die Person sehen es)" data-testid={`jheld-${p.name}`}>{itemName(jh.held[p.id])}</span>}
                  {j.paralyzed.includes(p.id) && <span className="pm-tag paralyzed" title="Nächste falsche Antwort kostet doppelt, keine Items" data-testid={`jparalyzed-${p.name}`}>Blitz</span>}
                  {(jh.stream.pending[p.id] ?? []).map((k) => (
                    <span key={k} className="pm-tag fx" data-testid={`jpending-${p.name}-${k}`}>{PENDING_TEXT[k] ?? k}</span>
                  ))}
                </span>
                <div className="jplayer-actions">
                  <ScoreEdit score={score} onSet={(v) => fire({ type: 'jSetScore', playerId: p.id, score: v })} testId={`jscore-${p.name}`} />
                  <span className="jplayer-spacer" />
                  <button className="btn btn-sm jstep-btn is-minus" onClick={() => fire({ type: 'jAdjust', playerId: p.id, delta: -step })} aria-label={`${p.name} minus ${step}`} data-testid={`jminus-${p.name}`}>−{step}</button>
                  <button className="btn btn-sm jstep-btn is-plus" onClick={() => fire({ type: 'jAdjust', playerId: p.id, delta: step })} aria-label={`${p.name} plus ${step}`} data-testid={`jplus-${p.name}`}>+{step}</button>
                  {j.phase === 'board' && !sameTeam(st, j.turnId, p.id) && (
                    <button className="btn btn-sm btn-ghost" onClick={() => fire({ type: 'jTurn', playerId: p.id })} title="Dieser Spieler wählt das nächste Feld" data-testid={`jturn-${p.name}`}>Am Zug</button>
                  )}
                  {j.phase === 'question' && q && !q.resolved && j.answeringId !== p.id && (
                    <button className="btn btn-sm" onClick={() => fire({ type: 'jGrant', playerId: p.id })} data-testid={`jgrant-${p.name}`}>Antwortrecht</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ---------- Brett / Frage / Endstand ---------- */}
      <section className="host-col host-center">
        {j.phase === 'board' && (
          <div className="panel jc-board">
            <div className="col-head">
              <h2>{j.boardTitle}</h2>
              <span className="muted">{j.playedCount} von {j.totalCount} gespielt</span>
            </div>
            {j.lensBy && (
              <div className="jc-lens" data-testid="jc-lens">
                <img src="/items/lens.webp" alt="" />
                {lensPending ? (
                  <span><b>{nameOf(j.lensBy)}</b> nutzt das Auge der Wahrheit. Klick das Feld an, das {nameOf(j.lensBy)} sehen will. Nur {nameOf(j.lensBy)} und die Streamview sehen die Frage.</span>
                ) : (
                  <span><b>{nameOf(j.lensBy)}</b> sieht {jh.stream.lens!.categoryTitle} · {jh.stream.lens!.value}. Nimmt {nameOf(j.lensBy)} die Frage, klick das Feld nochmal an. Sonst ein anderes Feld.</span>
                )}
                <button className="btn btn-sm btn-ghost" onClick={() => fire({ type: 'jLensClose' })} data-testid="jc-lens-close">Auge schließen</button>
              </div>
            )}
            {jh.stream.mines.length > 0 && (
              <div className="jc-mines small muted" data-testid="jc-mines">
                Tintenminen: {jh.stream.mines.map((m) => `${j.categories[m.ci]?.title} · ${jh.board.categories[m.ci]?.questions[m.ri]?.value} (von ${nameOf(m.by)})`).join(', ')}
              </div>
            )}
            <div className="jc-turnline" data-testid="jc-turnline">
              {j.turnId ? <><b>{unitOf(j.turnId)}</b> ist am Zug. Klick das Feld an, das {unitOf(j.turnId)} wählt.</> : 'Feld anklicken zum Öffnen.'}
            </div>
            {allPlayed && <div className="jc-allplayed">Alle Fragen gespielt. Mach rechts mit dem nächsten Board weiter (die Punkte bleiben) oder beende das Spiel.</div>}
            <div className="jc-board-box" ref={boardBox}>
              <BoardView
                categories={j.categories}
                rows={j.rows}
                design={j.design}
                width={box.w}
                height={box.h}
                onTile={(ci, ri) => fire(lensPending ? { type: 'jLens', categoryIndex: ci, rowIndex: ri } : { type: 'jOpen', categoryIndex: ci, rowIndex: ri })}
                compact
                testId="jc-board"
                still
                tileExtra={(ci, ri) => {
                  const t = j.categories[ci].tiles[ri];
                  const fq = jh.board.categories[ci]?.questions[ri];
                  if (t?.played) return <span className="jc-tile-played">{t.wonBy ? nameOf(t.wonBy) : 'gespielt'}{t.dropped ? ` · ${itemName(t.dropped)} raus` : ''}</span>;
                  return fq ? (
                    <span className="jc-tile-q">
                      {fq.item && <span className="jc-tile-item">Item {itemName(fq.item)} · </span>}
                      {mineAt(ci, ri) && <span className="jc-tile-item">Mine · </span>}
                      {fq.lumaTip && <span className="jc-tile-item">Luma · </span>}
                      {fq.clue && <span className="jc-tile-clue" data-testid={`jc-tile-clue-${ci}-${ri}`}>{CLUE_NAME[fq.clue.kind]} · </span>}
                      {!fq.clue && [fq.image && 'Bild', fq.audio && 'Ton', fq.video && 'Video'].filter(Boolean).map((m) => (
                        <span key={m as string} className="jc-tile-media" data-testid={`jc-tile-media-${ci}-${ri}`}>{m} · </span>
                      ))}
                      {fq.answer}
                    </span>
                  ) : null;
                }}
              />
            </div>
          </div>
        )}

        {j.phase === 'question' && q && fullQ && (
          <div className="panel jc-question" data-testid="jc-question">
            <div className="jc-q-head">
              <span className="jc-q-cat">{q.categoryTitle}</span>
              <span className="jc-q-value display" data-testid="jc-q-value">{clueNow ?? q.value}</span>
              {clue && <span className="pm-tag turn">Countdown-Feld · {CLUE_NAME[clue.kind]}</span>}
              {j.steal && !q.resolved && <span className="pm-tag turn" data-testid="jc-steal">Klauen · halbe Punkte: {j.stealValue}</span>}
              {q.peek && <span className="pm-tag turn">Streamview zeigt gerade das Brett</span>}
              {fullQ.item && <span className="pm-tag item" data-testid="jc-q-item">Item: {itemName(fullQ.item)}</span>}
              {q.mods.half && <span className="pm-tag fx">Bowser: halbe Punkte</span>}
              {q.mods.cherry && <span className="pm-tag fx">Doppelkirsche: richtig doppelt</span>}
              {q.mods.star && <span className="pm-tag fx">Superstern: kein Abzug</span>}
              {q.mods.oneUp && <span className="pm-tag fx">{q.mods.oneUpSpent ? '1-UP verbraucht: zweiter Versuch' : '1-UP: erster Fehler kostet nichts'}</span>}
              {q.mods.booFrom && <span className="pm-tag fx">Boo-Hoo von {nameOf(q.mods.booFrom)}</span>}
              {q.mods.mine && <span className="pm-tag fx">Tintenmine</span>}
            </div>
            {q.lumaTip && <p className="small muted">Luma-Tipp (für alle sichtbar): {q.lumaTip}</p>}
            {!q.resolved && (!clue || answering) && (
              <div className="jc-timer" data-testid="jc-timer">
                <span className="small muted">Antwort-Timer</span>
                <div className="segmented small">
                  {TIMER_OPTIONS.map((sec) => (
                    <button key={sec} className={q.timer && !q.timer.ink && q.timer.durationMs === sec * 1000 ? 'on' : ''} onClick={() => fire({ type: 'jTimer', seconds: sec })} data-testid={`jc-timer-${sec}`}>{sec} s</button>
                  ))}
                  {q.timer && <button onClick={() => fire({ type: 'jTimer', seconds: null })} data-testid="jc-timer-off">Aus</button>}
                </div>
                {q.timer?.ink && <span className="small muted">Tintenmine: {q.timer.durationMs / 1000} s laufen</span>}
              </div>
            )}
            <p className="jc-q-text">{q.question}</p>
            {clue && fullQ.clue && (
              <div className="jc-clue" data-testid="jc-clue">
                {!q.resolved && <ClueBar clue={clue} clockOffset={clockOffset} />}
                <div className="jc-hints">
                  {clue.steps.map((_, i) => {
                    const on = clue.shown.includes(i);
                    return (
                      <button key={i} type="button" className={`jc-hint ${on ? 'is-shown' : ''}`} aria-pressed={on} disabled={q.resolved} onClick={() => fire({ type: 'jClue', action: { hint: i } })} title={on ? 'Klick: wieder verbergen' : 'Klick: allen zeigen'} data-testid={`jc-hint-${i}`}>
                        <span className="jc-hint-head">{clue.kind === 'words' ? 'Hinweis' : 'Stufe'} {i + 1} <kbd>{i + 1}</kbd></span>
                        {clue.kind === 'words' ? <b>{fullQ.clue!.words[i]}</b> : <PixelImage src={fullQ.clue!.levels[i] ?? ''} ratio={clue.ratio} />}
                        <span className="jc-hint-state">{on ? 'sichtbar' : 'anzeigen'}</span>
                      </button>
                    );
                  })}
                </div>
                {clue.kind === 'pixel' && fullQ.image && <img className="jc-clue-img" src={mediaUrl(fullQ.image)!} alt="Lösungsbild, nur für dich" />}
              </div>
            )}
            {!clue && (fullQ.image || fullQ.audio || fullQ.video) && (
              <div className="jc-q-media">
                {fullQ.image && <SmoothImg src={mediaUrl(fullQ.image)!} alt="" />}
                {(fullQ.audio || fullQ.video) && (
                  <MediaControls url={mediaUrl(fullQ.video ?? fullQ.audio)!} kind={fullQ.video ? 'video' : 'audio'} media={q.media} clockOffset={clockOffset} fire={fire} />
                )}
              </div>
            )}
            <div className="jc-solution" data-testid="jc-solution">
              <span className="jc-sol-label">Lösung {q.revealed ? '· in der Streamview sichtbar' : '· nur für dich'}</span>
              <span className="jc-sol-answer display">{fullQ.answer}</span>
              {fullQ.alt.length > 0 && <span className="jc-sol-alt">Auch richtig: {fullQ.alt.join(', ')}</span>}
              {fullQ.hint && !clue && <span className="jc-sol-extra">Hinweis für die Streamview: {fullQ.hint}</span>}
              {fullQ.explanation && <span className="jc-sol-extra">Erklärung: {fullQ.explanation}</span>}
            </div>

            <div className={`jc-turn ${answering ? 'is-on' : ''}`}>
              {q.resolved ? (
                <span className="jc-turn-text">Frage aufgelöst{j.lastJudgement?.correct ? ` · ${nameOf(j.lastJudgement.playerId)} +${j.lastJudgement.delta}` : ''}</span>
              ) : answering ? (
                <>
                  <span className="jc-turn-text" data-testid="jc-answering">
                    <b>{answering.name}</b> {j.answeringBy === 'buzzer' ? (j.steal ? `hat gebuzzert und will ${j.stealValue} Punkte klauen` : 'hat zuerst gebuzzert') : j.answeringBy === 'turn' ? 'hat das Feld gewählt und antwortet' : 'hat das Antwortrecht'}
                  </span>
                  <div className="jc-judge">
                    <button className="btn btn-success btn-lg" onClick={() => fire({ type: 'jJudge', correct: true })} data-testid="jc-correct">Richtig +{pts} <kbd>R</kbd></button>
                    <button className="btn btn-primary btn-lg" onClick={() => fire({ type: 'jJudge', correct: false })} data-testid="jc-wrong">Falsch −{wrongPts} <kbd>F</kbd></button>
                    <button className="btn btn-ghost btn-sm" onClick={() => fire({ type: 'jGrant', playerId: null })}>Antwortrecht entziehen</button>
                  </div>
                </>
              ) : (
                <>
                  <span className="jc-turn-text">
                    {clue ? clueText(clue, j.buzzer === 'open', j.lockedOut.map(nameOf)) : j.buzzer === 'open' ? (j.steal ? `Gesperrt: ${j.lockedOut.map(nameOf).join(', ')}. Buzzer ist frei. Die anderen können ${j.stealValue} Punkte klauen.` : 'Buzzer ist frei. Warte auf den ersten Buzzer …') : j.lockedOut.length ? `Gesperrt: ${j.lockedOut.map(nameOf).join(', ')}. Buzzer erneut freigeben oder Antwort aufdecken.` : 'Lies die Frage vor und gib dann den Buzzer frei.'}
                  </span>
                  {clue ? (
                    <div className="jc-clue-actions">
                      <button className={`btn btn-lg ${clue.running || (clue.done && j.buzzer === 'open') ? '' : 'btn-success'}`} onClick={() => fire(clueMain(clue, j.buzzer === 'open').cmd)} disabled={j.paused} data-testid="jc-bar">
                        {clueMain(clue, j.buzzer === 'open').label} <kbd>B</kbd>
                      </button>
                      <button className="btn btn-lg" onClick={() => fire({ type: 'jClue', action: { hint: nextHint(clue)! } })} disabled={nextHint(clue) === null} data-testid="jc-hint-next">
                        {clue.kind === 'words' ? 'Nächster Hinweis' : 'Bild schärfer'} <kbd>H</kbd>
                      </button>
                      {!clue.done && (
                        <button className="btn btn-ghost btn-sm" onClick={() => fire({ type: 'jBuzzer', open: j.buzzer !== 'open' })} disabled={j.paused} data-testid="jc-buzzer">
                          {j.buzzer === 'open' ? 'Buzzer sperren' : 'Nur Buzzer freigeben'}
                        </button>
                      )}
                    </div>
                  ) : <button className={`btn btn-lg ${j.buzzer === 'open' ? '' : 'btn-success'}`} onClick={() => fire({ type: 'jBuzzer', open: j.buzzer !== 'open' })} disabled={j.paused} data-testid="jc-buzzer">
                    {j.buzzer === 'open' ? 'Buzzer sperren' : j.lockedOut.length ? 'Buzzer wieder freigeben' : 'Buzzer freigeben'} <kbd>B</kbd>
                  </button>}
                </>
              )}
            </div>

            <div className="jc-q-actions">
              {!q.revealed && <button className="btn" onClick={() => fire({ type: 'jReveal' })} data-testid="jc-reveal">Antwort aufdecken <kbd>A</kbd></button>}
              <button className={`btn ${q.resolved ? 'btn-primary' : ''}`} onClick={() => fire({ type: 'jClose' })} data-testid="jc-close">
                {q.resolved || j.lockedOut.length || clue?.started || clue?.shown.length ? 'Zurück zum Brett' : 'Frage zurücklegen'}
              </button>
              {!q.resolved && <button className="btn btn-ghost" onClick={() => fire({ type: 'jSkip' })} data-testid="jc-skip">Überspringen</button>}
              <button className="btn btn-ghost" onClick={() => fire({ type: 'jPeek', board: !q.peek })} data-testid="jc-peek">{q.peek ? 'Frage in der Streamview zeigen' : 'Brett in der Streamview zeigen'}</button>
            </div>
          </div>
        )}

        {j.phase === 'final' && j.final && (
          <div className="panel jc-final" data-testid="jc-final">
            <div className="col-head"><h2>Endstand · {j.round > 1 ? `nach ${j.round} Boards` : j.boardTitle}</h2></div>
            <table className="host-table">
              <thead><tr><th>Platz</th><th>Name</th><th>Punkte</th></tr></thead>
              <tbody>
                {j.final.map((r) => (
                  <tr key={r.playerId} className={r.rank === 1 ? 'winner' : ''}><td>{r.rank}.</td><td>{r.name}</td><td>{r.score}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">Das Ergebnis wurde gespeichert und erscheint in der Board-Übersicht unter "Letzte Spiele". Punktkorrekturen links aktualisieren den Endstand sofort.</p>
            <div className="jc-final-actions">
              <button className="btn btn-primary" onClick={() => setConfirm('restart')} data-testid="jc-restart">Neues Spiel mit diesem Board</button>
              <button className="btn" onClick={onBoards} data-testid="jc-other-board">Anderes Board wählen</button>
              <button className="btn btn-ghost" onClick={() => { fire({ type: 'jExit' }); onExit(); }} data-testid="jc-exit-final">Jeopardy verlassen</button>
            </div>
            <NextBoard adminKey={adminKey} send={send} currentId={jh.boardId} round={j.round} planned={jh.plannedBoardId} />
            {confirm === 'restart' && confirmBox('Neues Spiel starten? Alle Punkte beginnen bei 0.', 'Ja, neu starten', () => fire({ type: 'jRestart' }), 'jc-restart-confirm')}
          </div>
        )}
      </section>

      {/* ---------- Spielsteuerung ---------- */}
      <section className="host-col host-side panel">
        <div className="col-head"><h2>Spiel</h2></div>
        <div className="side-actions">
          <button className="btn" onClick={() => fire({ type: 'jPause', paused: !j.paused })} disabled={j.phase === 'final'} data-testid="jc-pause">{j.paused ? 'Fortsetzen' : 'Pausieren'} <kbd>P</kbd></button>
          <button className="btn" onClick={() => fire({ type: 'jUndo' })} disabled={!jh.canUndo} data-testid="jc-undo">Rückgängig</button>
        </div>
        <a className="btn btn-ghost" href={streamUrl} target="_blank" rel="noopener">Streamview öffnen</a>
        {j.phase === 'board' && <NextBoard adminKey={adminKey} send={send} currentId={jh.boardId} round={j.round} highlight={allPlayed} planned={jh.plannedBoardId} />}
        <div className="col-head"><h2>Verlauf</h2></div>
        <div className="history jhistory" data-testid="jc-history">
          {[...jh.history].reverse().map((h) => (
            <div key={h.seq} className={`history-row ${h.kind === 'correct' ? 'correct' : h.kind === 'wrong' ? 'wrong' : ''}`}>
              <span className="history-icon">{h.kind === 'correct' ? '✓' : h.kind === 'wrong' ? '✕' : '·'}</span>
              <span className="history-what">{h.text}</span>
            </div>
          ))}
          {jh.history.length === 0 && <span className="muted small">Noch nichts passiert.</span>}
        </div>
        <div className="side-spacer" />
        <div className="danger-zone jdanger">
          {confirm === 'end' ? (
            confirmBox(j.phase === 'question' ? 'Spiel beenden? Die offene Frage wird geschlossen.' : 'Spiel beenden und Endstand zeigen?', 'Ja, beenden', () => fire({ type: 'jEnd' }), 'jc-end-confirm')
          ) : confirm === 'reset' ? (
            confirmBox('Alle Jeopardy-Punktestände auf 0 setzen? Du kannst das rückgängig machen.', 'Ja, zurücksetzen', () => fire({ type: 'jResetScores' }), 'jc-reset-confirm')
          ) : confirm === 'exit' ? (
            confirmBox('Jeopardy verlassen? Streamview und Spieler wechseln zurück zu Letztes Herz. Der Jeopardy-Stand geht verloren.', 'Ja, verlassen', () => { fire({ type: 'jExit' }); onExit(); }, 'jc-exit-confirm')
          ) : (
            <div className="jdanger-buttons">
              {j.phase !== 'final' && (
                <button className={`btn ${allPlayed ? 'btn-primary' : 'btn-danger'}`} onClick={() => setConfirm('end')} data-testid="jc-end">Spiel beenden</button>
              )}
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirm('reset')} data-testid="jc-reset">Punktestände zurücksetzen</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirm('exit')} data-testid="jc-exit">Jeopardy verlassen</button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/** Was der Host bei einem Countdown-Feld gerade tun kann. */
function clueText(c: JPublicClue, open: boolean, locked: string[]) {
  const out = locked.length ? `Gesperrt: ${locked.join(', ')}. ` : '';
  if (!c.started) return 'Zeig den ersten Hinweis und starte den Balken, beides wann du willst. Mit dem Balken geht der Buzzer für alle auf.';
  if (c.running) return `${out}Der Balken läuft, der Buzzer ist frei.`;
  if (c.done) return open ? `${out}Der Balken ist leer, der Buzzer ist noch frei.` : `${out}Die Zeit ist um. Deck die Antwort auf oder gib den Buzzer noch einmal frei.`;
  return `${out}Der Balken steht, der Buzzer ist ${open ? 'frei' : 'gesperrt'}.`;
}

/** Hauptknopf eines Countdown-Felds (Taste B). */
function clueMain(c: JPublicClue, open: boolean): { label: string; cmd: JeopardyCommand } {
  if (c.done) return { label: open ? 'Buzzer sperren' : `Buzzer nochmal freigeben (${c.steps[c.phase]})`, cmd: { type: 'jBuzzer', open: !open } };
  if (c.running) return { label: 'Balken pausieren', cmd: { type: 'jClue', action: 'pause' } };
  return { label: c.elapsed > 0 ? 'Balken fortsetzen' : 'Balken starten', cmd: { type: 'jClue', action: 'run' } };
}

/** Der nächste Hinweis, der noch nicht zu sehen ist; beim Pixelbild die nächstschärfere Stufe. */
function nextHint(c: JPublicClue): number | null {
  const i = c.kind === 'pixel' ? (c.shown[0] ?? -1) + 1 : c.steps.findIndex((_, k) => !c.shown.includes(k));
  return i >= 0 && i < c.steps.length ? i : null;
}

/**
 * Weiter mit einem anderen Board, z. B. Doppel-Jeopardy: Punkte bleiben, das neue Brett beginnt frisch.
 * Der Host wählt das Board und ob die Punktwerte verdoppelt werden.
 */
function NextBoard({ adminKey, send, currentId, round, highlight, planned }: { adminKey: string; send: (cmd: JeopardyCommand) => Promise<boolean>; currentId: string; round: number; highlight?: boolean; planned?: string | null }) {
  const [boards, setBoards] = useState<JBoardSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const [double, setDouble] = useState(true);
  const [ask, setAsk] = useState(false);

  useEffect(() => {
    if (!adminKey) return setError('Admin-Schlüssel fehlt. Öffne einmal die Board-Übersicht.');
    let alive = true;
    jApi
      .list(adminKey)
      .then((d) => {
        if (!alive) return;
        const ok = d.boards.filter((b) => b.complete);
        setBoards(ok);
        const plannedOk = planned && planned !== currentId && ok.some((b) => b.id === planned) ? planned : null;
        setPick((cur) => cur || plannedOk || (ok.find((b) => b.id !== currentId) ?? ok[0])?.id || '');
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [adminKey, currentId]);

  const go = async () => {
    if (await send({ type: 'jNextBoard', boardId: pick, adminKey, double })) setAsk(false);
  };

  return (
    <div className={`jnext ${highlight ? 'is-highlight' : ''}`} data-testid="jc-next">
      <div className="col-head"><h2>Nächstes Board</h2><span className="muted small">Runde {round + 1}</span></div>
      {error ? (
        <span className="small error-text">{error}</span>
      ) : !boards ? (
        <span className="muted small">Lade Boards …</span>
      ) : boards.length === 0 ? (
        <span className="muted small">Kein vollständiges Board vorhanden.</span>
      ) : (
        <>
          <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} data-testid="jc-next-board">
            {boards.map((b) => (
              <option key={b.id} value={b.id}>{b.title}{b.id === currentId ? ' (gerade gespielt)' : ''}</option>
            ))}
          </select>
          <label className="check"><input type="checkbox" checked={double} onChange={(e) => setDouble(e.target.checked)} data-testid="jc-next-double" /> Doppelte Punkte</label>
          <span className="muted small">Die Punkte aus dieser Runde bleiben stehen.</span>
          {ask ? (
            <div className="jnext-actions">
              <button className="btn btn-primary btn-sm" onClick={() => void go()} data-testid="jc-next-confirm">Ja, weiter</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setAsk(false)}>Abbrechen</button>
            </div>
          ) : (
            <button className={`btn ${highlight ? 'btn-primary' : ''}`} onClick={() => setAsk(true)} disabled={!pick} data-testid="jc-next-go">Weiter mit diesem Board</button>
          )}
        </>
      )}
    </div>
  );
}

function ScoreEdit({ score, onSet, testId }: { score: number; onSet: (v: number) => void; testId: string }) {
  const [edit, setEdit] = useState<string | null>(null);
  if (edit !== null)
    return (
      <form
        className="jscore-form"
        onSubmit={(e) => {
          e.preventDefault();
          const v = Math.round(Number(edit));
          if (Number.isFinite(v) && v !== score) onSet(v);
          setEdit(null);
        }}
      >
        <input className="input pm-points-input" autoFocus type="number" value={edit} onChange={(e) => setEdit(e.target.value)} onBlur={() => setEdit(null)} onKeyDown={(e) => e.key === 'Escape' && setEdit(null)} data-testid={`${testId}-input`} />
      </form>
    );
  return (
    <button className="pm-points jscore" onClick={() => setEdit(String(score))} title="Klicken zum Ändern" data-testid={testId}>
      {score < 0 ? `−${Math.abs(score)}` : score}
    </button>
  );
}

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/**
 * Host-Steuerung für Ton/Video (Nick 17.12.): Abspielen/Pause, von vorn, an eine Stelle springen, Lautstärke für alle.
 * Die Länge holt sich das Pult aus den Metadaten der Datei, die Stelle rechnet es aus dem Serverstand hoch.
 */
function MediaControls({ url, kind, media, clockOffset, fire }: { url: string; kind: 'audio' | 'video'; media: JMediaState; clockOffset: number; fire: (cmd: JeopardyCommand) => void }) {
  const [duration, setDuration] = useState(0);
  const [pos, setPos] = useState(() => mediaPosition(media, clockOffset));
  const [drag, setDrag] = useState<number | null>(null);
  const [vol, setVol] = useState<number | null>(null);
  useEffect(() => {
    const el = document.createElement(kind);
    el.preload = 'metadata';
    el.src = url;
    const on = () => setDuration(isFinite(el.duration) ? el.duration : 0);
    el.addEventListener('loadedmetadata', on);
    return () => {
      el.removeEventListener('loadedmetadata', on);
      el.removeAttribute('src');
      el.load();
    };
  }, [url, kind]);
  useEffect(() => {
    const tick = () => setPos(Math.min(duration || Infinity, mediaPosition(media, clockOffset)));
    tick();
    if (!media.playing) return;
    const t = window.setInterval(tick, 250);
    return () => clearInterval(t);
  }, [media, clockOffset, duration]);
  const ended = duration > 0 && pos >= duration - 0.05;
  const shown = drag ?? pos;
  const volume = vol ?? Math.round(media.volume * 100);
  return (
    <div className="jc-media-ctrl" data-testid="jc-media">
      <div className="jc-media-row">
        <button className="btn btn-sm" onClick={() => fire({ type: 'jMedia', action: media.playing && !ended ? 'pause' : ended ? 'restart' : 'play' })} data-testid="jc-media-toggle">
          {media.playing && !ended ? 'Pause' : ended ? 'Nochmal' : media.seq === 0 ? 'Abspielen' : 'Weiter'}
        </button>
        <button className="btn btn-sm btn-ghost" onClick={() => fire({ type: 'jMedia', action: 'restart' })} data-testid="jc-media-restart">Von vorn</button>
        <span className="jc-media-time small" data-testid="jc-media-time">{fmtTime(shown)} / {duration ? fmtTime(duration) : '–:––'}</span>
      </div>
      <input
        type="range"
        className="jc-media-seek"
        min={0}
        max={duration || 1}
        step={0.1}
        value={Math.min(shown, duration || 1)}
        disabled={!duration}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={() => {
          if (drag !== null) fire({ type: 'jMedia', action: { seek: drag } });
          setDrag(null);
        }}
        onKeyUp={() => {
          if (drag !== null) fire({ type: 'jMedia', action: { seek: drag } });
          setDrag(null);
        }}
        aria-label="Stelle im Video"
        data-testid="jc-media-seek"
      />
      <label className="jc-media-vol small">
        <span>Lautstärke für alle</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={volume}
          onChange={(e) => setVol(Number(e.target.value))}
          onPointerUp={() => {
            if (vol !== null) fire({ type: 'jMedia', action: { volume: vol / 100 } });
            setVol(null);
          }}
          onKeyUp={() => {
            if (vol !== null) fire({ type: 'jMedia', action: { volume: vol / 100 } });
            setVol(null);
          }}
          data-testid="jc-media-volume"
        />
        <span>{volume} %</span>
      </label>
      <span className="muted small">{kind === 'video' ? 'Video' : 'Ton'} für alle {media.playing && !ended ? 'läuft' : 'gestoppt'}. Die Lautstärke gilt zusätzlich zum Regler jedes Zuschauers.</span>
    </div>
  );
}
