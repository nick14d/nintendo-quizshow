import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { PublicState } from '../../shared/types';
import type { JChompRun, JLensView, JPublicQuestion, JPublicState, JTimer } from '../../shared/jeopardy';
import type { PublicItem } from '../../shared/items';
import { ItemIcon } from './ItemSlot';
import { sfx, soundEnabled, soundVolume, type ItemSound } from '../lib/sound';

const canPlay = () => soundEnabled() && soundVolume() > 0;

/** Ereignis nur zeigen, wenn es frisch ist (wer später lädt, bekommt keine alten Animationen). */
function useFresh(seq: number | null | undefined, ms: number): boolean {
  const first = useRef(seq ?? null);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (seq == null || seq === first.current) return;
    setShown(seq);
    const t = setTimeout(() => setShown(null), ms);
    return () => clearTimeout(t);
  }, [seq, ms]);
  return seq != null && shown === seq;
}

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
export function ItemUseBanner({ j, state, itemById, silent }: { j: JPublicState; state: PublicState; itemById: (id: string | null | undefined) => PublicItem | null; silent: boolean }) {
  const u = j.itemUse;
  const fresh = useFresh(u?.seq, 3000);
  const played = useRef<number | null>(null);
  useEffect(() => {
    if (!fresh || !u || played.current === u.seq || silent || !canPlay()) return;
    played.current = u.seq;
    const map: Record<string, ItemSound | undefined> = { oneup: 'oneup', cherry: 'cherry', boo: 'boo', luma: 'luma' };
    const snd = map[u.itemId];
    if (snd) sfx.item(snd);
  }, [fresh, u, silent]);
  if (!fresh || !u) return null;
  const name = (id: string | null) => state.players.find((p) => p.id === id)?.name ?? null;
  const item = itemById(u.itemId);
  const text = (USE_TEXT[u.itemId] ?? ((w: string) => `${w} setzt ${item?.name ?? 'ein Item'} ein`))(name(u.playerId) ?? 'Jemand', name(u.targetId));
  return (
    <>
      {u.itemId === 'lightning' && <div className="fx-lightning" key={`l${u.seq}`} data-testid="fx-lightning"><img src="/items/lightning.webp" alt="" /></div>}
      {u.itemId === 'luma' && <div className="fx-luma" key={`lu${u.seq}`} />}
      <div className="item-use" key={u.seq} data-testid="item-use">
        <ItemIcon item={item} size={86} />
        <span className="item-use-text display">{text}</span>
      </div>
    </>
  );
}

/** Bowser-Feld: Bildschirm wird schwarz, Bowser lacht, rot "HALBE PUNKTE", dann wieder hell. */
export const BOWSER_MS = 4600;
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
      <img src="/items/bowser.webp" alt="" className="fx-bowser-img" />
      <span className="fx-bowser-text display">Halbe Punkte</span>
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
  const img = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const main = mainRef.current;
    const el = img.current;
    if (!main || !el) return;
    const elapsed = Date.now() + clockOffset - run.at;
    if (elapsed > CHOMP_MS + 1500) return onDone();
    const mr = main.getBoundingClientRect();
    const scale = mr.width / main.offsetWidth || 1;
    const W = 220;
    const center = (ci: number, ri: number) => {
      const t = main.querySelector(`[data-testid="jb-tile-${ci}-${ri}"]`);
      if (!t) return { x: main.offsetWidth / 2, y: main.offsetHeight / 2 };
      const r = t.getBoundingClientRect();
      return { x: (r.left - mr.left + r.width / 2) / scale, y: (r.top - mr.top + r.height / 2) / scale };
    };
    const pts = [{ x: -W, y: main.offsetHeight * 0.55 }, ...run.path.map(([a, b]) => center(a, b)), center(run.ci, run.ri)];
    const frames: Keyframe[] = [];
    const total = CHOMP_MS + 1400;
    let face = 1;
    const at = (ms: number) => ms / total;
    const pos = (p: { x: number; y: number }, f: number, extra = '') => `translate(${p.x - W / 2}px, ${p.y - W * 0.25}px) scaleX(${f})${extra}`;
    frames.push({ transform: pos(pts[0], 1), offset: 0 });
    // drei Etappen à 1300 ms, dazwischen kurzes Schnappen
    const legs = [0, 1300, 2600, 3900];
    for (let i = 1; i < pts.length; i++) {
      face = pts[i].x < pts[i - 1].x ? -1 : 1;
      frames.push({ transform: pos(pts[i - 1], face), offset: at(legs[i - 1] + 1) });
      frames.push({ transform: pos(pts[i], face, ' rotate(0deg)'), offset: at(legs[i] - 150) });
      frames.push({ transform: pos(pts[i], face, ` rotate(${face * -12}deg)`), offset: at(legs[i] - 50) });
    }
    // zubeißen: vor und zurück
    const target = pts[pts.length - 1];
    for (let k = 0; k < 4; k++) {
      const t0 = 3950 + k * 520;
      frames.push({ transform: pos({ x: target.x - face * 40, y: target.y }, face, ' rotate(0deg)'), offset: at(t0 + 200) });
      frames.push({ transform: pos({ x: target.x + face * 10, y: target.y }, face, ` rotate(${face * -16}deg)`), offset: at(t0 + 420) });
    }
    // Frage erscheint, Kettenhund läuft nach rechts raus
    frames.push({ transform: pos(target, 1), offset: at(CHOMP_MS) });
    frames.push({ transform: pos({ x: main.offsetWidth + W, y: target.y }, 1), offset: 1 });
    const anim = el.animate(frames, { duration: total, easing: 'linear', fill: 'both' });
    anim.currentTime = Math.max(0, elapsed);
    anim.onfinish = onDone;
    // Kettenhund-Geräusch bei jedem Schritt und Biss
    const timers: number[] = [];
    if (!silent && canPlay())
      for (const t of [200, 1500, 2800, 4100, 4620, 5140, 5660]) if (t > elapsed) timers.push(window.setTimeout(() => sfx.item('chomp'), t - elapsed));
    return () => {
      anim.cancel();
      timers.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.seq]);
  return <img ref={img} className="fx-chomp" src="/items/chomp-run.webp" alt="" style={{ width: 220 }} data-testid="fx-chomp" />;
}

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
  const who = state.players.find((p) => p.id === lens.playerId)?.name ?? '';
  return (
    <div className="fx-lens" data-testid="lens-card">
      <div className="fx-lens-card">
        <img src="/items/lens.webp" alt="" className="fx-lens-img" />
        <span className="fx-lens-label">Auge der Wahrheit · {who}</span>
        <span className="fx-lens-cat display">{lens.categoryTitle} · {lens.value}</span>
        <p className="fx-lens-q">{lens.question}</p>
      </div>
    </div>
  );
}

/** Kleine Schilder an der Frage: welche Items gerade wirken. */
export function ModBadges({ q, state }: { q: JPublicQuestion; state: PublicState }) {
  const m = q.mods;
  const name = (id: string | null) => state.players.find((p) => p.id === id)?.name ?? '';
  const list: { img: string; text: string; key: string }[] = [];
  if (m.half) list.push({ key: 'half', img: '/items/bowser.webp', text: 'Halbe Punkte' });
  if (m.cherry) list.push({ key: 'cherry', img: '/items/cherry.webp', text: 'Doppelte Punkte bei richtig' });
  if (m.star) list.push({ key: 'star', img: '/items/star.webp', text: 'Kein Abzug' });
  if (m.oneUp) list.push({ key: 'oneup', img: '/items/oneup.webp', text: m.oneUpSpent ? '1-UP: zweiter Versuch' : '1-UP aktiv' });
  if (m.booFrom) list.push({ key: 'boo', img: '/items/boo.webp', text: `Von ${name(m.booFrom)}: ${name(q.ownerId)} antwortet` });
  if (m.mine) list.push({ key: 'ink', img: '/items/ink.webp', text: 'Tintenmine' });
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
