import { useState, type ReactNode } from 'react';

/** Fragt einmal nach dem Admin-Schlüssel (derselbe wie für /admin) und merkt ihn sich in diesem Browser. */
export function KeyGate({ adminKey, onKey, error, children }: { adminKey: string; onKey: (k: string) => void; error: string | null; children: ReactNode }) {
  const [input, setInput] = useState('');
  if (adminKey && !error) return <>{children}</>;
  return (
    <div className="panel jkey" data-testid="jeopardy-keygate">
      <h2>Jeopardy freischalten</h2>
      <p className="muted">
        Boards enthalten alle Fragen und Lösungen. Deshalb schützt dein Admin-Schlüssel den Editor und die Board-Verwaltung.
        Es ist derselbe Schlüssel wie für die Admin-Seite, also die Umgebungsvariable <code>ADMIN_KEY</code>. Er bleibt nur in diesem Browser gespeichert.
      </p>
      <form
        className="jkey-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) onKey(input.trim());
        }}
      >
        <input className="input" type="password" autoComplete="current-password" placeholder="Admin-Schlüssel" value={input} onChange={(e) => setInput(e.target.value)} data-testid="jeopardy-key" />
        <button className="btn btn-primary" type="submit" data-testid="jeopardy-key-submit">Freischalten</button>
      </form>
      {error && <p className="error-text" data-testid="jeopardy-key-error">{error}</p>}
    </div>
  );
}
