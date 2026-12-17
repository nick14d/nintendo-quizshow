import { useEffect, type CSSProperties } from 'react';
import { RADIO_TRACKS, next, prev, startRadio, stopRadio, toggleRadio, useRadio } from '../lib/radio';

/** Nintendo-Radio im V-Menü (Teilnehmer und Host): drehende Platte, Titel, Zurück / Pause / Weiter. */
export function Radio() {
  const r = useRadio();
  const t = RADIO_TRACKS[r.index];

  useEffect(() => {
    startRadio();
    return () => stopRadio();
  }, []);

  return (
    <div className={`radio ${r.playing ? 'is-playing' : ''}`} data-testid="radio">
      <div className="radio-disc" aria-hidden="true">
        <span className="radio-disc-label" style={{ ['--disc' as string]: t.color } as CSSProperties} />
      </div>
      <div className="radio-info">
        <span className="radio-eyebrow">Nintendo Radio{r.waiting && !r.playing ? ' · klick irgendwo zum Starten' : ''}</span>
        <span className="radio-title display" key={t.file} data-testid="radio-title">{t.title}</span>
        <span className="radio-game">{t.game}</span>
      </div>
      <div className="radio-ctl">
        <button type="button" className="btn btn-icon radio-btn" onClick={prev} aria-label="Zurück oder von vorn" title="Von vorn (zweimal: vorheriger Song)" data-testid="radio-prev">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9.5 12z" fill="currentColor" /></svg>
        </button>
        <button type="button" className="btn btn-icon radio-btn radio-play" onClick={toggleRadio} aria-label={r.playing ? 'Pause' : 'Abspielen'} title={r.playing ? 'Pause' : 'Abspielen'} data-testid="radio-toggle">
          {r.playing ? (
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
          )}
        </button>
        <button type="button" className="btn btn-icon radio-btn" onClick={next} aria-label="Nächster Song" title="Nächster Song" data-testid="radio-next">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l10.5-7z" fill="currentColor" /></svg>
        </button>
      </div>
    </div>
  );
}
