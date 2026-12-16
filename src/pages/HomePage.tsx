import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { api } from '../lib/connection';
import { storage } from '../lib/storage';
import type { CreateSessionResponse } from '../../shared/types';

type Mode = 'herz' | 'jeopardy';
const MODE_KEY = 'lh:homeMode';

const MODES: Record<Mode, { label: string; tagline: string; host: string }> = {
  herz: {
    label: 'Letztes Herz',
    tagline: 'Die Quizshow für Nintendo-Fans. Ihr nennt reihum Begriffe aus einer Kategorie. Wer am Ende noch Herzen hat, gewinnt.',
    host: 'Du bekommst ein privates Host-Panel, einen Einladungslink für deine Spieler und eine Streamview für OBS oder Discord.',
  },
  jeopardy: {
    label: 'Jeopardy',
    tagline: 'Du baust eigene Boards mit Kategorien und Punktwerten. Wer zuerst buzzert, darf antworten. Richtig gibt Punkte, falsch kostet sie.',
    host: 'Du bekommst das Jeopardy-Pult mit deinen Boards, einen Einladungslink für deine Spieler und eine Streamview für OBS oder Discord.',
  },
};

function readMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === 'jeopardy' ? 'jeopardy' : 'herz';
  } catch {
    return 'herz';
  }
}

export function HomePage() {
  const nav = useNavigate();
  const [mode, setModeState] = useState<Mode>(readMode);
  const setMode = (m: Mode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* privater Modus */
    }
  };
  const info = MODES[mode];
  const [hostName, setHostName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<CreateSessionResponse>('/api/sessions', { method: 'POST', body: JSON.stringify({ hostName: hostName.trim() || 'Host', mode }) });
      storage.setHost(res.code, { hostToken: res.hostToken, streamKey: res.streamKey });
      nav(mode === 'jeopardy' ? `/host/${res.code}/jeopardy` : `/host/${res.code}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase().replace(/.*\/JOIN\//, '');
    if (code) nav(`/join/${code}`);
  };

  return (
    <div className="home">
      <header className="home-header">
        <div className="home-brand">
          <Logo size="lg" />
          {mode === 'jeopardy' && <span className="home-mode-mark display">Jeopardy</span>}
        </div>
        <p className="home-tagline">{info.tagline}</p>
        <div className="home-modes" role="radiogroup" aria-label="Spielmodus">
          {(Object.keys(MODES) as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={`home-mode ${mode === m ? 'on' : ''}`}
              onClick={() => setMode(m)}
              data-testid={`home-mode-${m}`}
            >
              {MODES[m].label}
            </button>
          ))}
        </div>
      </header>

      <div className="home-grid">
        <section className="panel home-card">
          <h2>Show hosten</h2>
          <p className="muted">{info.host}</p>
          <label className="field">
            <span>Dein Name in der Show</span>
            <input className="input" value={hostName} maxLength={20} placeholder="zum Beispiel Nick" onChange={(e) => setHostName(e.target.value)} data-testid="host-name" />
          </label>
          <button className="btn btn-primary btn-lg" onClick={create} disabled={busy} data-testid="create-session">
            {busy ? 'Wird erstellt …' : mode === 'jeopardy' ? 'Neue Jeopardy-Show erstellen' : 'Neue Show erstellen'}
          </button>
          {error && <p className="error-text">{error}</p>}
        </section>

        <section className="panel home-card">
          <h2>Mitspielen</h2>
          <p className="muted">Du hast einen Link bekommen? Dann öffne ihn. Du kannst den Code oder Link auch hier einfügen.</p>
          <form onSubmit={join} className="join-inline">
            <input className="input" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="Code, zum Beispiel 7KQ2M9XA" />
            <button className="btn" type="submit">Beitreten</button>
          </form>
          <p className="muted small">Ihr sprecht im Discord-Call. Die Seite überträgt nur Kamerabilder, keinen Ton.</p>
        </section>

      </div>
    </div>
  );
}
