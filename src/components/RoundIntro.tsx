import type { CSSProperties } from 'react';
import { INTRO, type IntroPlan } from './roundIntroPlan';

/** Overlay für das Rundenintro. `at` = bereits vergangene Intro-Zeit beim Einblenden (ms). */
export function RoundIntro({ plan, at, gameNo, total, categoryTitle }: { plan: IntroPlan; at: number; gameNo: number; total: number; categoryTitle: string }) {
  const d = (start: number): CSSProperties => ({ animationDelay: `${start - at}ms` });
  return (
    <div className="intro" data-testid="round-intro" aria-live="polite">
      <div className="intro-dim" style={{ ['--dim-in' as string]: `${INTRO.dimIn - at}ms`, ['--dim-out' as string]: `${plan.dimEnd - at}ms` }} />
      <div className="intro-text intro-round display" style={{ ...d(INTRO.roundIn), ['--dur' as string]: `${INTRO.roundOut - INTRO.roundIn}ms` }}>
        Runde {gameNo} von {total}
      </div>
      {plan.specials.map((s) => (
        <div
          key={s.key}
          className={`intro-text intro-special display intro-${s.key}`}
          style={{ ...d(s.start), ['--dur' as string]: `${INTRO.extra - 150}ms` }}
          data-testid={`intro-${s.key}`}
        >
          {s.label}
        </div>
      ))}
      <div className="intro-text intro-cat display" style={{ ...d(plan.catStart), ['--dur' as string]: `${plan.catEnd - plan.catStart}ms` }}>
        {categoryTitle}
      </div>
    </div>
  );
}
