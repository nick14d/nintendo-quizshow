import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCustomCategories } from '../../server/customCategories';
import { createStore } from '../../server/storage';
import { categorySummaries, getCategory, imageUrl, isSelectableCategory } from '../../shared/categories/index';

// 1×1-PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('eigene Kategorien', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lh-custom-'));
    process.env.CUSTOM_DIR = dir;
    delete process.env.GITHUB_TOKEN;
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('speichert, liefert Bilder aus, überlebt einen Neustart und löscht', async () => {
    const store = createCustomCategories();
    await store.ready;
    const saved = await store.save({ title: 'Pokémon Starter', theme: 'zelda', fields: [
      { name: 'Bisasam', alt: ['Bulbasaur'], image: PNG },
      { name: 'Glumanda', image: null },
    ] });
    expect(saved.fields).toHaveLength(2);
    expect(saved.fields[0].image).toMatch(/^\/custom-assets\/pokemon-starter-[a-z0-9]+\/[a-z0-9]+-[a-z0-9]+\.png$/);
    expect(isSelectableCategory(saved.id)).toBe(true);
    expect(categorySummaries().find((c) => c.id === saved.id)).toMatchObject({ title: 'Pokémon Starter', count: 2, custom: true });
    const cat = getCategory(saved.id)!;
    expect(cat.theme).toBe('zelda');
    expect(imageUrl(cat, saved.fields[1].id)).toBeUndefined();
    const file = saved.fields[0].image!.split('/').pop()!;
    expect(store.image(saved.id, file)?.mime).toBe('image/png');

    // Bild ersetzen: altes verschwindet, Feld-ID bleibt
    const again = await store.save({ id: saved.id, title: 'Pokémon Starter', theme: 'zelda', fields: [
      { id: saved.fields[0].id, name: 'Bisasam', image: 'keep' },
      { id: saved.fields[1].id, name: 'Glumanda', image: PNG },
      { name: 'Schiggy', image: null },
    ] });
    expect(again.fields[0].image).toBe(saved.fields[0].image);
    expect(again.fields[1].id).toBe(saved.fields[1].id);
    expect(again.fields[1].image).toBeTruthy();

    // Neustart: alles wird aus dem Ordner geladen
    const reloaded = createCustomCategories();
    await reloaded.ready;
    expect(reloaded.list()[0].fields.map((f) => f.name)).toEqual(['Bisasam', 'Glumanda', 'Schiggy']);

    await reloaded.remove(saved.id);
    expect(isSelectableCategory(saved.id)).toBe(false);
    // Laufende Runden finden die Kategorie weiterhin
    expect(getCategory(saved.id)?.title).toBe('Pokémon Starter');
    expect(fs.existsSync(path.join(dir, 'custom', saved.id))).toBe(false);
  });

  it('eingebaute Kategorien lassen sich bearbeiten und zurücksetzen', async () => {
    const store = createCustomCategories();
    await store.ready;
    const builtins = store.list().filter((c) => c.builtin);
    expect(builtins.map((c) => c.id)).toContain('zelda');
    // Jede eingebaute Kategorie lässt sich unverändert speichern (keine doppelten Namen o. Ä.)
    for (const b of builtins) {
      const saved = await store.save({ id: b.id, title: b.title, theme: b.theme, fields: b.fields.map((f) => ({ id: f.id, name: f.name, alt: f.alt, image: f.image ? 'keep' : null })) });
      expect(saved).toMatchObject({ id: b.id, builtin: true, modified: true });
      expect(saved.fields.map((f) => f.image)).toEqual(b.fields.map((f) => f.image));
      await store.remove(b.id);
    }
    const z = store.list().find((c) => c.id === 'zelda')!;
    expect(z.fields[0].image).toBe('/assets/zelda/loz.png');
    await store.save({ id: 'zelda', title: 'Zelda (eigene Fassung)', theme: 'zelda', fields: [
      { id: 'loz', name: 'The Legend of Zelda', image: 'keep' },
      { name: 'Neues Spiel', image: PNG },
    ] });
    expect(categorySummaries().filter((c) => c.id === 'zelda')).toEqual([{ id: 'zelda', title: 'Zelda (eigene Fassung)', count: 2 }]);
    expect(imageUrl(getCategory('zelda')!, 'loz')).toBe('/assets/zelda/loz.png');
    // Neustart behält die Änderung
    const reloaded = createCustomCategories();
    await reloaded.ready;
    expect(getCategory('zelda')!.fields).toHaveLength(2);
    await reloaded.remove('zelda');
    expect(getCategory('zelda')!.fields.length).toBeGreaterThan(40);
    expect(reloaded.list().find((c) => c.id === 'zelda')!.modified).toBe(false);
    await expect(reloaded.remove('zelda')).rejects.toThrow(/Originalzustand/);
  });

  it('lehnt ungültige Eingaben ab', async () => {
    const store = createCustomCategories();
    await expect(store.save({ title: '', theme: 'default', fields: [{ name: 'x', image: null }] })).rejects.toThrow(/Kategorienamen/);
    await expect(store.save({ title: 'A', theme: 'default', fields: [] })).rejects.toThrow(/mindestens ein Feld/);
    await expect(store.save({ title: 'A', theme: 'default', fields: [{ name: 'X', image: null }, { name: 'x', image: null }] })).rejects.toThrow(/doppelt/);
    await expect(store.save({ title: 'A', theme: 'default', fields: [{ name: 'X', image: 'data:image/png;base64,AAAA' }] })).rejects.toThrow(/kein PNG/);
    await expect(store.save({ title: 'A', theme: 'default', fields: [{ name: 'X', image: 'data:image/svg+xml;base64,AAAA' }] })).rejects.toThrow(/kein PNG/);
    expect(store.image('../x', 'a.png')).toBeNull();
  });
});

// Nachbau der benötigten Git-Data-API von GitHub (blobs, trees, commits, refs)
import http from 'node:http';
import crypto from 'node:crypto';

function fakeGitHub() {
  const objs = new Map<string, any>();
  const refs = new Map<string, string>();
  const put = (o: any) => { const sha = crypto.createHash('sha1').update(JSON.stringify(o) + Math.random()).digest('hex'); objs.set(sha, o); return sha; };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
      if (req.headers.authorization !== 'Bearer tok') return send(401, { message: 'Bad credentials' });
      const url = new URL(req.url!, 'http://x');
      const p = url.pathname.replace(/^\/repos\/o\/r/, '');
      const b = body ? JSON.parse(body) : null;
      let m;
      if (req.method === 'GET' && (m = /^\/git\/ref\/heads\/(.+)$/.exec(p))) {
        const sha = refs.get(decodeURIComponent(m[1]));
        return sha ? send(200, { object: { sha } }) : send(404, { message: 'Not Found' });
      }
      if (req.method === 'GET' && (m = /^\/git\/commits\/(\w+)$/.exec(p))) return send(200, { tree: { sha: objs.get(m[1]).tree } });
      if (req.method === 'GET' && (m = /^\/git\/trees\/(\w+)$/.exec(p))) {
        const files: Record<string, string> = objs.get(m[1]).files;
        return send(200, { truncated: false, tree: Object.entries(files).map(([path, sha]) => ({ path, type: 'blob', sha })) });
      }
      if (req.method === 'GET' && (m = /^\/git\/blobs\/(\w+)$/.exec(p))) return send(200, { content: objs.get(m[1]).content, encoding: 'base64' });
      // Wie GitHub: zu große Blobs werden abgelehnt
      if (req.method === 'POST' && p === '/git/blobs') return b.content.length > 14_000_000 ? send(422, { message: 'Sorry, your input was too large to process.' }) : send(201, { sha: put({ content: b.content }) });
      if (req.method === 'POST' && p === '/git/trees') {
        const files: Record<string, string> = b.base_tree ? { ...objs.get(b.base_tree).files } : {};
        for (const e of b.tree) {
          if (e.sha === null) { if (!(e.path in files)) return send(422, { message: 'path not in tree' }); delete files[e.path]; }
          else files[e.path] = e.sha;
        }
        return send(201, { sha: put({ files }) });
      }
      if (req.method === 'POST' && p === '/git/commits') return send(201, { sha: put({ tree: b.tree, parents: b.parents }) });
      if (req.method === 'POST' && p === '/git/refs') { refs.set(b.ref.replace('refs/heads/', ''), b.sha); return send(201, {}); }
      if (req.method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(p))) { refs.set(decodeURIComponent(m[1]), b.sha); return send(200, {}); }
      send(404, { message: 'Not Found' });
    });
  });
  return { server, refs };
}

describe('eigene Kategorien im GitHub-Branch', () => {
  it('legt den Branch an, speichert, ersetzt Bilder und löscht', async () => {
    const gh = fakeGitHub();
    await new Promise<void>((r) => gh.server.listen(0, r));
    const port = (gh.server.address() as any).port;
    Object.assign(process.env, { GITHUB_TOKEN: 'tok', GITHUB_REPO: 'o/r', CUSTOM_BRANCH: 'eigene-kategorien', GITHUB_API_URL: `http://127.0.0.1:${port}` });
    try {
      const store = createCustomCategories();
      await store.ready;
      expect(store.storageKind).toBe('github');
      const c = await store.save({ title: 'Test', theme: 'default', fields: [{ name: 'Eins', image: PNG }, { name: 'Zwei', image: PNG }] });
      expect(gh.refs.has('eigene-kategorien')).toBe(true);
      await store.save({ id: c.id, title: 'Test 2', theme: 'smash', fields: [{ id: c.fields[0].id, name: 'Eins', image: PNG }] });
      const reloaded = createCustomCategories();
      await reloaded.ready;
      const [cat] = reloaded.list();
      expect(cat.title).toBe('Test 2');
      expect(cat.fields).toHaveLength(1);
      expect(cat.fields[0].image).not.toBe(c.fields[0].image);
      expect(reloaded.image(cat.id, cat.fields[0].image!.split('/').pop()!)).not.toBeNull();
      expect(reloaded.image(cat.id, c.fields[1].image!.split('/').pop()!)).toBeNull();
      await reloaded.remove(cat.id);
      const empty = createCustomCategories();
      await empty.ready;
      expect(empty.list().filter((c) => !c.builtin)).toHaveLength(0);
    } finally {
      for (const k of ['GITHUB_TOKEN', 'GITHUB_REPO', 'CUSTOM_BRANCH', 'GITHUB_API_URL']) delete process.env[k];
      gh.server.close();
    }
  });
});

describe('große Dateien im GitHub-Branch', () => {
  it('speichert große Dateien in Stücken, setzt sie beim Laden zusammen und löscht alle Stücke', async () => {
    const gh = fakeGitHub();
    await new Promise<void>((r) => gh.server.listen(0, r));
    const port = (gh.server.address() as any).port;
    Object.assign(process.env, { GITHUB_TOKEN: 'tok', GITHUB_REPO: 'o/r', CUSTOM_BRANCH: 'eigene-kategorien', GITHUB_API_URL: `http://127.0.0.1:${port}` });
    try {
      const big = crypto.randomBytes(30_000_000);
      const small = Buffer.from('klein');
      const store = createStore();
      await store.commit([{ path: 'jeopardy/media/a.mp4', content: big }, { path: 'jeopardy/media/b.png', content: small }], 'test');
      const files = await createStore().loadAll('jeopardy/');
      expect([...files.keys()].sort()).toEqual(['jeopardy/media/a.mp4', 'jeopardy/media/b.png']);
      expect(files.get('jeopardy/media/a.mp4')!.equals(big)).toBe(true);
      expect(files.get('jeopardy/media/b.png')!.equals(small)).toBe(true);
      await store.commit([{ path: 'jeopardy/media/a.mp4', content: null }], 'weg');
      const after = await createStore().loadAll('jeopardy/');
      expect([...after.keys()]).toEqual(['jeopardy/media/b.png']);
    } finally {
      for (const k of ['GITHUB_TOKEN', 'GITHUB_REPO', 'CUSTOM_BRANCH', 'GITHUB_API_URL']) delete process.env[k];
      gh.server.close();
    }
  }, 60_000);
});
