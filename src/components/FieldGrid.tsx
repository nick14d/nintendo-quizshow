import { useMemo, useState } from 'react';
import type { LastEvent, PublicField } from '../../shared/types';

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

function FieldImage({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className="field-img-missing" aria-label="Bild fehlt">{name.slice(0, 1)}</div>;
  return <img className="field-img" src={src} alt="" draggable={false} onError={() => setFailed(true)} />;
}

interface Props {
  fields: PublicField[];
  width: number;
  height: number;
  lastEvent: LastEvent | null;
  roundKey: string;
}

export function FieldGrid({ fields, width, height, lastEvent, roundKey }: Props) {
  const gap = fields.length > 70 ? 8 : 12;
  const { cols, tileW, tileH } = useMemo(() => fitGrid(fields.length, width, height, gap), [fields.length, width, height, gap]);
  const labelSize = Math.max(11, Math.min(18, Math.round(tileW / 7.2)));
  const qSize = Math.round(tileW * 0.42);
  const confirmedId = lastEvent?.type === 'correct' ? lastEvent.fieldId : undefined;
  return (
    <div
      key={roundKey}
      className="field-grid round-enter"
      style={{ gridTemplateColumns: `repeat(${cols}, ${tileW}px)`, gridAutoRows: `${tileH}px`, gap }}
      data-testid="field-grid"
    >
      {fields.map((f) => {
        const used = !!f.name;
        const isLast = used && f.id === confirmedId;
        return (
          <div
            key={isLast ? `${f.id}-${lastEvent!.seq}` : f.id}
            className={`field-tile ${used ? 'is-used' : 'is-hidden'} ${isLast ? 'is-last' : ''}`}
            data-field={f.id}
            data-used={used ? '1' : '0'}
          >
            {used ? (
              <>
                <div className="field-img-wrap">
                  <FieldImage src={f.image!} name={f.name!} />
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
  );
}
