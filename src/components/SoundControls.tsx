import { sfx, useSoundEnabled, useSoundVolume } from '../lib/sound';

/** Stummschalten + Lautstärkeregler (gilt für alle Tabs dieses Browsers). */
export function SoundControls() {
  const [soundOn, setSoundOn] = useSoundEnabled();
  const [volume, setVolume] = useSoundVolume();
  return (
    <div className="sound-ctl">
      <button
        type="button"
        className={`btn btn-sm btn-icon ${soundOn ? '' : 'is-muted'}`}
        onClick={() => setSoundOn(!soundOn)}
        aria-pressed={!soundOn}
        aria-label={soundOn ? 'Sounds stummschalten' : 'Sounds einschalten'}
        title={soundOn ? 'Sounds stummschalten' : 'Sounds einschalten'}
        data-testid="sound-toggle"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
          {soundOn ? (
            <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          ) : (
            <path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          )}
        </svg>
      </button>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={volume}
        disabled={!soundOn}
        onChange={(e) => setVolume(Number(e.target.value))}
        onPointerUp={() => sfx.correct()}
        onKeyUp={() => sfx.correct()}
        aria-label="Lautstärke der Sounds"
        data-testid="sound-volume"
      />
    </div>
  );
}
