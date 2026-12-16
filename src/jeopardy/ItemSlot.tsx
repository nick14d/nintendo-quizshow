import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { PublicItem } from '../../shared/items';

export const ITEMBOX_IMG = '/items/itembox.webp';

/** Bild eines Items, ohne Bild die Anfangsbuchstaben. */
export function ItemIcon({ item, size }: { item: PublicItem | null | undefined; size: number }) {
  if (item?.image) return <img className="item-icon" src={item.image} alt="" style={{ width: size, height: size }} draggable={false} />;
  const label = (item?.name ?? '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return <span className="item-icon item-icon-text display" style={{ width: size, height: size, fontSize: size * 0.42 }}>{label}</span>;
}

interface Props {
  /** empty = kein Item, hidden = Item vorhanden, aber geheim (?), item = eigenes oder rausgeflogenes Item. */
  mode: 'empty' | 'hidden' | 'item';
  item?: PublicItem | null;
  size: number;
  /** Ausgegraut (rausgeflogen). */
  greyed?: boolean;
  /** Tooltip beim Drüberfahren (nur eigenes Item). */
  tip?: { title: string; text: string; usage?: string } | null;
  className?: string;
  style?: CSSProperties;
  testId?: string;
  /** Zähler: bei Änderung kurz aufleuchten (neues Item). */
  pulseKey?: string | number;
  /** Klick auf den Slot (eigenes Item einsetzen). */
  onClick?: () => void;
}

/** Itemslot im Stil von Mario Kart: runder Rahmen, helles Innenfeld. */
export function ItemSlot({ mode, item, size, greyed, tip, className, style, testId, pulseKey, onClick }: Props) {
  // Tooltip außerhalb der Kamerakarte (die schneidet ab): fest über der Kamera, mittig
  const [tipAt, setTipAt] = useState<{ x: number; y: number } | null>(null);
  // Nur solange die Maus wirklich drauf ist: bei neuem Item, Fenster oder Wechsel immer zurücksetzen
  const tipKey = tip ? `${item?.id}-${pulseKey}` : null;
  useEffect(() => setTipAt(null), [tipKey]);
  const showTip = (el: HTMLElement) => {
    const r = (el.closest('.cam-tile') ?? el).getBoundingClientRect();
    setTipAt({ x: r.left + r.width / 2, y: r.top });
  };
  return (
    <div
      onMouseEnter={tip ? (e) => showTip(e.currentTarget) : undefined}
      onMouseLeave={() => setTipAt(null)}
      className={`item-slot is-${mode} ${greyed ? 'is-greyed' : ''} ${tip ? 'has-tip' : ''} ${onClick ? 'is-clickable' : ''} ${className ?? ''}`}
      onClick={onClick}
      style={{ width: size, height: size, padding: Math.round(size * 0.11), ...style }}
      data-testid={testId}
      data-mode={mode}
      data-item={mode === 'item' ? item?.id : undefined}
    >
      <span className="item-slot-inner" key={pulseKey}>
        {mode === 'hidden' && <span className="item-slot-q display" style={{ fontSize: size * 0.5 }}>?</span>}
        {mode === 'item' && <ItemIcon item={item} size={Math.round(size * 0.66)} />}
      </span>
      {tip &&
        tipAt &&
        createPortal(
          <span className="item-tip" role="tooltip" style={{ left: tipAt.x, top: tipAt.y }} data-testid="item-tip">
            <b>{tip.title}</b>
            <span>{tip.text}</span>
            {tip.usage && <span className="item-tip-usage">{tip.usage}</span>}
          </span>,
          document.body,
        )}
    </div>
  );
}
