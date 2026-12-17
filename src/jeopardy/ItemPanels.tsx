import { useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { JPrivateState, JPublicState } from '../../shared/jeopardy';
import type { PublicItem } from '../../shared/items';
import { ItemIcon } from './ItemSlot';

/** So lange bleibt das Fenster "Neues Item!" offen (Nick: länger, mit X zum Schließen). Muss zu .item-modal.reveal passen. */
const REVEAL_MS = 12000;

/**
 * Nur für die eigene Person: Vorstellung eines neuen Items (kurz, dann fliegt es in den Slot)
 * und das Fenster "Behalten oder Tauschen", wenn man schon ein Item hat.
 */
export function ItemPrivatePanels({ j, priv, socket }: { j: JPublicState; priv: JPrivateState | null; socket: Socket | null }) {
  const byId = (id: string | null | undefined) => (id ? j.items.find((x) => x.id === id) ?? null : null);
  const seen = useRef<number | null>(priv?.gainSeq ?? null);
  const [reveal, setReveal] = useState<PublicItem | null>(null);
  const [busy, setBusy] = useState(false);
  const gainSeq = priv?.gainSeq ?? 0;
  useEffect(() => {
    // Neues Spiel: Der Server zählt wieder ab 0. Dann neu anfangen, sonst bleiben neue Items unsichtbar.
    if (seen.current === null || gainSeq < seen.current) {
      seen.current = gainSeq;
      return;
    }
    if (gainSeq <= seen.current) return;
    seen.current = gainSeq;
    const it = byId(priv?.held);
    if (!it) return;
    setReveal(it);
    const t = setTimeout(() => setReveal(null), REVEAL_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gainSeq]);

  const offer = priv?.offer;
  if (offer) {
    const neu = byId(offer.itemId);
    const old = byId(offer.oldItemId);
    const choose = (swap: boolean) => {
      setBusy(true);
      socket?.timeout(5000).emit('jeopardy:item', swap, () => setBusy(false));
    };
    return (
      <div className="item-modal-back" data-testid="item-offer">
        <div className="item-modal">
          <h2>Neues Item!</h2>
          <ItemIcon item={neu} size={120} />
          <span className="item-name">{neu?.name}</span>
          <p>{neu?.description}</p>
          {neu?.usage && <p className="item-usage">{neu.usage}</p>}
          <div className="item-modal-old">
            <ItemIcon item={old} size={40} />
            <span>Du hast schon <b>{old?.name}</b>. Du kannst nur eins behalten, das andere fliegt aus dem Spiel.</span>
          </div>
          <div className="item-modal-actions">
            <button className="btn btn-success btn-lg" disabled={busy} onClick={() => choose(false)} data-testid="item-keep">Behalten</button>
            <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => choose(true)} data-testid="item-swap">Tauschen</button>
          </div>
        </div>
      </div>
    );
  }
  if (!reveal) return null;
  return (
    <div className="item-modal-back" onClick={() => setReveal(null)} data-testid="item-reveal">
      <div className="item-modal reveal" onClick={(e) => e.stopPropagation()}>
        <button className="item-modal-x" onClick={() => setReveal(null)} aria-label="Schließen" data-testid="item-reveal-close">×</button>
        <h2>Neues Item!</h2>
        <ItemIcon item={reveal} size={120} />
        <span className="item-name">{reveal.name}</span>
        <p>{reveal.description}</p>
        {reveal.usage && <p className="item-usage">{reveal.usage}</p>}
      </div>
    </div>
  );
}

/** Kurze Erklärung aller Items dieses Spiels (für das V-Menü). */
export function ItemMenuList({ items }: { items: PublicItem[] }) {
  if (!items.length) return null;
  return (
    <div className="menu-items" data-testid="menu-items">
      <span className="small muted">Items in diesem Spiel</span>
      {items.map((it) => (
        <div className="menu-item" key={it.id}>
          <ItemIcon item={it} size={36} />
          <span><b>{it.name}:</b> {it.description}</span>
        </div>
      ))}
    </div>
  );
}
