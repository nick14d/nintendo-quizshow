import { CLUE_MAX_LEVEL } from '../../shared/jeopardy';

/** Klötzchen an der längeren Seite je Stufe, grob → fein. Das ganz scharfe Bild kommt erst mit der Lösung. */
const BLOCKS = [7, 12, 19, 30, 52];

/**
 * Rechnet ein Bild in fünf winzige Fassungen um (ein Pixel = ein Klötzchen). Die Bühne vergrößert sie ohne
 * Weichzeichnen. So bekommen Spieler das echte Bild vor der Auflösung nie geschickt.
 */
export async function pixelate(url: string): Promise<{ levels: string[]; ratio: number }> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const w = img.naturalWidth || 1;
  const h = img.naturalHeight || 1;
  // In Halbierungen verkleinern: So ist jedes Klötzchen der Durchschnitt seiner Fläche, nicht ein zufälliger Punkt
  const shrink = (tw: number, th: number) => {
    let src: CanvasImageSource = img;
    let cw = w;
    let ch = h;
    for (;;) {
      const nw = Math.max(tw, Math.ceil(cw / 2));
      const nh = Math.max(th, Math.ceil(ch / 2));
      const c = document.createElement('canvas');
      c.width = nw;
      c.height = nh;
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, cw, ch, 0, 0, nw, nh);
      if (nw === tw && nh === th) return c;
      [src, cw, ch] = [c, nw, nh];
    }
  };
  const levels = BLOCKS.map((n) => {
    const s = n / Math.max(w, h);
    const c = shrink(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)));
    const png = c.toDataURL('image/png');
    return png.length <= CLUE_MAX_LEVEL ? png : c.toDataURL('image/webp', 0.9);
  });
  return { levels, ratio: Math.max(0.1, Math.min(10, w / h)) };
}
