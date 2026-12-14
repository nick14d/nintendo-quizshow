import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { Logo } from '../components/Logo';
import { SmoothImg } from '../components/SmoothImg';
import { THEMES, themeVars } from '../../shared/themes';
import type { CSSProperties } from 'react';
import type { AdminCategory, AdminCategoryInput } from '../../shared/types';

/**
 * Private Seite zum Anlegen eigener Kategorien. Erreichbar über /admin#key=<ADMIN_KEY>.
 * Der Schlüssel bleibt nur auf diesem Gerät gespeichert und wird aus der Adresszeile entfernt.
 */

const KEY_STORE = 'lh:adminKey';
const MAX_IMG = 480;

interface Row {
  key: string;
  id?: string;
  name: string;
  alt: string;
  /** Vorschau-URL (gespeichertes Bild oder neue Daten-URL). */
  preview: string | null;
  /** Neue Bild-Daten-URL, 'keep' oder null (kein Bild). */
  image: string | null | 'keep';
}

interface Draft {
  id?: string;
  builtin?: boolean;
  modified?: boolean;
  title: string;
  theme: string;
  rows: Row[];
}

let rowSeq = 0;
const newRow = (p: Partial<Row> = {}): Row => ({ key: `r${++rowSeq}`, name: '', alt: '', preview: null, image: null, ...p });

async function adminApi<T>(key: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/admin${path}`, { ...init, headers: { 'Content-Type': 'application/json', 'x-admin-key': key, ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((body as { error?: string }).error ?? `Fehler ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return body as T;
}

/** Bild auf höchstens 480 px verkleinern und als WebP (sonst PNG) kodieren. */
async function shrinkImage(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMG / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const webp = canvas.toDataURL('image/webp', 0.86);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
}

/** Dateiname → Feldname, z. B. "super-mario_64.png" → "super mario 64". */
const nameFromFile = (f: File) => f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 60);

export function AdminPage() {
  const [key, setKey] = useState(() => {
    const m = /[#&]key=([^&]+)/.exec(window.location.hash);
    if (m) {
      const k = decodeURIComponent(m[1]);
      localStorage.setItem(KEY_STORE, k);
      history.replaceState(null, '', window.location.pathname);
      return k;
    }
    return localStorage.getItem(KEY_STORE) ?? '';
  });
  const [keyInput, setKeyInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [cats, setCats] = useState<AdminCategory[] | null>(null);
  const [storage, setStorage] = useState<'github' | 'local' | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!key) return;
    try {
      const r = await adminApi<{ storage: 'github' | 'local'; loadError: string | null; categories: AdminCategory[] }>(key, '/categories');
      setCats(r.categories);
      setStorage(r.storage);
      setLoadError(r.loadError);
      setAuthError(null);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) {
        localStorage.removeItem(KEY_STORE);
        setKey('');
      }
      setAuthError(err.message);
    }
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const edit = (d: Draft | null) => {
    if (dirty && !window.confirm('Ungespeicherte Änderungen verwerfen?')) return;
    setDraft(d);
    setDirty(false);
    setMsg(null);
  };

  const update = (fn: (d: Draft) => Draft) => {
    setDraft((d) => (d ? fn(d) : d));
    setDirty(true);
  };
  const updateRow = (rowKey: string, patch: Partial<Row>) => update((d) => ({ ...d, rows: d.rows.map((r) => (r.key === rowKey ? { ...r, ...patch } : r)) }));

  const setRowImage = async (rowKey: string, file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const url = await shrinkImage(file);
      update((d) => ({
        ...d,
        rows: d.rows.map((r) => (r.key === rowKey ? { ...r, image: url, preview: url, name: r.name || nameFromFile(file) } : r)),
      }));
    } catch {
      setMsg({ kind: 'error', text: `"${file.name}" konnte nicht gelesen werden.` });
    }
  };

  const addMany = async (files: FileList | null) => {
    if (!files?.length) return;
    const rows: Row[] = [];
    for (const f of Array.from(files)) {
      if (!f.type.startsWith('image/')) continue;
      try {
        const url = await shrinkImage(f);
        rows.push(newRow({ name: nameFromFile(f), image: url, preview: url }));
      } catch {
        /* unlesbare Datei überspringen */
      }
    }
    // Leere Platzhalterzeilen am Ende ersetzen
    update((d) => {
      const kept = d.rows.filter((r) => r.name.trim() || r.image);
      return { ...d, rows: [...kept, ...rows] };
    });
  };

  const save = async () => {
    if (!draft) return;
    const rows = draft.rows.filter((r) => r.name.trim() || (r.image && r.image !== 'keep') || r.id);
    const input: AdminCategoryInput = {
      id: draft.id,
      title: draft.title,
      theme: draft.theme,
      fields: rows.map((r) => ({
        id: r.id,
        name: r.name,
        alt: r.alt.split(',').map((a) => a.trim()).filter(Boolean),
        image: r.image,
      })),
    };
    setBusy(true);
    setMsg(null);
    try {
      const saved = await adminApi<AdminCategory>(key, '/categories', { method: 'POST', body: JSON.stringify(input) });
      setDraft(toDraft(saved));
      setDirty(false);
      setMsg({ kind: 'ok', text: `Gespeichert. "${saved.title}" ist jetzt im Host-Panel auswählbar.` });
      load();
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c: AdminCategory) => {
    if (!window.confirm(c.builtin ? `"${c.title}" auf den Originalzustand zurücksetzen? Deine Änderungen gehen verloren.` : `"${c.title}" löschen?`)) return;
    setBusy(true);
    try {
      await adminApi(key, `/categories/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
      setDraft(null);
      setDirty(false);
      setMsg({ kind: 'ok', text: c.builtin ? `"${c.title}" ist wieder im Originalzustand.` : `"${c.title}" wurde gelöscht.` });
      load();
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  // ---------- Schlüssel eingeben ----------
  if (!key) {
    return (
      <div className="admin">
        <Logo size="sm" />
        <form
          className="panel admin-key"
          onSubmit={(e) => {
            e.preventDefault();
            const k = keyInput.trim();
            if (!k) return;
            localStorage.setItem(KEY_STORE, k);
            setKey(k);
          }}
        >
          <h2>Eigene Kategorien</h2>
          <p className="muted">Diese Seite ist privat. Bitte den Admin-Schlüssel eingeben.</p>
          <input className="input" type="password" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} placeholder="Schlüssel" data-testid="admin-key" autoFocus />
          <button className="btn btn-primary" type="submit">Öffnen</button>
          {authError && <p className="error-text">{authError}</p>}
        </form>
      </div>
    );
  }

  return (
    <div className="admin">
      <header className="admin-head">
        <Logo size="sm" />
        <h1>Eigene Kategorien</h1>
        <span className="muted small admin-private">Privat · nicht teilen</span>
      </header>

      {authError && <p className="error-text">{authError}</p>}
      {loadError && <p className="error-text">Gespeicherte Kategorien konnten nicht geladen werden: {loadError}</p>}
      {storage === 'local' && (
        <p className="admin-warn" data-testid="admin-storage-local">
          Speicher: nur auf dem Server. Auf Render gehen Kategorien beim nächsten Neustart verloren, bis GITHUB_TOKEN eingerichtet ist.
        </p>
      )}

      <div className="admin-body">
        <aside className="panel admin-list">
          <button className="btn btn-primary" onClick={() => edit({ title: '', theme: 'default', rows: [newRow(), newRow(), newRow()] })} data-testid="admin-new">
            + Neue Kategorie
          </button>
          {cats === null && <p className="muted">Lädt …</p>}
          {cats && (
            <>
              <h4 className="admin-list-head">Eigene</h4>
              {cats.filter((c) => !c.builtin).length === 0 && <p className="muted small">Noch keine eigenen Kategorien.</p>}
              {cats.filter((c) => !c.builtin).map((c) => <CatButton key={c.id} c={c} active={draft?.id === c.id} onClick={() => edit(toDraft(c))} />)}
              <h4 className="admin-list-head">Eingebaut</h4>
              {cats.filter((c) => c.builtin).map((c) => <CatButton key={c.id} c={c} active={draft?.id === c.id} onClick={() => edit(toDraft(c))} />)}
            </>
          )}
        </aside>

        <main className="panel admin-editor">
          {!draft ? (
            <p className="muted">Links eine Kategorie wählen oder eine neue anlegen.</p>
          ) : (
            <>
              <div className="admin-meta">
                <label className="field">
                  <span>Kategoriename</span>
                  <input className="input" value={draft.title} maxLength={60} onChange={(e) => update((d) => ({ ...d, title: e.target.value }))} placeholder="zum Beispiel Pokémon der 1. Generation" data-testid="admin-title" />
                </label>
                <div className="field admin-theme-field">
                  <span>Farbton auf der Bühne: {THEMES.find((t) => t.id === draft.theme)?.label ?? 'Standard'}</span>
                  <div className="admin-theme-row">
                    <div className="admin-themes">
                      {THEMES.map((t, i) => (
                        <button
                          key={t.id}
                          type="button"
                          className={`admin-theme ${draft.theme === t.id ? 'active' : ''} ${i === THEMES.findIndex((x) => x.hue != null) ? 'first-generated' : ''}`}
                          title={t.label}
                          aria-label={t.label}
                          style={{ background: t.swatch }}
                          onClick={() => update((d) => ({ ...d, theme: t.id }))}
                        />
                      ))}
                    </div>
                    <ThemePreview theme={draft.theme} />
                  </div>
                </div>
              </div>

              <div className="admin-fields-head">
                <h3>Felder ({draft.rows.filter((r) => r.name.trim()).length})</h3>
                <label className="btn btn-sm">
                  Mehrere Bilder auf einmal …
                  <input type="file" accept="image/*" multiple hidden onChange={(e) => { addMany(e.target.files); e.target.value = ''; }} data-testid="admin-many" />
                </label>
              </div>
              <p className="muted small">Pro Feld ein Name und optional ein Bild. Alternativen trennst du mit Komma, sie sieht nur der Host. Die Seite verkleinert Bilder beim Hochladen.</p>

              <div className="admin-rows">
                {draft.rows.map((r, i) => (
                  <FieldRow
                    key={r.key}
                    index={i}
                    row={r}
                    onChange={(p) => updateRow(r.key, p)}
                    onImage={(f) => setRowImage(r.key, f)}
                    onRemove={() => update((d) => ({ ...d, rows: d.rows.filter((x) => x.key !== r.key) }))}
                    onMove={(dir) =>
                      update((d) => {
                        const rows = [...d.rows];
                        const j = i + dir;
                        if (j < 0 || j >= rows.length) return d;
                        [rows[i], rows[j]] = [rows[j], rows[i]];
                        return { ...d, rows };
                      })
                    }
                  />
                ))}
              </div>
              <button className="btn" onClick={() => update((d) => ({ ...d, rows: [...d.rows, newRow()] }))} data-testid="admin-add-row">
                + Feld hinzufügen
              </button>

              <div className="admin-actions">
                <button className="btn btn-success btn-lg" onClick={save} disabled={busy || !draft.title.trim()} data-testid="admin-save">
                  {busy ? 'Speichert …' : 'Speichern'}
                </button>
                {dirty && <span className="muted small">Ungespeicherte Änderungen</span>}
                <span className="admin-spacer" />
                {draft.id && !draft.builtin && (
                  <button className="btn btn-danger" onClick={() => remove(cats!.find((c) => c.id === draft.id)!)} disabled={busy}>
                    Kategorie löschen
                  </button>
                )}
                {draft.builtin && draft.modified && (
                  <button className="btn btn-danger" onClick={() => remove(cats!.find((c) => c.id === draft.id)!)} disabled={busy} data-testid="admin-reset">
                    Auf Original zurücksetzen
                  </button>
                )}
              </div>
            </>
          )}
          {msg && <p className={msg.kind === 'ok' ? 'admin-ok' : 'error-text'} data-testid="admin-msg">{msg.text}</p>}
        </main>
      </div>
    </div>
  );
}

function FieldRow({ index, row, onChange, onImage, onRemove, onMove }: {
  index: number;
  row: Row;
  onChange: (p: Partial<Row>) => void;
  onImage: (f: File | undefined) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    onImage(e.dataTransfer.files[0]);
  };
  return (
    <div className="admin-row" data-testid={`admin-row-${index}`}>
      <span className="admin-row-no">Feld {index + 1}</span>
      <input className="input" value={row.name} maxLength={60} placeholder="Name" onChange={(e) => onChange({ name: e.target.value })} data-testid={`admin-name-${index}`} />
      <input className="input" value={row.alt} placeholder="Alternativen (optional)" onChange={(e) => onChange({ alt: e.target.value })} />
      <div
        className={`admin-img ${over ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        onClick={() => fileRef.current?.click()}
        title="Bild hochladen oder hierher ziehen"
      >
        {row.preview ? <SmoothImg src={row.preview} alt="" /> : <span>Bild</span>}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { onImage(e.target.files?.[0]); e.target.value = ''; }} data-testid={`admin-file-${index}`} />
      </div>
      <div className="admin-row-tools">
        {row.preview && (
          <button className="btn btn-ghost btn-sm" onClick={() => onChange({ image: null, preview: null })} title="Bild entfernen">
            Bild weg
          </button>
        )}
        <button className="btn btn-ghost btn-icon" onClick={() => onMove(-1)} title="Nach oben" aria-label="Nach oben">↑</button>
        <button className="btn btn-ghost btn-icon" onClick={() => onMove(1)} title="Nach unten" aria-label="Nach unten">↓</button>
        <button className="btn btn-ghost btn-icon" onClick={onRemove} title="Feld entfernen" aria-label="Feld entfernen">×</button>
      </div>
    </div>
  );
}

/** Mini-Vorschau: Band, Fläche und verdeckte Felder im gewählten Farbton. */
function ThemePreview({ theme }: { theme: string }) {
  return (
    <div className="stage-root theme-preview" data-theme={theme} style={themeVars(theme) as CSSProperties} data-testid="theme-preview">
      <div className="tp-band" />
      <div className="tp-tiles">
        {Array.from({ length: 8 }, (_, i) => <span key={i} className="tp-tile">?</span>)}
      </div>
    </div>
  );
}

function CatButton({ c, active, onClick }: { c: AdminCategory; active: boolean; onClick: () => void }) {
  return (
    <button className={`admin-cat ${active ? 'active' : ''}`} onClick={onClick} data-testid={`admin-cat-${c.title}`}>
      <span>{c.title}</span>
      <span className="muted small">
        {c.fields.length} Felder{c.modified ? ' · geändert' : ''}
      </span>
    </button>
  );
}

function toDraft(c: AdminCategory): Draft {
  return {
    id: c.id,
    builtin: c.builtin,
    modified: c.modified,
    title: c.title,
    theme: c.theme,
    rows: c.fields.map((f) => newRow({ id: f.id, name: f.name, alt: f.alt.join(', '), preview: f.image, image: f.image ? 'keep' : null })),
  };
}
