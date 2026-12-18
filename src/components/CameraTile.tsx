import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Heart } from './Heart';
import { Video } from './Video';

interface Props {
  name: string;
  stream: MediaStream | null;
  showVideo: boolean;
  mirrored?: boolean;
  hearts?: number;
  maxHearts?: number;
  points?: number;
  showPoints?: boolean;
  active?: boolean;
  eliminated?: boolean;
  connected?: boolean;
  ready?: boolean;
  showReady?: boolean;
  /** Änderungszähler für die Fehler-Animation. */
  wrongSeq?: number | null;
  correctSeq?: number | null;
  width: number;
  isHost?: boolean;
  /** Spielerfarbe für Rahmen und Namensschild. */
  color?: string;
  /** Textfarbe auf der Spielerfarbe. */
  ink?: string;
  /** Große Spotlight-Darstellung. */
  big?: boolean;
  /** Diese Person ist gerade im Spotlight (Markierung in der Kamerareihe). */
  spotlit?: boolean;
  testId?: string;
  /** Beschriftung des Markers bei active (Standard "Am Zug"). */
  activeLabel?: string;
  /** Kleines Schild oben links (z. B. "Gesperrt" bei Jeopardy), nur wenn nicht active. */
  badge?: string;
  /** Akzent des Schilds. */
  badgeTone?: 'muted' | 'gold';
  /** Inhalt oben rechts im Kamerabild (z. B. Itemslot bei Jeopardy). */
  corner?: ReactNode;
  /** Zusätzliche CSS-Klassen (z. B. Blitz, Auswahlmodus). */
  extraClass?: string;
  onClick?: () => void;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/** Merkt sich die letzte Herzänderung, um verlorene/gewonnene Herzen zu animieren. */
function useHeartDelta(hearts: number) {
  const prev = useRef(hearts);
  const [delta, setDelta] = useState<{ index: number; kind: 'lost' | 'gained'; key: number } | null>(null);
  useEffect(() => {
    if (hearts < prev.current) setDelta({ index: hearts, kind: 'lost', key: Date.now() });
    else if (hearts > prev.current) setDelta({ index: hearts - 1, kind: 'gained', key: Date.now() });
    prev.current = hearts;
  }, [hearts]);
  return delta;
}

/** Rahmenstärke der Karte (muss zu .cam-tile in stage.css passen). */
const CARD_BORDER = 3;
const CARD_BORDER_BIG = 5;

export function CameraTile(p: Props) {
  const videoH = Math.round(p.width * 0.75) - (p.big ? CARD_BORDER_BIG : CARD_BORDER);
  const hearts = p.hearts ?? 0;
  const heartSize = p.big ? Math.round(Math.min(56, p.width / 14)) : Math.max(20, Math.min(34, Math.round(p.width / 8.5)));
  const cls = ['cam-tile', p.big && 'is-big', p.spotlit && 'is-spotlit', p.active && 'is-active', p.eliminated && 'is-eliminated', p.connected === false && 'is-offline', p.isHost && 'is-host', p.extraClass]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={cls} onClick={p.onClick} style={{ width: p.width, ['--pc' as string]: p.color ?? '#34507f', ['--pc-ink' as string]: p.ink ?? '#fff' }} data-testid={p.testId ?? (p.isHost ? 'cam-host' : `cam-${p.name}`)}>
      <div className="cam-frame" style={{ height: videoH }}>
        {p.showVideo && p.stream ? (
          <Video stream={p.stream} mirrored={p.mirrored} />
        ) : (
          <div className="cam-placeholder" aria-label="Keine Kamera">
            <span className="cam-initials display">{initials(p.name)}</span>
          </div>
        )}
        {p.wrongSeq != null && <div key={`w${p.wrongSeq}`} className="cam-flash wrong" />}
        {p.correctSeq != null && <div key={`c${p.correctSeq}`} className="cam-flash correct" />}
        {p.active && (
          <div className="turn-badge" title={p.activeLabel ?? 'Am Zug'}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z" fill="#2a1d00" />
            </svg>
            <span>{p.activeLabel ?? 'Am Zug'}</span>
          </div>
        )}
        {p.badge && !p.active && <div className={`ready-badge cam-badge tone-${p.badgeTone ?? 'muted'}`}>{p.badge}</div>}
        {p.showReady && !p.active && (
          <div className={`ready-badge ${p.ready ? 'on' : ''}`}>{p.ready ? 'Bereit' : 'Nicht bereit'}</div>
        )}
        {p.maxHearts !== undefined && <HeartsBadge hearts={hearts} max={p.maxHearts} size={heartSize} />}
        {p.corner && <div className="cam-corner">{p.corner}</div>}
        {p.eliminated && <div className="eliminated-label display">Ausgeschieden</div>}
        {p.connected === false && <div className="offline-label">Verbindung getrennt</div>}
      </div>
      <div className="cam-name">
        <span className="cam-name-text">{p.name}</span>
        {p.isHost && <span className="cam-role">Host</span>}
        {!p.isHost && p.showPoints && p.points !== undefined && (
          <span className="cam-score" aria-label={`${p.points} Punkte`}>
            <span className="cam-points">{p.points < 0 ? `−${Math.abs(p.points)}` : p.points}</span>
            <span className="cam-points-unit">P</span>
          </span>
        )}
      </div>
    </div>
  );
}

/** Herzen-Anzeige mit Verlust/Gewinn-Animation (Kamera oder gemeinsame Team-Herzen). */
export function HeartsBadge({ hearts, max, size, className }: { hearts: number; max: number; size: number; className?: string }) {
  const delta = useHeartDelta(hearts);
  const total = Math.max(max, hearts);
  return (
    <div className={`cam-hearts ${className ?? ''}`} aria-label={`${hearts} Herzen`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i + (delta && delta.index === i ? `-${delta.key}` : '')} className={`heart-slot ${delta && delta.index === i ? `heart-${delta.kind}` : ''}`}>
          <Heart filled={i < hearts} size={size} />
        </span>
      ))}
    </div>
  );
}
