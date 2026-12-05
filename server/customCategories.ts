/**
 * Eigene Kategorien (Admin-Seite): Speicherung, Validierung und Bilder.
 *
 * Gespeichert wird als Dateibaum `custom/<kategorie>/category.json` plus Bilder `custom/<kategorie>/<datei>`:
 * - mit GITHUB_TOKEN in einem eigenen Branch des Repos (Standard: `eigene-kategorien`). Render baut nur `main`,
 *   ein Speichern löst also keinen Neustart aus und laufende Shows bleiben erhalten.
 * - ohne Token lokal im Ordner CUSTOM_DIR (Standard: ./data). Auf Render geht das bei jedem Neustart verloren.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AdminCategory, AdminCategoryInput, Category } from '../shared/types';
import { CATEGORIES, imageUrl, isBuiltinCategory, setCustomCategories } from '../shared/categories/index';
import { THEME_IDS } from '../shared/themes';

type Change = { path: string; content: Buffer | null };

interface Store {
  kind: 'github' | 'local';
  loadAll(): Promise<Map<string, Buffer>>;
  commit(changes: Change[], message: string): Promise<void>;
}

// ---------- Speicher: GitHub ----------

class GitHubStore implements Store {
  kind = 'github' as const;
  constructor(private token: string, private repo: string, private branch: string, private apiBase = 'https://api.github.com') {}

  private async api<T>(p: string, init?: { method?: string; body?: unknown }): Promise<{ status: number; data: T }> {
    const res = await fetch(`${this.apiBase}/repos/${this.repo}${p}`, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'letztes-herz',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
    const data = (await res.json().catch(() => null)) as T;
    if (res.status >= 400 && res.status !== 404 && res.status !== 409) {
      throw new Error(`GitHub ${res.status} bei ${p}: ${(data as { message?: string } | null)?.message ?? ''}`);
    }
    return { status: res.status, data };
  }

  private async head(): Promise<{ sha: string; tree: string } | null> {
    const ref = await this.api<{ object: { sha: string } }>(`/git/ref/heads/${encodeURIComponent(this.branch)}`);
    if (ref.status === 404 || ref.status === 409) return null;
    const commit = await this.api<{ tree: { sha: string } }>(`/git/commits/${ref.data.object.sha}`);
    return { sha: ref.data.object.sha, tree: commit.data.tree.sha };
  }

  async loadAll() {
    const files = new Map<string, Buffer>();
    const head = await this.head();
    if (!head) return files;
    const tree = await this.api<{ tree: { path: string; type: string; sha: string }[]; truncated: boolean }>(`/git/trees/${head.tree}?recursive=1`);
    const blobs = tree.data.tree.filter((t) => t.type === 'blob' && t.path.startsWith('custom/'));
    // In kleinen Gruppen laden, um GitHub nicht zu fluten
    for (let i = 0; i < blobs.length; i += 8) {
      await Promise.all(
        blobs.slice(i, i + 8).map(async (b) => {
          const blob = await this.api<{ content: string; encoding: string }>(`/git/blobs/${b.sha}`);
          files.set(b.path, Buffer.from(blob.data.content, blob.data.encoding === 'base64' ? 'base64' : 'utf8'));
        }),
      );
    }
    return files;
  }

  async commit(changes: Change[], message: string) {
    const head = await this.head();
    const entries = [];
    // Erster Commit: eine Erklärung im Branch, damit der Baum auch nach dem Löschen aller Kategorien nie leer ist
    if (!head) changes = [{ path: 'README.md', content: Buffer.from(BRANCH_README) }, ...changes];
    for (const c of changes) {
      if (c.content) {
        const blob = await this.api<{ sha: string }>('/git/blobs', { method: 'POST', body: { content: c.content.toString('base64'), encoding: 'base64' } });
        entries.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.data.sha });
      } else if (head) {
        entries.push({ path: c.path, mode: '100644', type: 'blob', sha: null });
      }
    }
    const tree = await this.api<{ sha: string }>('/git/trees', { method: 'POST', body: { ...(head ? { base_tree: head.tree } : {}), tree: entries } });
    const commit = await this.api<{ sha: string }>('/git/commits', { method: 'POST', body: { message, tree: tree.data.sha, parents: head ? [head.sha] : [] } });
    if (head) await this.api(`/git/refs/heads/${encodeURIComponent(this.branch)}`, { method: 'PATCH', body: { sha: commit.data.sha } });
    else await this.api('/git/refs', { method: 'POST', body: { ref: `refs/heads/${this.branch}`, sha: commit.data.sha } });
  }
}

const BRANCH_README = `# Eigene Kategorien

Dieser Branch wird von der Admin-Seite von Letztes Herz automatisch beschrieben (custom/<kategorie>/category.json plus Bilder).
Bitte nicht in main mergen und nicht von Hand bearbeiten, während die Seite läuft.
`;

// ---------- Speicher: lokaler Ordner ----------

class LocalStore implements Store {
  kind = 'local' as const;
  constructor(private dir: string) {}

  async loadAll() {
    const files = new Map<string, Buffer>();
    const root = path.join(this.dir, 'custom');
    if (!fs.existsSync(root)) return files;
    for (const cat of fs.readdirSync(root)) {
      const d = path.join(root, cat);
      if (!fs.statSync(d).isDirectory()) continue;
      for (const f of fs.readdirSync(d)) files.set(`custom/${cat}/${f}`, fs.readFileSync(path.join(d, f)));
    }
    return files;
  }

  async commit(changes: Change[]) {
    for (const c of changes) {
      const p = path.join(this.dir, c.path);
      if (c.content) {
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, c.content);
      } else if (fs.existsSync(p)) {
        fs.rmSync(p);
        const parent = path.dirname(p);
        if (fs.existsSync(parent) && fs.readdirSync(parent).length === 0) fs.rmdirSync(parent);
      }
    }
  }
}

// ---------- Verwaltung ----------

interface StoredCategory {
  id: string;
  title: string;
  theme: string;
  fields: { id: string; name: string; alt?: string[]; image?: string }[];
  updatedAt: number;
}

const IMAGE_TYPES: Record<string, { ext: string; mime: string; magic: (b: Buffer) => boolean }> = {
  webp: { ext: 'webp', mime: 'image/webp', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  png: { ext: 'png', mime: 'image/png', magic: (b) => b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG' },
  jpeg: { ext: 'jpg', mime: 'image/jpeg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
};
const MIME_BY_EXT: Record<string, string> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' };

export const MAX_FIELDS = 200;
const MAX_IMAGE_BYTES = 1_500_000;
const ID_RE = /^[a-z0-9-]{3,40}$/;

const rid = (n: number) => crypto.randomBytes(n).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').slice(0, n).toLowerCase() || 'x';
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export class CustomCategories {
  private files = new Map<string, Buffer>();
  private cats = new Map<string, StoredCategory>();
  private queue: Promise<unknown> = Promise.resolve();
  readonly ready: Promise<void>;
  loadError: string | null = null;

  constructor(private store: Store, private onChange: () => void = () => {}) {
    this.ready = this.store
      .loadAll()
      .then((files) => {
        this.files = files;
        for (const [p, buf] of files) {
          if (!p.endsWith('/category.json')) continue;
          try {
            const c = JSON.parse(buf.toString('utf8')) as StoredCategory;
            if (c && ID_RE.test(c.id) && Array.isArray(c.fields)) this.cats.set(c.id, c);
          } catch {
            console.warn(`[eigene Kategorien] ${p} ist kein gültiges JSON`);
          }
        }
        this.publish();
        console.log(`[eigene Kategorien] ${this.cats.size} geladen (${this.store.kind})`);
      })
      .catch((e: Error) => {
        this.loadError = e.message;
        console.error('[eigene Kategorien] Laden fehlgeschlagen:', e.message);
      });
  }

  get storageKind() {
    return this.store.kind;
  }

  /** Kategorien an das Spiel übergeben. */
  private publish() {
    const list: Category[] = [...this.cats.values()]
      .sort((a, b) => a.title.localeCompare(b.title, 'de'))
      .map((c) => ({
        id: c.id,
        title: c.title,
        assetDir: `/custom-assets/${c.id}`,
        source: isBuiltinCategory(c.id) ? 'Eingebaute Kategorie, auf der Admin-Seite überarbeitet' : 'Eigene Kategorie',
        theme: c.theme,
        custom: true,
        fields: c.fields.map((f) => ({ id: f.id, name: f.name, alt: f.alt?.length ? f.alt : undefined })),
        images: Object.fromEntries(c.fields.filter((f) => f.image).map((f) => [f.id, imgUrl(c.id, f.image!)])),
      }));
    setCustomCategories(list);
    this.onChange();
  }

  list(): AdminCategory[] {
    const toAdmin = (c: StoredCategory, builtin: boolean, modified: boolean): AdminCategory => ({
      id: c.id,
      title: c.title,
      theme: c.theme,
      updatedAt: c.updatedAt,
      ...(builtin ? { builtin, modified } : {}),
      fields: c.fields.map((f) => ({ id: f.id, name: f.name, alt: f.alt ?? [], image: f.image ? imgUrl(c.id, f.image) : null })),
    });
    const builtins = CATEGORIES.map((b) => {
      const o = this.cats.get(b.id);
      return o ? toAdmin(o, true, true) : toAdmin(fromBuiltin(b.id)!, true, false);
    });
    const own = [...this.cats.values()].filter((c) => !isBuiltinCategory(c.id)).sort((a, b) => b.updatedAt - a.updatedAt).map((c) => toAdmin(c, false, false));
    return [...own, ...builtins];
  }

  image(catId: string, file: string): { buf: Buffer; mime: string } | null {
    if (!ID_RE.test(catId) || !/^[a-z0-9-]+\.(webp|png|jpg)$/.test(file)) return null;
    const buf = this.files.get(`custom/${catId}/${file}`);
    if (!buf) return null;
    return { buf, mime: MIME_BY_EXT[file.split('.').pop()!] };
  }

  /** Nacheinander ausführen, damit sich zwei Speichervorgänge nicht überholen. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  save(input: AdminCategoryInput): Promise<AdminCategory> {
    return this.serial(async () => {
      await this.ready;
      if (this.loadError) throw new UserError('Die gespeicherten Kategorien konnten nicht geladen werden. Speichern ist gesperrt, damit nichts überschrieben wird.');
      const title = clean(input?.title, 60);
      if (!title) throw new UserError('Bitte einen Kategorienamen eingeben.');
      const theme = typeof input.theme === 'string' && THEME_IDS.has(input.theme) ? input.theme : 'default';
      if (!Array.isArray(input.fields) || input.fields.length === 0) throw new UserError('Die Kategorie braucht mindestens ein Feld.');
      if (input.fields.length > MAX_FIELDS) throw new UserError(`Höchstens ${MAX_FIELDS} Felder pro Kategorie.`);

      const existing = input.id ? this.cats.get(input.id) ?? fromBuiltin(input.id) : undefined;
      if (input.id && !existing) throw new UserError('Diese Kategorie gibt es nicht mehr. Bitte die Seite neu laden.');
      const id = existing?.id ?? `${slug(title)}-${rid(4)}`;
      const oldFields = new Map((existing?.fields ?? []).map((f) => [f.id, f]));

      const changes: Change[] = [];
      const fields: StoredCategory['fields'] = [];
      const names = new Set<string>();
      for (const [i, raw] of input.fields.entries()) {
        const name = clean(raw?.name, 60);
        if (!name) throw new UserError(`Feld ${i + 1} hat keinen Namen.`);
        if (names.has(name.toLowerCase())) throw new UserError(`„${name}“ kommt doppelt vor.`);
        names.add(name.toLowerCase());
        const alt = (Array.isArray(raw.alt) ? raw.alt : []).map((a) => clean(a, 60)).filter(Boolean).slice(0, 10);
        const old = raw.id ? oldFields.get(raw.id) : undefined;
        const fid = old?.id ?? rid(10);
        let image: string | undefined;
        if (raw.image === 'keep') image = old?.image;
        else if (typeof raw.image === 'string') {
          const decoded = decodeImage(raw.image);
          if (!decoded) throw new UserError(`Das Bild von „${name}“ ist kein PNG, JPG oder WebP.`);
          if (decoded.buf.length > MAX_IMAGE_BYTES) throw new UserError(`Das Bild von „${name}“ ist zu groß.`);
          // Zufälliger Dateiname: unbenutzte Felder lassen sich nicht erraten, und Browser-Caches sehen ein neues Bild sofort
          image = `${fid}-${rid(6)}.${decoded.ext}`;
          changes.push({ path: `custom/${id}/${image}`, content: decoded.buf });
        }
        if (old?.image && old.image !== image && !old.image.startsWith('/')) changes.push({ path: `custom/${id}/${old.image}`, content: null });
        oldFields.delete(fid);
        fields.push({ id: fid, name, ...(alt.length ? { alt } : {}), ...(image ? { image } : {}) });
      }
      for (const gone of oldFields.values()) if (gone.image && !gone.image.startsWith('/')) changes.push({ path: `custom/${id}/${gone.image}`, content: null });

      const stored: StoredCategory = { id, title, theme, fields, updatedAt: Date.now() };
      changes.push({ path: `custom/${id}/category.json`, content: Buffer.from(JSON.stringify(stored, null, 2) + '\n') });
      await this.store.commit(changes, `Kategorie „${title}“ ${existing ? 'aktualisiert' : 'angelegt'}`);
      // Wird eine eingebaute Kategorie überarbeitet, liegt danach eine Kopie im Speicher, die das Original ersetzt
      this.apply(changes);
      this.cats.set(id, stored);
      this.publish();
      return this.list().find((c) => c.id === id)!;
    });
  }

  remove(id: string): Promise<void> {
    return this.serial(async () => {
      await this.ready;
      const cat = this.cats.get(id);
      if (!cat) throw new UserError(isBuiltinCategory(id) ? 'Diese Kategorie ist bereits im Originalzustand.' : 'Diese Kategorie gibt es nicht.');
      const changes: Change[] = [...this.files.keys()].filter((p) => p.startsWith(`custom/${id}/`)).map((p) => ({ path: p, content: null }));
      await this.store.commit(changes, `Kategorie „${cat.title}“ gelöscht`);
      this.apply(changes);
      this.cats.delete(id);
      this.publish();
    });
  }

  private apply(changes: Change[]) {
    for (const c of changes) {
      if (c.content) this.files.set(c.path, c.content);
      else this.files.delete(c.path);
    }
  }
}

export class UserError extends Error {}

/** Gespeichertes Bild: eigener Dateiname oder (bei eingebauten Kategorien) ein fester Pfad wie /assets/zelda/x.png. */
function imgUrl(catId: string, image: string): string {
  return image.startsWith('/') ? image : `/custom-assets/${catId}/${image}`;
}

/** Eingebaute Kategorie im Speicherformat (Bilder verweisen auf public/assets). */
function fromBuiltin(id: string): StoredCategory | undefined {
  const b = CATEGORIES.find((c) => c.id === id);
  if (!b) return undefined;
  return {
    id: b.id,
    title: b.title,
    theme: b.theme ?? b.id,
    updatedAt: 0,
    fields: b.fields.map((f) => ({ id: f.id, name: f.name, ...(f.alt?.length ? { alt: f.alt } : {}), image: imageUrl(b, f.id) })),
  };
}

function slug(title: string): string {
  const s = title
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return s.length >= 2 ? s : 'kategorie';
}

function decodeImage(dataUrl: string): { buf: Buffer; ext: string } | null {
  const m = /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const t = IMAGE_TYPES[m[1]];
  const buf = Buffer.from(m[2], 'base64');
  return t.magic(buf) ? { buf, ext: t.ext } : null;
}

export function createCustomCategories(onChange?: () => void): CustomCategories {
  const token = process.env.GITHUB_TOKEN?.trim();
  const store: Store = token
    ? new GitHubStore(token, process.env.GITHUB_REPO?.trim() || 'nick14d/nintendo-quizshow', process.env.CUSTOM_BRANCH?.trim() || 'eigene-kategorien', process.env.GITHUB_API_URL?.trim() || undefined)
    : new LocalStore(path.resolve(process.env.CUSTOM_DIR?.trim() || 'data'));
  return new CustomCategories(store, onChange);
}
