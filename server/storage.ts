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
    // Erster Commit: eine Erklärung im Branch, damit der Baum auch nach dem Löschen aller Inhalte nie leer ist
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
