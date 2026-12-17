/**
 * Gemeinsamer Datei-Speicher für eigene Kategorien und Jeopardy-Boards.
 *
 * - mit GITHUB_TOKEN in einem eigenen Branch des Repos (Standard: `eigene-kategorien`). Render baut nur `main`,
 *   ein Speichern löst also keinen Neustart aus und laufende Shows bleiben erhalten.
 * - ohne Token lokal im Ordner CUSTOM_DIR (Standard: ./data). Auf Render geht das bei jedem Neustart verloren.
 *
 * Alle Schreibvorgänge laufen nacheinander (eine Warteschlange pro Speicher), damit sich Kategorien und Boards
 * beim Commit in denselben Branch nicht überholen.
 */
import fs from 'node:fs';
import path from 'node:path';

export type Change = { path: string; content: Buffer | null };

export interface Store {
  kind: 'github' | 'local';
  /** Alle Dateien, deren Pfad mit prefix beginnt (z. B. 'custom/' oder 'jeopardy/'). */
  loadAll(prefix: string): Promise<Map<string, Buffer>>;
  commit(changes: Change[], message: string): Promise<void>;
}

// ---------- Speicher: GitHub ----------

/** Größere Dateien werden in Stücke dieser Größe geteilt (GitHub lehnt große Blobs per API ab, 15 MB gingen noch). */
const CHUNK_BYTES = 8_000_000;
const PART_RE = /^(.+)\.part-(\d{3})$/;

class GitHubStore {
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

  async loadAll(prefix: string) {
    const files = new Map<string, Buffer>();
    const head = await this.head();
    if (!head) return files;
    const tree = await this.api<{ tree: { path: string; type: string; sha: string }[]; truncated: boolean }>(`/git/trees/${head.tree}?recursive=1`);
    const blobs = tree.data.tree.filter((t) => t.type === 'blob' && t.path.startsWith(prefix));
    const raw = new Map<string, Buffer>();
    // In kleinen Gruppen laden, um GitHub nicht zu fluten
    for (let i = 0; i < blobs.length; i += 8) {
      await Promise.all(
        blobs.slice(i, i + 8).map(async (b) => {
          const blob = await this.api<{ content: string; encoding: string }>(`/git/blobs/${b.sha}`);
          raw.set(b.path, Buffer.from(blob.data.content, blob.data.encoding === 'base64' ? 'base64' : 'utf8'));
        }),
      );
    }
    // Große Dateien liegen in Stücken (datei.part-000, .part-001, …) und werden hier wieder zusammengesetzt
    const parts = new Map<string, [number, Buffer][]>();
    for (const [p, buf] of raw) {
      const m = PART_RE.exec(p);
      if (!m) files.set(p, buf);
      else parts.set(m[1], [...(parts.get(m[1]) ?? []), [Number(m[2]), buf]]);
    }
    for (const [p, list] of parts) files.set(p, Buffer.concat(list.sort((a, b) => a[0] - b[0]).map((x) => x[1])));
    return files;
  }

  async commit(changes: Change[], message: string) {
    const head = await this.head();
    const entries = [];
    // Erster Commit: eine Erklärung im Branch, damit der Baum auch nach dem Löschen aller Inhalte nie leer ist
    if (!head) changes = [{ path: 'README.md', content: Buffer.from(BRANCH_README) }, ...changes];
    // Vorhandene Stücke der betroffenen Dateien (beim Löschen oder Ersetzen mit entfernen)
    let existing: string[] = [];
    if (head) {
      const t = await this.api<{ tree: { path: string; type: string }[] }>(`/git/trees/${head.tree}?recursive=1`);
      existing = t.data.tree.filter((x) => x.type === 'blob').map((x) => x.path);
    }
    const have = new Set(existing);
    const partsOf = (p: string) => existing.filter((x) => PART_RE.exec(x)?.[1] === p);
    const del = (p: string) => {
      if (have.has(p)) entries.push({ path: p, mode: '100644', type: 'blob', sha: null });
    };
    for (const c of changes) {
      const oldParts = partsOf(c.path);
      if (c.content) {
        // GitHub nimmt über die API keine großen Blobs an ("input too large"), also in Stücken speichern
        const pieces = c.content.length > CHUNK_BYTES ? Array.from({ length: Math.ceil(c.content.length / CHUNK_BYTES) }, (_, i) => c.content!.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES)) : null;
        if (!pieces) {
          const blob = await this.api<{ sha: string }>('/git/blobs', { method: 'POST', body: { content: c.content.toString('base64'), encoding: 'base64' } });
          entries.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.data.sha });
          oldParts.forEach(del);
        } else {
          const names = pieces.map((_, i) => `${c.path}.part-${String(i).padStart(3, '0')}`);
          for (let i = 0; i < pieces.length; i++) {
            const blob = await this.api<{ sha: string }>('/git/blobs', { method: 'POST', body: { content: pieces[i].toString('base64'), encoding: 'base64' } });
            entries.push({ path: names[i], mode: '100644', type: 'blob', sha: blob.data.sha });
          }
          del(c.path);
          oldParts.filter((x) => !names.includes(x)).forEach(del);
        }
      } else if (head) {
        if (have.has(c.path) || oldParts.length === 0) entries.push({ path: c.path, mode: '100644', type: 'blob', sha: null });
        oldParts.forEach(del);
      }
    }
    const tree = await this.api<{ sha: string }>('/git/trees', { method: 'POST', body: { ...(head ? { base_tree: head.tree } : {}), tree: entries } });
    const commit = await this.api<{ sha: string }>('/git/commits', { method: 'POST', body: { message, tree: tree.data.sha, parents: head ? [head.sha] : [] } });
    if (head) await this.api(`/git/refs/heads/${encodeURIComponent(this.branch)}`, { method: 'PATCH', body: { sha: commit.data.sha } });
    else await this.api('/git/refs', { method: 'POST', body: { ref: `refs/heads/${this.branch}`, sha: commit.data.sha } });
  }
}

const BRANCH_README = `# Eigene Inhalte

Dieser Branch wird von Letztes Herz automatisch beschrieben:
- custom/<kategorie>/category.json plus Bilder (Admin-Seite)
- jeopardy/boards/<board>.json, jeopardy/media/<datei>, jeopardy/results/<spiel>.json (Jeopardy-Editor)

Bitte nicht in main mergen und nicht von Hand bearbeiten, während die Seite läuft.
`;

// ---------- Speicher: lokaler Ordner ----------

class LocalStore {
  kind = 'local' as const;
  constructor(private dir: string) {}

  async loadAll(prefix: string) {
    const files = new Map<string, Buffer>();
    const walk = (rel: string) => {
      const abs = path.join(this.dir, rel);
      if (!fs.existsSync(abs)) return;
      for (const name of fs.readdirSync(abs)) {
        const r = rel ? `${rel}/${name}` : name;
        const st = fs.statSync(path.join(this.dir, r));
        if (st.isDirectory()) walk(r);
        else if (r.startsWith(prefix)) files.set(r, fs.readFileSync(path.join(this.dir, r)));
      }
    };
    walk(prefix.replace(/\/$/, '').split('/')[0]);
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

/** Hängt eine Warteschlange vor commit(), damit sich Schreibvorgänge verschiedener Bereiche nicht überholen. */
function serialized(inner: GitHubStore | LocalStore): Store {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    kind: inner.kind,
    loadAll: (prefix) => inner.loadAll(prefix),
    commit: (changes, message) => {
      const run = queue.then(() => inner.commit(changes, message));
      queue = run.catch(() => {});
      return run;
    },
  };
}

export function createStore(): Store {
  const token = process.env.GITHUB_TOKEN?.trim();
  return serialized(
    token
      ? new GitHubStore(token, process.env.GITHUB_REPO?.trim() || 'nick14d/nintendo-quizshow', process.env.CUSTOM_BRANCH?.trim() || 'eigene-kategorien', process.env.GITHUB_API_URL?.trim() || undefined)
      : new LocalStore(path.resolve(process.env.CUSTOM_DIR?.trim() || 'data')),
  );
}
