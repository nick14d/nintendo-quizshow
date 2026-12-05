import type { PublicRound } from '../../shared/types';

/** Zeitplan des Rundenintros in ms ab Rundenstart (Server-Zeit). */
export const INTRO = {
  dimIn: 0,
  roundIn: 250,
  roundOut: 2350,
  /** Dauer je Sondertafel („Speedrunde“, „Doppelte Punkte“). Muss zu EXTRA_INTRO_MS auf dem Server passen. */
  extra: 1600,
  catHold: 2200,
  /** Pro Diagonale (Zeile + Spalte) so viel später. */
  waveStep: 38,
  tileDur: 460,
};

export interface IntroPlan {
  specials: { key: string; label: string; start: number }[];
  catStart: number;
  catEnd: number;
  waveStart: number;
  dimEnd: number;
  total: number;
}

export function introPlan(round: Pick<PublicRound, 'speed' | 'double'>): IntroPlan {
  const specials: IntroPlan['specials'] = [];
  let t = INTRO.roundOut + 200;
  if (round.speed) {
    specials.push({ key: 'speed', label: 'Speedrunde', start: t });
    t += INTRO.extra;
  }
  if (round.double) {
    specials.push({ key: 'double', label: 'Doppelte Punkte', start: t });
    t += INTRO.extra;
  }
  const catStart = t;
  const catEnd = catStart + INTRO.catHold;
  return { specials, catStart, catEnd, waveStart: catEnd + 150, dimEnd: catEnd + 450, total: catEnd + 2200 };
}
