import { useMemo, useState } from 'react';
import type { LastEvent, PublicField } from '../../shared/types';
import { INTRO } from './roundIntroPlan';

/** Findet die Spaltenzahl, bei der die Kacheln im verfügbaren Bereich am größten werden. */
export function fitGrid(n: number, W: number, H: number, gap: number, aspect = 1.12) {
  let best = { cols: 1, w: 0, h: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = (W - gap * (cols - 1)) / cols;
    const h = (H - gap * (rows - 1)) / rows;
    const size = Math.min(w, h / aspect);
    if (size > best.w) best = { cols, w: size, h: size * aspect };
  }
  return { cols: best.cols, tileW: Math.floor(best.w), tileH: Math.floor(best.h) };
}

function FieldImage({ src, name }: { src?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || !src) return <div className="field-img-missing" aria-label="Bild fehlt">{name.slice(0, 1)}</div>;
  return <img className="field-img" src={src} alt="" draggable={false} onError={() => setFailed(true)} />;
}

interface Props {
  fields: PublicField[];
  width: number;
  height: number;
  lastEvent: LastEvent | null;
  roundKey: string;
  /** Rundenintro: Felder erscheinen diagonal von oben links nach unten rechts, beginnend nach startMs. */
  wave?: { startMs: number } | null;
}

export function FieldGrid({ fields, width, height, lastEvent, roundKey, wave }: Props) {
  // Wellen-Startzeit beim ersten Rendern dieser Runde festhalten, damit spätere Updates die Animation nicht neu takten
  const [waveAt] = useState(() => (wave ? { start: wave.startMs, mountedAt: Date.now() } : null));
  // Verzögerung bleibt konstant (bezogen auf das Einhängen der Kacheln); ein Ändern würde die Animation verschieben.
  let waveStart = waveAt ? waveAt.start : null;
  // Welle vorbei: Klasse weglassen, damit spätere Änderungen nichts neu animieren
  if (waveAt && waveAt.start + (fields.length + 2) * INTRO.waveStep + INTRO.tileDur + 300 < Date.now() - waveAt.mountedAt) waveStart = null;
  const gap = fields.length > 70 ? 8 : 10;
  // Das Brett (Rahmen um alle Felder) braucht rundum etwas Platz
  const { cols, tileW, tileH } = useMemo(() => fitGrid(fields.length, width - BOARD_PAD * 2, height - BOARD_PAD * 2, gap), [fields.length, width, height, gap]);
  const labelSize = Math.max(11, Math.min(17, Math.round(tileW / 8.2)));
  const qSize = Math.round(tileW * 0.36);
  const confirmedId = lastEvent?.type === 'correct' || lastEvent?.type === 'reveal' ? lastEvent.fieldId : undefined;
  return (
    <div className="field-board" style={{ padding: BOARD_PAD }}>
    <div
      key={roundKey}
      className={`field-grid ${waveStart == null ? 'round-enter' : ''}`}
      style={{ gridTemplateColumns: `repeat(${cols}, ${tileW}px)`, gridAutoRows: `${tileH}px`, gap }}
      data-testid="field-grid"
    >
      {fields.map((f, i) => {
        const used = !!f.name;
        const diag = Math.floor(i / cols) + (i % cols);
        const waveStyle = waveStart != null ? { animationDelay: `${waveStart + diag * INTRO.waveStep}ms`, animationDuration: `${INTRO.tileDur}ms` } : undefined;
        const isLast = used && f.id === confirmedId;
        return (
          <div
            key={isLast ? `${f.id}-${lastEvent!.seq}` : f.id}
            className={`field-tile ${used ? 'is-used' : 'is-hidden'} ${f.revealed ? 'is-revealed' : ''} ${isLast ? 'is-last' : ''} ${waveStyle && !isLast ? 'wave-in' : ''}`}
            style={!isLast ? waveStyle : undefined}
            data-field={f.id}
            data-used={used ? '1' : '0'}
          >
            {used ? (
              <>
                <div className="field-img-wrap">
                  <FieldImage src={f.image} name={f.name!} />
                </div>
                <div className="field-label" style={{ fontSize: labelSize }}>{f.name}</div>
              </>
            ) : (
              <span className="field-q display" style={{ fontSize: qSize }}>?</span>
            )}
          </div>
        );
      })}
    </div>
    </div>
  );
}

/** Innenabstand des Spielbretts. */
const BOARD_PAD = 14;
