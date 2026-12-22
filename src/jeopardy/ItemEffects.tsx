import { PixelImage } from './ClueStage';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { PublicState } from '../../shared/types';
import type { JChompRun, JItemUse, JLensView, JPublicQuestion, JPublicState, JTimer } from '../../shared/jeopardy';
import type { PublicItem } from '../../shared/items';
import { ItemIcon } from './ItemSlot';
import { unitName } from '../lib/teams';
import { sfx, soundEnabled, soundVolume, type ItemSound } from '../lib/sound';

const canPlay = () => soundEnabled() && soundVolume() > 0;

/** Ereignis nur zeigen, wenn es frisch ist (wer später lädt, bekommt keine alten Animationen). */

const USE_TEXT: Record<string, (who: string, target: string | null) => string> = {
  bowser: (w) => `${w} schickt Bowser los`,
  oneup: (w) => `${w} setzt 1-UP ein`,
  cherry: (w) => `${w} nimmt die Doppelkirsche`,
  chomp: (w) => `${w} lässt den Kettenhund los`,
  lens: (w) => `${w} schaut durchs Auge der Wahrheit`,
  lightning: (w) => `${w} lässt den Blitz einschlagen`,
  boo: (w, t) => `${w} gibt die Frage an ${t ?? 'jemanden'} weiter`,
  luma: (w) => `${w} ruft Luma`,
  star: (w) => `${w} nimmt den Superstern`,
  ink: (w) => `${w} legt eine Tintenmine`,
};

/** Kurze Einblendung, wenn jemand ein Item einsetzt (alle sehen es), plus Sound und Blitz. */
/** Wie lange eine Einsatz-Meldung stehen bleibt (muss zu item-use-in in jeopardy.css passen). */
const USE_MS = 3000;

/**
 * Einsatz-Meldungen unten am Brett. Setzen zwei Leute fast gleichzeitig ein Item ein,
 * bleibt die erste unten stehen und die neue erscheint darüber (Nick 17.12.).
 */
export function ItemUseBanner({ j, state, itemById, silent }: { j: JPublicState; state: PublicState; itemById: (id: string | null | undefined) => PublicItem | null; silent: boolean }) {
  const u = j.itemUse;
  const first = useRef(u?.seq ?? null);
  const [list, setList] = useState<JItemUse[]>([]);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => {
    if (!u || u.seq === first.current) return;
    first.current = u.seq;
    setList((l) => (l.some((x) => x.seq === u.seq) ? l : [...l, u]));
    timers.current.push(window.setTimeout(() => setList((l) => l.filter((x) => x.seq !== u.seq)), USE_MS));
    if (!silent && canPlay()) {
      const map: Record<string, ItemSound | undefined> = { oneup: 'oneup', cherry: 'cherry', boo: 'boo', luma: 'luma' };
      const snd = map[u.itemId];
      if (snd) sfx.item(snd);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [u?.seq]);
  if (list.length === 0) return null;
  const name = (id: string | null) => (id ? unitName(state, id, '') || null : null);
  return (
    <>
      {list.map((x) => x.itemId === 'lightning' && <div className="fx-lightning" key={`l${x.seq}`} data-testid="fx-lightning"><img src="/items/lightning.webp" alt="" /></div>)}
      {list.map((x) => x.itemId === 'luma' && <div className="fx-luma" key={`lu${x.seq}`} />)}
      <div className="item-use-stack">
        {list.map((x) => {
          const item = itemById(x.itemId);
          const text = (USE_TEXT[x.itemId] ?? ((w: string) => `${w} setzt ${item?.name ?? 'ein Item'} ein`))(name(x.playerId) ?? 'Jemand', name(x.targetId));
          return (
            <div className="item-use" key={x.seq} data-testid="item-use">
              <ItemIcon item={item} size={86} />
              <span className="item-use-text display">{text}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Bowser-Feld: Bowsers Gesicht zoomt als Fenster zu, Bowser lacht, schwarz, rot "HALBE PUNKTE", dann wieder hell. */
export const BOWSER_MS = 5200;
export function BowserIntro({ q, clockOffset, delay, silent }: { q: JPublicQuestion; clockOffset: number; delay: number; silent: boolean }) {
  const startAt = q.openedAt + delay;
  const [phase, setPhase] = useState<'wait' | 'run' | 'done'>(() => (Date.now() + clockOffset > startAt + BOWSER_MS ? 'done' : 'wait'));
  useEffect(() => {
    if (phase === 'done') return;
    const now = Date.now() + clockOffset;
    const t1 = setTimeout(() => {
      setPhase('run');
      if (!silent && canPlay()) sfx.item('bowser');
    }, Math.max(0, startAt - now));
    const t2 = setTimeout(() => setPhase('done'), Math.max(0, startAt + BOWSER_MS - now));
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (phase !== 'run') return null;
  return (
    <div className="fx-bowser" data-testid="fx-bowser">
      {/* Bowsers Gesicht als Fenster: zoomt zu, bis alles schwarz ist (wie das Iris-Ende in Mario 64) */}
      <img src="/items/bowser-iris.webp" alt="" className="fx-bowser-iris" draggable={false} />
      <div className="fx-bowser-black">
        <span className="fx-bowser-text display">Halbe Punkte</span>
      </div>
    </div>
  );
}

/** Wie lange der Kettenhund läuft, bevor die Frage für alle erscheint (muss zu CHOMP_MS im Server passen). */
export const CHOMP_MS = 6200;

/**
 * Kettenhund: läuft zu zwei offenen Feldern, dann zum ausgesuchten, beißt ein paar Mal zu
 * und läuft aus dem Bild, sobald die Frage offen ist. Blickt nach links, wenn er nach links läuft.
 */
export function ChompRun({ run, mainRef, clockOffset, silent, onDone }: { run: JChompRun; mainRef: RefObject<HTMLDivElement>; clockOffset: number; silent: boolean; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const blur = useRef<SVGFEGaussianBlurElement>(null);
  const blurId = `chomp-mb-${run.seq}`;
  useLayoutEffect(() => {
    const main = mainRef.current;
    const el = box.current;
    if (!main || !el) return;
    const elapsed = Date.now() + clockOffset - run.at;
    if (elapsed > CHOMP_MS + 1500) return onDone();
    const mr = main.getBoundingClientRect();
    const scale = mr.width / main.offsetWidth || 1;
    const W = 230;
    const center = (ci: number, ri: number) => {
      const t = main.querySelector(`[data-testid="jb-tile-${ci}-${ri}"]`);
      if (!t) return { x: main.offsetWidth / 2, y: main.offsetHeight / 2 };
      const r = t.getBoundingClientRect();
      return { x: (r.left - mr.left + r.width / 2) / scale, y: (r.top - mr.top + r.height / 2) / scale };
    };
    const pts = [{ x: -W, y: main.offsetHeight * 0.55 }, ...run.path.map(([a, b]) => center(a, b)), center(run.ci, run.ri)];
    const total = CHOMP_MS + 1400;
    const frames: Keyframe[] = [];
    // Immer dieselbe Transform-Liste, damit der Browser jeden Wert sauber interpoliert
    const key = (ms: number, p: { x: number; y: number }, face: number, rot: number, sx = 1, sy = 1, easing = EASE.inOut) =>
      frames.push({ offset: Math.min(1, Math.max(0, ms / total)), easing, transform: `translate(${p.x - W / 2}px, ${p.y - W * 0.3}px) rotate(${rot}deg) scale(${face * sx}, ${sy})` });
    const lerp = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

    // Drei Etappen à 1300 ms: kurz ausholen, weich beschleunigen, mit leichtem Überschwingen abbremsen und landen
    let face = 1;
    key(0, pts[0], 1, 0);
    for (let i = 1; i < pts.length; i++) {
      const t0 = (i - 1) * 1300;
      const from = pts[i - 1];
      const to = pts[i];
      const nf = to.x < from.x ? -1 : 1;
      const tilt = nf * -6;
      if (nf !== face) {
        // Umdrehen: kurzes Zusammenstauchen statt hartem Spiegeln
        key(t0, from, face, 0, 1, 1, EASE.inOut);
        key(t0 + 90, from, face * 0.05, 0, 1, 1.04, EASE.inOut);
        face = nf;
        key(t0 + 180, from, face, 0, 1, 1, EASE.out);
      } else key(t0, from, face, 0, 1, 1, EASE.out);
      // Ausholen (Gewicht nach hinten), dann losschnellen
      key(t0 + 260, lerp(from, to, -0.04), face, -tilt * 0.6, 0.94, 1.06, EASE.inOut);
      key(t0 + 1000, lerp(from, to, 1.06), face, tilt, 1.06, 0.95, EASE.out);
      key(t0 + 1200, to, face, 0, 1, 1, EASE.inOut);
    }
    // Zubeißen: zurückziehen (abbremsen), vorschnellen (beschleunigen), wieder entspannen
    const target = pts[pts.length - 1];
    let t = (pts.length - 1) * 1300;
    for (let k = 0; k < 4; k++) {
      key(t + 120, { x: target.x - face * 46, y: target.y + 6 }, face, face * 8, 0.94, 1.05, EASE.inOut);
      key(t + 330, { x: target.x + face * 16, y: target.y - 4 }, face, face * -16, 1.08, 0.94, EASE.snap);
      key(t + 500, target, face, 0, 1, 1, EASE.inOut);
      t += 520;
    }
    // Frage geht auf: kurz ducken, dann mit Schwung nach rechts aus dem Bild
    key(CHOMP_MS - 80, target, face, 0, 1, 1, EASE.inOut);
    key(CHOMP_MS + 120, { x: target.x - 20, y: target.y + 8 }, 1, 6, 0.92, 1.06, EASE.in);
    key(total, { x: main.offsetWidth + W, y: target.y - 30 }, 1, -8, 1.05, 0.96, EASE.in);
    frames.sort((a, b) => (a.offset as number) - (b.offset as number));

    const anim = el.animate(frames, { duration: total, fill: 'both' });
    anim.currentTime = Math.max(0, elapsed);
    anim.onfinish = onDone;

    // Das gebissene Feld wackelt bei jedem Biss und bekommt schwarze Risse, die danach wieder verschwinden
    const biteStart = (pts.length - 1) * 1300;
    const impacts = [0, 1, 2, 3].map((k) => biteStart + k * 520 + 330);
    const tileEl = main.querySelector<HTMLElement>(`[data-testid="jb-tile-${run.ci}-${run.ri}"]`);
    const extra: Animation[] = [];
    let crackSvg: SVGSVGElement | null = null;
    if (tileEl) {
      const shake: Keyframe[] = [{ offset: 0, transform: 'none' }];
      for (const ms of impacts) {
        const o = (x: number) => Math.min(1, Math.max(0, x / total));
        shake.push({ offset: o(ms - 10), transform: 'none' });
        shake.push({ offset: o(ms + 40), transform: `translate(${face * 9}px, -3px) rotate(${face * 1.6}deg) scale(0.985)`, easing: EASE.out });
        shake.push({ offset: o(ms + 110), transform: `translate(${-face * 6}px, 2px) rotate(${-face * 1.1}deg)`, easing: EASE.inOut });
        shake.push({ offset: o(ms + 180), transform: `translate(${face * 3}px, -1px) rotate(${face * 0.5}deg)`, easing: EASE.inOut });
        shake.push({ offset: o(ms + 250), transform: 'none', easing: EASE.out });
      }
      shake.push({ offset: 1, transform: 'none' });
      const sa = tileEl.animate(shake, { duration: total, fill: 'none' });
      sa.currentTime = Math.max(0, elapsed);
      extra.push(sa);

      // Risse: pro Biss eine Gruppe gezackter Linien vom Bisspunkt aus (zufällig, aber für alle gleich)
      const NS = 'http://www.w3.org/2000/svg';
      crackSvg = document.createElementNS(NS, 'svg');
      crackSvg.setAttribute('viewBox', '0 0 100 100');
      crackSvg.setAttribute('preserveAspectRatio', 'none');
      crackSvg.setAttribute('class', 'tile-cracks');
      crackSvg.setAttribute('data-testid', 'tile-cracks');
      let seed = run.seq * 9301 + 49297;
      const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
      const cx = 50 + face * 14; // dort, wo das Maul zubeißt
      const cy = 52;
      impacts.forEach((ms, k) => {
        const g = document.createElementNS(NS, 'g');
        for (let n = 0; n < 3; n++) {
          let a = rnd() * Math.PI * 2;
          let x = cx + (rnd() - 0.5) * 8;
          let y = cy + (rnd() - 0.5) * 8;
          let d = `M${x.toFixed(1)} ${y.toFixed(1)}`;
          const len = 3 + Math.floor(rnd() * 3) + k;
          for (let i = 0; i < len; i++) {
            a += (rnd() - 0.5) * 1.1;
            const step = 5 + rnd() * 7;
            x += Math.cos(a) * step;
            y += Math.sin(a) * step * 0.8;
            d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
          }
          const path = document.createElementNS(NS, 'path');
          path.setAttribute('d', d);
          path.setAttribute('pathLength', '100');
          path.setAttribute('vector-effect', 'non-scaling-stroke');
          path.style.strokeWidth = String(4 - n * 0.8);
          g.appendChild(path);
          const grow = path.animate(
            [
              { offset: 0, opacity: 0 },
              { offset: Math.min(1, ms / total), opacity: 0 },
              { offset: Math.min(1, (ms + 60) / total), opacity: 1, easing: EASE.out },
              { offset: 1, opacity: 1 },
            ],
            { duration: total, fill: 'both' },
          );
          grow.currentTime = Math.max(0, elapsed);
          extra.push(grow);
        }
        crackSvg!.appendChild(g);
      });
      const fade = crackSvg.animate(
        [
          { offset: 0, opacity: 1 },
          { offset: Math.min(1, (CHOMP_MS - 380) / total), opacity: 1 },
          { offset: Math.min(1, (CHOMP_MS - 60) / total), opacity: 0, easing: EASE.inOut },
          { offset: 1, opacity: 0 },
        ],
        { duration: total, fill: 'both' },
      );
      fade.currentTime = Math.max(0, elapsed);
      extra.push(fade);
      tileEl.appendChild(crackSvg);
    }

    // Bewegungsunschärfe: Weichzeichner in Laufrichtung, je schneller, desto stärker
    let raf = 0;
    let last: { x: number; y: number } | null = null;
    let bx = 0;
    let by = 0;
    const loop = () => {
      const r = el.getBoundingClientRect();
      const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      if (last) {
        bx = bx * 0.6 + Math.min(16, Math.abs(c.x - last.x) * 0.45) * 0.4;
        by = by * 0.6 + Math.min(10, Math.abs(c.y - last.y) * 0.45) * 0.4;
        blur.current?.setAttribute('stdDeviation', `${bx.toFixed(2)} ${by.toFixed(2)}`);
      }
      last = c;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    // Kettenhund-Geräusch bei jedem Sprung und Biss
    const timers: number[] = [];
    if (!silent && canPlay())
      for (const ms of [260, 1560, 2860, 4230, 4750, 5270, 5790]) if (ms > elapsed) timers.push(window.setTimeout(() => sfx.item('chomp'), ms - elapsed));
    return () => {
      anim.cancel();
      extra.forEach((a) => a.cancel());
      crackSvg?.remove();
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.seq]);
  return (
    <div ref={box} className="fx-chomp" style={{ width: 230 }} data-testid="fx-chomp">
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <filter id={blurId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur ref={blur} stdDeviation="0 0" />
        </filter>
      </svg>
      <img src="/items/chomp-run.webp" alt="" className="fx-chomp-img" style={{ filter: `url(#${blurId}) drop-shadow(0 12px 14px rgba(0,0,0,.45))` }} />
    </div>
  );
}

/** Easing-Kurven (Easy Ease wie im Motion Design). */
const EASE = {
  inOut: 'cubic-bezier(0.65, 0, 0.35, 1)',
  out: 'cubic-bezier(0.22, 1, 0.36, 1)',
  in: 'cubic-bezier(0.55, 0, 0.9, 0.45)',
  snap: 'cubic-bezier(0.5, 0, 0.2, 1.4)',
};

/** Großer Countdown neben der Frage (Host-Timer oder Tintenmine). */
export function BigTimer({ timer, clockOffset }: { timer: JTimer; clockOffset: number }) {
  const calc = () => Math.max(0, timer.endsAt - (Date.now() + clockOffset));
  const [left, setLeft] = useState(calc);
  const ticked = useRef<number | null>(null);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const l = calc();
      setLeft(l);
      const sec = Math.ceil(l / 1000);
      if (sec <= 3 && sec > 0 && ticked.current !== sec) {
        ticked.current = sec;
        if (canPlay()) sfx.tick();
      }
      if (l > 0) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timer.endsAt, clockOffset]);
  const frac = Math.min(1, left / timer.durationMs);
  const R = 44;
  const C = 2 * Math.PI * R;
  return (
    <div className={`jtimer ${timer.ink ? 'is-ink' : ''} ${left <= 3000 ? 'urgent' : ''} ${left === 0 ? 'expired' : ''}`} data-testid="jq-timer">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={R} className="jtimer-track" />
        <circle cx="50" cy="50" r={R} className="jtimer-bar" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} transform="rotate(-90 50 50)" />
      </svg>
      {timer.ink && <img src="/items/ink.webp" alt="" className="jtimer-ink" />}
      <span className="jtimer-num display">{left === 0 ? 'Zeit!' : Math.ceil(left / 1000)}</span>
    </div>
  );
}

/** Auge der Wahrheit: lila Karte mit der Frage (nur die Person selbst und die Streamview). */
export function LensCard({ lens, state, silent }: { lens: JLensView; state: PublicState; silent: boolean }) {
  const key = `${lens.playerId}-${lens.ci}-${lens.ri}`;
  const played = useRef<string | null>(null);
  useEffect(() => {
    if (played.current === key || silent || !canPlay()) return;
    played.current = key;
    sfx.item('lens');
  }, [key, silent]);
  const who = unitName(state, lens.playerId, '');
  return (
    <div className="fx-lens" data-testid="lens-card">
      <div className="fx-lens-card">
        <img src="/items/lens.webp" alt="" className="fx-lens-img" />
        <span className="fx-lens-label">Auge der Wahrheit · {who}</span>
        <span className="fx-lens-cat display">{lens.categoryTitle} · {lens.value}</span>
        <p className="fx-lens-q">{lens.question}</p>
        {lens.clue && (
          <div className="fx-lens-clue" data-testid="lens-clue">
            {lens.clue.word && <span className="clue-word display">{lens.clue.word}</span>}
            {lens.clue.pixel && <PixelImage src={lens.clue.pixel} ratio={lens.clue.ratio} />}
            <span className="fx-lens-label">Countdown-Feld: Hier dürfen alle buzzern. Das ist nur der erste Hinweis.</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Kleine Schilder an der Frage: welche Items gerade wirken. */
export function ModBadges({ q, state }: { q: JPublicQuestion; state: PublicState }) {
  const m = q.mods;
  const name = (id: string | null) => unitName(state, id, '');
  const list: { img: string; text: string; key: string }[] = [];
  if (m.half) list.push({ key: 'half', img: '/items/bowser.webp', text: 'Halbe Punkte' });
  if (m.cherry) list.push({ key: 'cherry', img: '/items/cherry.webp', text: 'Doppelte Punkte bei richtig' });
  if (m.star) list.push({ key: 'star', img: '/items/star.webp', text: 'Kein Abzug' });
  if (m.oneUp) list.push({ key: 'oneup', img: '/items/oneup.webp', text: m.oneUpSpent ? '1-UP: zweiter Versuch' : '1-UP aktiv' });
  if (m.booFrom) list.push({ key: 'boo', img: '/items/boo.webp', text: `Von ${name(m.booFrom)}: ${name(q.ownerId)} antwortet` });
  if (m.mine) list.push({ key: 'ink', img: '/items/ink.webp', text: q.clue ? 'Tintenmine: nur 10 Sekunden' : 'Tintenmine' });
  if (!list.length) return null;
  return (
    <div className="jq-mods" data-testid="jq-mods">
      {list.map((b) => (
        <span key={b.key} className="jq-mod" data-mod={b.key}>
          <img src={b.img} alt="" />
          {b.text}
        </span>
      ))}
    </div>
  );
}

/** Nach dem Kettenhund: kurz einblenden, welches Feld er ausgesucht hat und wer antworten muss. */
const CALLOUT_MS = 4200;
export function ChompCallout({ run, clockOffset, category, value, who, everyone }: { run: JChompRun; clockOffset: number; category: string; value: number; who: string; everyone?: boolean }) {
  const start = run.at + CHOMP_MS;
  const [show, setShow] = useState(() => {
    const now = Date.now() + clockOffset;
    return now < start + CALLOUT_MS;
  });
  const [, force] = useState(0);
  useEffect(() => {
    const now = Date.now() + clockOffset;
    const t1 = setTimeout(() => force((x) => x + 1), Math.max(0, start - now));
    const t2 = setTimeout(() => setShow(false), Math.max(0, start + CALLOUT_MS - now));
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!show || Date.now() + clockOffset < start) return null;
  return (
    <div className="fx-chomp-callout" data-testid="chomp-callout">
      <img src="/items/chomp.webp" alt="" />
      <div>
        <span className="fx-chomp-callout-top">Der Kettenhund hat {category} {value} ausgesucht!</span>
        <span className="fx-chomp-callout-main display">{everyone ? 'Alle dürfen buzzern' : `${who} muss antworten`}</span>
      </div>
    </div>
  );
}

/** Für alle anderen: lila Schimmer, solange jemand durchs Auge der Wahrheit schaut (ohne zu verraten, welche Frage). */
export function LensVeil({ who }: { who: string }) {
  return (
    <div className="fx-lens fx-lens-veil" data-testid="lens-veil">
      <div className="fx-lens-card is-veil">
        <img src="/items/lens.webp" alt="" className="fx-lens-img" />
        <span className="fx-lens-cat display">{who} schaut durchs Auge der Wahrheit</span>
      </div>
    </div>
  );
}
