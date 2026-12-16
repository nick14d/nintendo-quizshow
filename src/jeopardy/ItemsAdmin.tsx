import { useEffect, useState } from 'react';
import { ITEM_LIMITS } from '../../shared/items';
import { jApi, type AdminItem } from './api';
import { MediaField } from './JeopardyEditor';
import { ItemIcon } from './ItemSlot';

/**
 * Die 10 Items bearbeiten: nur Name, Beschreibung (sehen alle Spieler) und Bild.
 * Was ein Item macht, steht fest im Code.
 */
export function ItemsAdmin({ adminKey }: { adminKey: string }) {
  const [items, setItems] = useState<AdminItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!adminKey) return;
    jApi.items(adminKey).then((r) => setItems(r.items)).catch((e) => setError((e as Error).message));
  }, [adminKey]);

  return (
    <section className="panel jitems" data-testid="items-admin">
      <div className="col-head">
        <h2>Items <span className="muted">{items?.length ?? ''}</span></h2>
      </div>
      <p className="muted small">Hier änderst du Name, Beschreibung und Bild. Was ein Item macht, ist fest eingebaut. Welches Feld ein Item bekommt, legst du im Board-Editor fest (Feld anklicken).</p>
      {error && <p className="error-text">{error}</p>}
      <div className="jitem-list">
        {items?.map((it) =>
          open === it.id ? (
            <ItemForm key={it.id} item={it} adminKey={adminKey} onDone={(list) => { if (list) setItems(list); setOpen(null); }} />
          ) : (
            <button key={it.id} type="button" className="jitem-row" onClick={() => setOpen(it.id)} data-testid={`item-row-${it.id}`}>
              <ItemIcon item={it} size={44} />
              <span className="jitem-text">
                <b>{it.name}</b>
                <span>{it.description}</span>
              </span>
              <span className="btn btn-sm btn-ghost">Bearbeiten</span>
            </button>
          ),
        )}
      </div>
    </section>
  );
}

function ItemForm({ item, adminKey, onDone }: { item: AdminItem; adminKey: string; onDone: (list: AdminItem[] | null) => void }) {
  const [name, setName] = useState(item.changed ? item.name : '');
  const [description, setDescription] = useState(item.changed ? item.description : '');
  const [image, setImage] = useState<string | null>(item.imageId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      onDone((await jApi.saveItem(adminKey, item.id, { name, description, image })).items);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="jitem-form" data-testid={`item-form-${item.id}`}>
      <label className="field">
        <span>Name</span>
        <input className="input" value={name} maxLength={ITEM_LIMITS.maxName} placeholder={item.name} onChange={(e) => setName(e.target.value)} data-testid="item-name" />
      </label>
      <label className="field">
        <span>Beschreibung (sehen alle Spieler im Menü)</span>
        <textarea className="input jtextarea" rows={3} value={description} maxLength={ITEM_LIMITS.maxDescription} placeholder={item.description} onChange={(e) => setDescription(e.target.value)} data-testid="item-description" />
      </label>
      <MediaField label="Bild" kind="image" value={image} adminKey={adminKey} onChange={setImage} />
      <p className="muted small">Benutzung (fest): {item.usage}</p>
      {err && <p className="error-text small">{err}</p>}
      <div className="confirm-actions">
        <button className="btn btn-primary btn-sm" onClick={() => void save()} disabled={busy} data-testid="item-save">{busy ? 'Speichert …' : 'Speichern'}</button>
        <button className="btn btn-ghost btn-sm" onClick={() => onDone(null)}>Abbrechen</button>
      </div>
    </div>
  );
}
