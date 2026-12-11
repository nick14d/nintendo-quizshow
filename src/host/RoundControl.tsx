import { useEffect, useMemo, useRef, useState } from 'react';
import type { HostCommand, HostField, HostState } from '../../shared/types';
import { searchFields } from './normalize';
import { useCountdownRemaining } from '../components/useCountdown';

interface Props {
  hs: HostState;
  send: (cmd: HostCommand) => Promise<boolean>;
  clockOffset: number;
}

const OVER_TEXT: Record<NonNullable<HostState['publicState']['round']>['over'] & string, string> = {
  allEliminated: 'Runde vorbei: Niemand hat mehr Herzen.',
  oneLeft: 'Runde vorbei: Nur noch eine Person hat Herzen.',
  allUsed: 'Runde vorbei: Alle Felder sind genannt.',
  host: 'Runde vorbei.',
};

const COUNTDOWN_PRESETS = [5, 10, 15, 20, 30];

/** Herzstück des Host-Panels: Antworten werten, Countdown, Felder. */
export function RoundControl({ hs, send, clockOffset }: Props) {
  const st = hs.publicState;
  const round = st.round!;
  const fields = hs.roundFields ?? [];
  const turn = st.players.find((p) => p.id === round.turnPlayerId);
  const [query, setQuery] = useState('');
  const [dupe, setDupe] = useState<HostField | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const nameOf = (id?: string) => st.players.find((p) => p.id === id)?.name ?? '—';
  const matches = useMemo(() => searchFields(fields, query), [fields, query]);
  const filtered = query ? matches : fields;
  const cd = round.countdown;
  const remaining = useCountdownRemaining(cd, clockOffset);

  useEffect(() => setDupe(null), [round.turnPlayerId, round.gameIndex]);

  const over = round.over;

  const confirm = async (f: HostField) => {
    if (over) {
      if (!f.usedBy && !f.revealed) void send({ type: 'revealField', fieldId: f.id });
      return;
    }
    if (f.usedBy) {
      setDupe(f);
      return;
    }
    if (await send({ type: 'markCorrect', fieldId: f.id })) {
      setQuery('');
      setDupe(null);
      searchRef.current?.focus();
    }
  };

  const wrong = async (note?: string) => {
    if (await send({ type: 'markWrong', note })) {
      setQuery('');
      setDupe(null);
    }
  };

  const countdownToggle = () => send({ type: cd.status === 'running' ? 'countdownStop' : 'countdownStart' });

  // Tastenkürzel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        void send({ type: 'undo' });
        return;
      }
      if (typing) return;
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void wrong();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        void send({ type: 'skipTurn' });
      } else if (e.key === ' ') {
        e.preventDefault();
        void countdownToggle();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        void send({ type: 'countdownReset' });
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        void send({ type: 'pause', paused: !st.paused });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const unused = matches.filter((f) => !f.usedBy);
      if (matches.length && matches[0].usedBy && query) setDupe(matches[0]);
      else if (unused.length >= 1 && (unused.length === 1 || matches[0] === unused[0])) void confirm(unused[0]);
    } else if (e.key === 'Escape') {
      setQuery('');
      (e.target as HTMLInputElement).blur();
    }
  };

  return (
    <div className="rc" data-testid="round-control">
      {over && (
        <div className="rc-over" data-testid="round-over">
          <div className="rc-over-text">
            <b>{OVER_TEXT[over]}</b>
            <span className="small">Das Brett bleibt im Stream stehen. Klick Felder an, um sie aufzudecken, und zeig das Ergebnis, wenn du so weit bist.</span>
          </div>
          <div className="rc-over-actions">
            <button className="btn" onClick={() => void send({ type: 'undo' })} disabled={!hs.canUndo}>Rückgängig</button>
            <button className="btn" onClick={() => void send({ type: 'revealAll' })} disabled={fields.every((f) => f.usedBy || f.revealed)} data-testid="reveal-all">Alle aufdecken</button>
            <button className="btn btn-primary btn-lg" onClick={() => void send({ type: 'endRound' })} data-testid="show-result">Ergebnis zeigen</button>
          </div>
        </div>
      )}
      {!over && round.speed && !round.speedStarted && (
        <div className="rc-speed-wait" data-testid="speed-wait">
          <div className="rc-over-text">
            <b>Speedrunde wartet auf dich</b>
            <span className="small">Erklär kurz die Kategorie. Die 10 Sekunden pro Zug laufen erst, wenn du startest.</span>
          </div>
          <button className="btn btn-primary btn-lg" onClick={() => void send({ type: 'startSpeed' })} disabled={st.paused} data-testid="start-speed">
            Speedrunde starten <kbd>Leertaste</kbd>
          </button>
        </div>
      )}
      {!over && (<>
      <div className="rc-turn">
        <div className="rc-turn-info">
          <span className="rc-turn-label">{st.paused ? 'Pausiert' : 'Am Zug'}</span>
          <span className="rc-turn-name display" data-testid="host-turn-name">{turn?.name ?? 'Niemand'}</span>
        </div>
        <div className="rc-turn-actions">
          <button className="btn btn-danger btn-lg rc-wrong" onClick={() => void wrong()} disabled={!turn || st.paused} data-testid="mark-wrong">
            Falsch −1 Herz <kbd>F</kbd>
          </button>
          <button className="btn btn-lg" onClick={() => void send({ type: 'skipTurn' })} disabled={!turn || st.paused} data-testid="skip-turn">
            Überspringen <kbd>S</kbd>
          </button>
          <button className="btn btn-lg" onClick={() => void send({ type: 'undo' })} disabled={!hs.canUndo} data-testid="undo">
            Rückgängig <kbd>Strg+Z</kbd>
          </button>
        </div>
      </div>

      <div className={`rc-countdown status-${cd.status}`} data-testid="host-countdown">
        <div className="rc-cd-display">
          <span className="rc-cd-secs display">{cd.status === 'expired' ? 'Zeit!' : Math.ceil(remaining / 1000)}</span>
          <span className="muted small">{{ idle: 'bereit', running: 'läuft', paused: 'angehalten', expired: 'abgelaufen' }[cd.status]}</span>
        </div>
        <button className={`btn ${cd.status === 'running' ? '' : 'btn-primary'}`} onClick={() => void countdownToggle()} disabled={st.paused} data-testid="countdown-toggle">
          {cd.status === 'running' ? 'Stopp' : cd.status === 'paused' ? 'Weiter' : 'Countdown starten'} <kbd>Leertaste</kbd>
        </button>
        <button className="btn" onClick={() => void send({ type: 'countdownReset' })} data-testid="countdown-reset">Zurücksetzen <kbd>R</kbd></button>
        <div className="segmented small">
          {COUNTDOWN_PRESETS.map((n) => (
            <button key={n} className={hs.settings.countdownSeconds === n ? 'on' : ''} onClick={() => void send({ type: 'updateSettings', settings: { countdownSeconds: n } })}>{n}s</button>
          ))}
        </div>
        {cd.status === 'expired' && (
          <button className="btn btn-danger" onClick={() => void wrong('Zeit abgelaufen')} data-testid="timeout-wrong">Als falsch werten</button>
        )}
      </div>
      </>)}

      {dupe && (
        <div className="rc-dupe" data-testid="dupe-bar">
          <span>"{dupe.name}" wurde schon von <b>{nameOf(dupe.usedBy)}</b> genannt.</span>
          <button className="btn btn-danger btn-sm" onClick={() => void wrong(`Doppelt: ${dupe.name}`)} data-testid="dupe-wrong">Als falsch werten</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setDupe(null)}>Ignorieren</button>
        </div>
      )}

      <div className="rc-search">
        <input
          ref={searchRef}
          className="input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onSearchKey}
          placeholder="Antwort tippen. Enter wertet sie als richtig, die Taste / springt hierher."
          data-testid="answer-search"
          autoComplete="off"
        />
        <span className="muted small rc-count">{round.usedCount} / {fields.length} genannt</span>
      </div>

      <div className="rc-fields" data-testid="host-fields">
        {filtered.map((f) => (
          <button
            key={f.id}
            className={`rc-field ${f.usedBy || f.revealed ? 'used' : ''} ${f.revealed ? 'missed' : ''} ${over && !f.usedBy && !f.revealed ? 'revealable' : ''}`}
            onClick={() => void confirm(f)}
            disabled={(st.paused && !f.usedBy) || (!!over && (!!f.usedBy || !!f.revealed))}
            data-field={f.id}
            title={[f.name, ...(f.alt ?? [])].join(' · ')}
          >
            <span className="rc-field-name">{f.name}</span>
            {f.alt && <span className="rc-field-alt">{f.alt[0]}</span>}
            {f.usedBy && <span className="rc-field-by">✓ {nameOf(f.usedBy)}</span>}
            {f.revealed && <span className="rc-field-by">aufgedeckt</span>}
          </button>
        ))}
        {query && filtered.length === 0 && (
          <div className="rc-nomatch">
            <span>Kein Treffer für "{query}".</span>
            <button className="btn btn-danger btn-sm" onClick={() => void wrong(query)}>"{query}" als falsch werten</button>
          </div>
        )}
      </div>
    </div>
  );
}
