import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { api } from '../lib/connection';
import { storage } from '../lib/storage';
import type { CategorySummary, CreateSessionResponse } from '../../shared/types';

export function HomePage() {
  const nav = useNavigate();
  const [hostName, setHostName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [cats, setCats] = useState<CategorySummary[]>([]);
  useEffect(() => {
    api<CategorySummary[]>('/api/categories').then(setCats).catch(() => {});
  }, []);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<CreateSessionResponse>('/api/sessions', { method: 'POST', body: JSON.stringify({ hostName: hostName.trim() || 'Host' }) });
      storage.setHost(res.code, { hostToken: res.hostToken, streamKey: res.streamKey });
      nav(`/host/${res.code}`);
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
        <Logo size="lg" />
        <p className="home-tagline">Die Quizshow für Nintendo-Fans. Reihum Begriffe nennen, Herzen verteidigen, als Letzte:r übrig bleiben.</p>
      </header>

      <div className="home-grid">
        <section className="panel home-card">
          <h2>Show hosten</h2>
          <p className="muted">Du bekommst ein privates Steuerpult, einen Einladungslink für deine Mitspieler und eine Streamview für OBS oder Discord.</p>
          <label className="field">
            <span>Dein Name in der Show</span>
            <input className="input" value={hostName} maxLength={20} placeholder="z. B. Nick" onChange={(e) => setHostName(e.target.value)} data-testid="host-name" />
          </label>
          <button className="btn btn-primary btn-lg" onClick={create} disabled={busy} data-testid="create-session">
            {busy ? 'Wird erstellt …' : 'Neue Show erstellen'}
          </button>
          {error && <p className="error-text">{error}</p>}
        </section>

        <section className="panel home-card">
          <h2>Mitspielen</h2>
          <p className="muted">Du hast einen Link bekommen? Öffne ihn einfach. Alternativ hier den Code oder Link einfügen.</p>
          <form onSubmit={join} className="join-inline">
            <input className="input" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="Code, z. B. 7KQ2M9XA" />
            <button className="btn" type="submit">Beitreten</button>
          </form>
        </section>

        <section className="home-cats">
          <h3>Vorbereitete Kategorien</h3>
          <ul>
            {cats.map((c) => (
              <li key={c.id}>
                <span>{c.title}</span>
                <span className="muted">{c.count} Felder</span>
              </li>
            ))}
          </ul>
          <p className="muted small">Gesprochen wird im Discord-Call. Die Seite überträgt nur Kamerabilder, keinen Ton.</p>
        </section>
      </div>
    </div>
  );
}
