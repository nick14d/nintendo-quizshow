import { useRef } from 'react';
import type { HostCommand, HostState, Settings } from '../../shared/types';
import { Heart } from '../components/Heart';

interface Props {
  hs: HostState;
  send: (cmd: HostCommand) => void;
}

const COUNTDOWN_PRESETS = [5, 10, 15, 20, 30];

/** Einstellungen vor Spielbeginn bzw. zwischen den Spielen. Kritisches ist während einer Runde gesperrt. */
export function SettingsPanel({ hs, send }: Props) {
  // Schnelle Änderungen nacheinander (z. B. zwei Kategorien) bauen auf dem eigenen letzten Stand auf,
  // nicht auf dem noch nicht bestätigten Serverstand – sonst überschreibt die zweite Änderung die erste.
  const latest = useRef<{ server: Settings; local: Settings }>({ server: hs.settings, local: hs.settings });
  if (latest.current.server !== hs.settings) latest.current = { server: hs.settings, local: hs.settings };
  const s = hs.settings;
  const l = () => latest.current.local;
  const phase = hs.publicState.phase;
  const lobby = phase === 'lobby';
  const update = (patch: Partial<Settings>) => {
    latest.current.local = { ...latest.current.local, ...patch };
    send({ type: 'updateSettings', settings: patch });
  };
  const lockedGames = lobby ? 0 : hs.publicState.gamesPlayed;

  return (
    <div className="settings" data-testid="settings">
      <div className="settings-row">
        <label className="field">
          <span>Herzen pro Spieler</span>
          <div className="segmented">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} className={s.heartsPerPlayer === n ? 'on' : ''} disabled={!lobby} onClick={() => update({ heartsPerPlayer: n })} data-testid={`hearts-${n}`}>{n}</button>
            ))}
          </div>
        </label>
        <label className="field">
          <span>Anzahl Spiele</span>
          <div className="segmented">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <button key={n} className={s.totalGames === n ? 'on' : ''} disabled={phase === 'round' || phase === 'final' || (!lobby && n < hs.publicState.gamesPlayed)} onClick={() => update({ totalGames: n })} data-testid={`games-${n}`}>{n}</button>
            ))}
          </div>
        </label>
      </div>

      <div className="field">
        <span>Kategorie pro Spiel</span>
        <div className="plan">
          {s.categoryPlan.map((catId, i) => (
            <div key={i} className={`plan-row ${i < lockedGames ? 'done' : ''}`}>
              <span className="plan-no">Spiel {i + 1}</span>
              <select
                className="input"
                value={catId}
                disabled={i < lockedGames}
                onChange={(e) => {
                  const next = [...l().categoryPlan];
                  next[i] = e.target.value;
                  update({ categoryPlan: next });
                }}
                data-testid={`plan-${i}`}
              >
                {hs.categories.filter((c) => !c.custom).map((c) => (
                  <option key={c.id} value={c.id}>{c.title} ({c.count})</option>
                ))}
                {hs.categories.some((c) => c.custom) && (
                  <optgroup label="Eigene Kategorien">
                    {hs.categories.filter((c) => c.custom).map((c) => (
                      <option key={c.id} value={c.id}>{c.title} ({c.count})</option>
                    ))}
                  </optgroup>
                )}
                {!hs.categories.some((c) => c.id === s.categoryPlan[i]) && <option value={s.categoryPlan[i]}>(gelöschte Kategorie)</option>}
              </select>
              <label className="plan-hearts" title="Herzen in diesem Spiel (Standard = Herzen pro Spieler oben)">
                <span aria-hidden>♥</span>
                <select
                  className="input"
                  value={s.heartsPlan?.[i] ?? ''}
                  disabled={i < lockedGames}
                  onChange={(e) => {
                    const next = l().categoryPlan.map((_, j) => l().heartsPlan?.[j] ?? null);
                    next[i] = e.target.value === '' ? null : Number(e.target.value);
                    update({ heartsPlan: next });
                  }}
                  data-testid={`plan-hearts-${i}`}
                >
                  <option value="">{s.heartsPerPlayer} (Std.)</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label className="plan-speed" title="Speedrunde: bei jedem Zug läuft ein 10-Sekunden-Countdown, sobald du die Speedrunde startest">
                <input
                  type="checkbox"
                  checked={!!s.speedPlan?.[i]}
                  disabled={i < lockedGames}
                  onChange={(e) => {
                    const next = l().categoryPlan.map((_, j) => !!l().speedPlan?.[j]);
                    next[i] = e.target.checked;
                    update({ speedPlan: next });
                  }}
                  data-testid={`speed-${i}`}
                />
                <span>Speed</span>
              </label>
              <label className="plan-speed" title="Doppelte Punkte: Punkte, Rundensieg und Herzen zählen in diesem Spiel doppelt">
                <input
                  type="checkbox"
                  checked={!!s.doublePlan?.[i]}
                  disabled={i < lockedGames}
                  onChange={(e) => {
                    const next = l().categoryPlan.map((_, j) => !!l().doublePlan?.[j]);
                    next[i] = e.target.checked;
                    update({ doublePlan: next });
                  }}
                  data-testid={`double-${i}`}
                />
                <span>2× Punkte</span>
              </label>
            </div>
          ))}
        </div>
      </div>

      <div className="settings-row">
        <label className="field">
          <span>Countdown-Dauer</span>
          <div className="segmented">
            {COUNTDOWN_PRESETS.map((n) => (
              <button key={n} className={s.countdownSeconds === n ? 'on' : ''} onClick={() => update({ countdownSeconds: n })}>{n}s</button>
            ))}
          </div>
        </label>
        <label className="field">
          <span>Wer beginnt ein Spiel?</span>
          <div className="segmented">
            <button className={s.startOrder !== 'lowest' ? 'on' : ''} onClick={() => update({ startOrder: 'rotate' })} data-testid="start-rotate">Reihum</button>
            <button className={s.startOrder === 'lowest' ? 'on' : ''} onClick={() => update({ startOrder: 'lowest' })} data-testid="start-lowest">Wenigste Punkte</button>
          </div>
        </label>
      </div>

      <div className="settings-checks">
        <label className="check"><input type="checkbox" checked={s.showPoints} onChange={(e) => update({ showPoints: e.target.checked })} /> Punkte in der Streamview anzeigen</label>
        <label className="check"><input type="checkbox" checked={s.endWhenOneLeft} onChange={(e) => update({ endWhenOneLeft: e.target.checked })} /> Spiel endet, sobald nur noch ein Spieler Herzen hat</label>
        <label className="check"><input type="checkbox" checked={s.joinOpen} onChange={(e) => update({ joinOpen: e.target.checked })} /> Neue Spieler dürfen beitreten</label>
      </div>

      <div className="settings-row">
        <NumberField label="Punkte pro richtiger Antwort" value={s.pointsPerCorrect} onChange={(v) => update({ pointsPerCorrect: v })} />
        <NumberField label="Punkte für Spielsieg" value={s.pointsForRoundWin} onChange={(v) => update({ pointsForRoundWin: v })} />
      </div>

      <div className="field">
        <span>Gesamtwertung am Ende der Show {lobby || phase === 'roundResult' ? '' : '(während der Runde gesperrt)'}</span>
        <div className="score-weights" data-testid="score-weights">
          <p className="score-weights-intro">So viele Wertungspunkte gibt es für …</p>
          <WeightRow icon={<span className="sw-icon sw-win">★</span>} text="jedes gewonnene Spiel" value={s.scoring.roundWin} disabled={phase === 'round'} onChange={(v) => update({ scoring: { ...s.scoring, roundWin: v } })} />
          <WeightRow icon={<span className="sw-icon"><Heart filled size={22} /></span>} text="jedes Herz, das am Ende eines Spiels noch übrig ist" value={s.scoring.heart} disabled={phase === 'round'} onChange={(v) => update({ scoring: { ...s.scoring, heart: v } })} />
          <WeightRow icon={<span className="sw-icon sw-pts">P</span>} text="jeden Extra-Punkt (die du per +/− vergibst oder pro richtiger Antwort)" value={s.scoring.point} disabled={phase === 'round'} onChange={(v) => update({ scoring: { ...s.scoring, point: v } })} />
          <p className="score-weights-example">
            Beispiel: 2 Siege, 4 übrige Herzen und 5 Extra-Punkte ergeben{' '}
            <b>2 × {s.scoring.roundWin} + 4 × {s.scoring.heart} + 5 × {s.scoring.point} = {2 * s.scoring.roundWin + 4 * s.scoring.heart + 5 * s.scoring.point}</b>. Wer am meisten hat, gewinnt die Show.
          </p>
        </div>
      </div>
    </div>
  );
}

function NumberField({ label, value, onChange, disabled }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <label className="field number-field">
      <span>{label}</span>
      <div className="stepper">
        <button className="btn btn-sm btn-icon" disabled={disabled || value <= 0} onClick={() => onChange(value - 1)}>−</button>
        <span className="stepper-value">{value}</span>
        <button className="btn btn-sm btn-icon" disabled={disabled} onClick={() => onChange(value + 1)}>+</button>
      </div>
    </label>
  );
}

function WeightRow({ icon, text, value, onChange, disabled }: { icon: JSX.Element; text: string; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <div className={`sw-row ${value === 0 ? 'is-off' : ''}`}>
      {icon}
      <span className="sw-text">{text}</span>
      <div className="stepper">
        <button className="btn btn-sm btn-icon" disabled={disabled || value <= 0} onClick={() => onChange(value - 1)} aria-label={`${text}: weniger`}>−</button>
        <span className="stepper-value">{value}</span>
        <button className="btn btn-sm btn-icon" disabled={disabled} onClick={() => onChange(value + 1)} aria-label={`${text}: mehr`}>+</button>
      </div>
      <span className="sw-unit">{value === 0 ? 'zählt nicht' : value === 1 ? 'Punkt' : 'Punkte'}</span>
    </div>
  );
}
