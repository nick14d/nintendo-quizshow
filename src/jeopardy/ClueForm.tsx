import { useRef } from 'react';
import { CLUE_MAX_WORD, CLUE_SECONDS, CLUE_SHARP, CLUE_STEPS, type JClueKind, type JQuestion } from '../../shared/jeopardy';
import { PixelImage } from './ClueStage';

const TEMPO: Record<number, string> = { 5: 'Schnell', 8: 'Normal', 12: 'Langsam' };

const KINDS: { kind: JClueKind | null; name: string; text: string }[] = [
  { kind: null, name: 'Normale Frage', text: 'Wer am Zug ist, antwortet.' },
  { kind: 'words', name: 'Hinweise', text: 'Alle buzzern, 5 Wörter helfen.' },
  { kind: 'pixel', name: 'Pixelbild', text: 'Alle buzzern, Bild wird schärfer.' },
];

/** Auswahl der Feldart, für ein Feld oder eine ganze Kategorie (value undefined = gemischt). */
export function KindPicker({ value, onPick, testId }: { value: JClueKind | null | undefined; onPick: (k: JClueKind | null) => void; testId: string }) {
  return (
    <div className="ckinds" role="radiogroup">
      {KINDS.map((k) => (
        <button key={k.name} type="button" role="radio" aria-checked={value === k.kind} className={`ckind ${value === k.kind ? 'is-on' : ''}`} onClick={() => value !== k.kind && onPick(k.kind)} data-testid={`${testId}-${k.kind ?? 'normal'}`}>
          <b>{k.name}</b>
          <span>{k.text}</span>
        </button>
      ))}
    </div>
  );
}

export function TempoPicker({ value, onPick }: { value: number | undefined; onPick: (s: number) => void }) {
  return (
    <div className="field">
      <span>Tempo des Balkens</span>
      <div className="segmented small ctempo">
        {CLUE_SECONDS.map((s) => (
          <button key={s} type="button" className={value === s ? 'on' : ''} onClick={() => onPick(s)} data-testid={`jed-tempo-${s}`}>
            {TEMPO[s]} · {s * CLUE_STEPS.length} s
          </button>
        ))}
      </div>
    </div>
  );
}

/** Schärfe des Pixelbilds als Faktor, für ein Feld oder eine ganze Kategorie (value undefined = gemischt). */
export function SharpSlider({ value, onPick }: { value: number | undefined; onPick: (s: number) => void }) {
  const v = value ?? CLUE_SHARP.std;
  return (
    <div className="field">
      <span>Schärfe</span>
      <div className="csharp">
        <span className="muted small">gröber</span>
        <input
          type="range"
          min={CLUE_SHARP.min}
          max={CLUE_SHARP.max}
          step={CLUE_SHARP.step}
          value={v}
          onChange={(e) => onPick(Math.round(Number(e.target.value) * 10) / 10)}
          aria-label="Schärfe des Pixelbilds"
          data-testid="jed-sharp"
        />
        <span className="muted small">schärfer</span>
        <b className="display" data-testid="jed-sharp-value">{value === undefined ? 'gemischt' : `${v.toLocaleString('de-DE', { minimumFractionDigits: 1 })}×`}</b>
        <button type="button" className="btn btn-sm btn-ghost" disabled={value === CLUE_SHARP.std} onClick={() => onPick(CLUE_SHARP.std)} data-testid="jed-sharp-reset">Standard</button>
      </div>
    </div>
  );
}

/** Fünf Hinweise untereinander, links ihre Nummer wie am Host-Pult. Enter springt weiter. */
export function WordsForm({ words, onChange }: { words: string[]; onChange: (i: number, v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  return (
    <div className="field">
      <span>Hinweise *, vom schwersten zum leichtesten</span>
      <span className="muted small">Im Spiel zeigst du jeden Hinweis selbst per Knopf.</span>
      <div className="cwords">
        {CLUE_STEPS.map((v, i) => (
          <label key={v} className="cword">
            <span className="cword-pts display">{i + 1}</span>
            <input
              ref={(el) => void (refs.current[i] = el)}
              className="input"
              maxLength={CLUE_MAX_WORD}
              value={words[i] ?? ''}
              placeholder={['weiblich', 'adlig', 'blond', 'pink', 'Schloss'][i]}
              onChange={(e) => onChange(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                refs.current[i + 1]?.focus();
              }}
              aria-label={`Hinweis ${i + 1}`}
              data-testid={`jed-word-${i}`}
            />
          </label>
        ))}
      </div>
    </div>
  );
}

/** Die fünf Schärfestufen nebeneinander, so wie der Host sie im Spiel zeigen kann. */
export function PixelStrip({ q, error }: { q: JQuestion; error?: boolean }) {
  if (!q.image) return null;
  if (error) return <span className="error-text small">Dieses Bild konnte nicht verpixelt werden. Bitte nimm ein anderes.</span>;
  const c = q.clue;
  if (!c?.levels.length) return <span className="muted small">Pixelstufen werden berechnet …</span>;
  return (
    <div className="field">
      <span>Die fünf Stufen, im Spiel zeigst du sie per Knopf</span>
      <div className="cstrip" data-testid="jed-pixel-strip">
        {c.levels.map((l, i) => (
          <span key={i} className="cstrip-item">
            <PixelImage src={l} ratio={c.ratio} />
            <b className="display">{i + 1}</b>
          </span>
        ))}
      </div>
      <span className="muted small">Das scharfe Bild erscheint erst mit der Lösung.</span>
    </div>
  );
}
