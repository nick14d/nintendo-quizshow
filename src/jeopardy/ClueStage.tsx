import { useEffect, useRef } from 'react';
import { CLUE_STEPS, type JClueKind, type JPublicClue, type JPublicQuestion } from '../../shared/jeopardy';
import { SmoothImg } from '../components/SmoothImg';
import { sfx } from '../lib/sound';

export const CLUE_NAME: Record<JClueKind, string> = { words: 'Hinweise', pixel: 'Pixelbild' };

/** Verpixeltes Bild: füllt den Platz, das Seitenverhältnis kommt vom Original (die Stufen selbst sind gerundet). */
export function PixelImage({ src, ratio, className, testId }: { src: string; ratio: number; className?: string; testId?: string }) {
  return (
    <span className={`clue-pixel ${className ?? ''}`} data-testid={testId}>
      <svg viewBox={`0 0 ${ratio * 100} 100`} aria-hidden="true">
        <image href={src} width={ratio * 100} height={100} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} />
      </svg>
    </span>
  );
}

/** Inhalt eines Countdown-Felds: Hinweiswörter oder Pixelbild, darunter der ablaufende Balken mit den Punkten. */
export function ClueStage({ q, clue, clockOffset, silent }: { q: JPublicQuestion; clue: JPublicClue; clockOffset: number; silent: boolean }) {
  // Kleiner Ton, wenn die Punkte sinken oder ein Hinweis dazukommt (nicht beim Nachladen mittendrin)
  const newest = clue.shown.at(-1) ?? -1;
  const prev = useRef({ phase: clue.phase, count: clue.shown.length, newest });
  useEffect(() => {
    const p = prev.current;
    const hint = clue.kind === 'pixel' ? newest > p.newest : clue.shown.length > p.count;
    if ((clue.phase > p.phase || hint) && !silent && !q.resolved) sfx.tick();
    prev.current = { phase: clue.phase, count: clue.shown.length, newest };
  }, [clue.kind, clue.phase, clue.shown.length, newest, silent, q.resolved]);
  return (
    <div className={`clue is-${clue.kind} ${q.revealed ? 'is-revealed' : ''}`} data-testid="jq-clue" data-phase={clue.phase}>
      <div className="clue-main">
        {clue.shown.length === 0 && !q.revealed && (
          <div className="clue-intro" data-testid="clue-intro">
            <span className="clue-intro-title display">Alle dürfen buzzern!</span>
            <span className="clue-intro-sub">{clue.kind === 'words' ? 'Nach und nach kommen Hinweise dazu.' : 'Das Bild wird nach und nach schärfer.'} Je früher du buzzerst, desto mehr Punkte.</span>
          </div>
        )}
        {clue.kind === 'words' && clue.words.length > 0 && (
          <div className="clue-words">
            {clue.words.map((w, i) => (
              <span key={w + i} className={`clue-word display ${i === clue.words.length - 1 && !q.revealed ? 'is-new' : ''}`} data-testid={`clue-word-${i}`}>{w}</span>
            ))}
          </div>
        )}
        {q.image && q.revealed ? (
          <SmoothImg className="clue-full" src={q.image.url} alt="" data-testid="clue-full" />
        ) : (
          clue.pixel && <PixelImage key={newest} src={clue.pixel} ratio={clue.ratio} testId="clue-pixel" />
        )}
      </div>
      {!q.resolved && <ClueBar clue={clue} clockOffset={clockOffset} />}
    </div>
  );
}

/** Balkenfarbe nach Rest: voll grün, zur Mitte gelb, am Ende rot. */
const BAR_COLORS: [rest: number, rgb: [number, number, number]][] = [
  [1, [53, 196, 111]],
  [0.5, [248, 197, 55]],
  [0.1, [228, 49, 43]],
];

export function barColor(rest: number) {
  const i = rest >= BAR_COLORS[1][0] ? 0 : 1;
  const [[r0, a], [r1, b]] = [BAR_COLORS[i], BAR_COLORS[i + 1]];
  const t = Math.max(0, Math.min(1, (r0 - rest) / (r0 - r1)));
  return `rgb(${a.map((x, k) => Math.round(x + (b[k] - x) * t)).join(', ')})`;
}

/** Der Balken läuft von links leer: Was noch gefüllt ist, liegt über den Punkten, die es noch gibt. */
export function ClueBar({ clue, clockOffset }: { clue: JPublicClue; clockOffset: number }) {
  const fill = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const total = clue.stepMs * CLUE_STEPS.length;
    const draw = () => {
      const e = clue.elapsed + (clue.running ? Math.max(0, Date.now() + clockOffset - clue.at) : 0);
      const rest = Math.max(0, 1 - e / total);
      if (fill.current) {
        fill.current.style.transform = `scaleX(${rest})`;
        fill.current.style.backgroundColor = barColor(rest);
      }
      if (clue.running && e < total) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [clue.elapsed, clue.at, clue.running, clue.stepMs, clockOffset]);
  return (
    <div className={`clue-bar ${clue.running ? 'is-running' : ''} ${clue.done ? 'is-done' : ''}`} data-testid="clue-bar">
      <div className="clue-track"><span className="clue-fill" ref={fill} /></div>
      <div className="clue-steps">
        {clue.steps.map((v, i) => (
          <span key={i} className={`clue-step display ${i === clue.phase ? 'is-now' : i < clue.phase ? 'is-gone' : ''}`} data-testid={`clue-step-${i}`}>{v}</span>
        ))}
      </div>
    </div>
  );
}
