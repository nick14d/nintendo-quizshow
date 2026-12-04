import { Link } from 'react-router-dom';
import { Logo } from '../components/Logo';

export function NotFoundPage({ title = 'Seite nicht gefunden', text = 'Diese Adresse gibt es nicht.' }: { title?: string; text?: string }) {
  return (
    <div className="page page-narrow">
      <Logo size="sm" />
      <div className="panel notice">
        <h1>{title}</h1>
        <p className="muted">{text}</p>
        <Link className="btn" to="/">Zur Startseite</Link>
      </div>
    </div>
  );
}
