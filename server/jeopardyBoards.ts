/**
 * Jeopardy-Boards (Vorlagen), Medien und gespeicherte Ergebnisse.
 *
 * Dateien im gemeinsamen Speicher (siehe storage.ts):
 *   jeopardy/boards/<id>.json      eine Board-Vorlage
 *   jeopardy/media/<id>.<ext>      hochgeladene Bilder, Töne, Videos (dedupliziert per Inhalts-Hash)
 *   jeopardy/results/<id>.json     Endstand eines gespielten Boards
 */
import crypto from 'node:crypto';
import type { Change, Store } from './storage';
import {
  CLUE_DEFAULT_SECONDS,
  CLUE_MAX_LEVEL,
  CLUE_MAX_WORD,
  CLUE_SECONDS, CLUE_SHARP,
  CLUE_STEPS,
  DEFAULT_DESIGN,
  DEFAULT_VALUES,
  HEX_RE,
  J_LIMITS,
  J_PRESETS,
  boardProblems,
  type JBoard,
  type JBoardSummary,
  type JCategory,
  type JClue,
  type JDesign,
  type JMedia,
  type JQuestion,
  type JResultRecord,
  type MediaKind,
} from '../shared/jeopardy';
import { UserError } from './customCategories';
import { ITEMS_PER_GAME, ITEM_DEFS, boardItems, ITEM_LIMITS, isItemId, resolveItem, type ItemOverride, type PublicItem } from '../shared/items';

const ITEMS_PATH = 'jeopardy/items.json';

const BOARD_ID_RE = /^[a-z0-9]{12}$/;
const ITEM_ID_RE = /^[a-z0-9]{6,16}$/;
const MEDIA_FILE_RE = /^[a-z0-9]{16}\.(png|jpg|webp|gif|mp3|ogg|wav|m4a|mp4|webm)$/;

export const MEDIA_TYPES: Record<string, { kind: MediaKind; mime: string }> = {
  png: { kind: 'image', mime: 'image/png' },
  jpg: { kind: 'image', mime: 'image/jpeg' },
  webp: { kind: 'image', mime: 'image/webp' },
  gif: { kind: 'image', mime: 'image/gif' },
  mp3: { kind: 'audio', mime: 'audio/mpeg' },
  ogg: { kind: 'audio', mime: 'audio/ogg' },
  wav: { kind: 'audio', mime: 'audio/wav' },
  m4a: { kind: 'audio', mime: 'audio/mp4' },
  mp4: { kind: 'video', mime: 'video/mp4' },
  webm: { kind: 'video', mime: 'video/webm' },
};

/** Erkennt den Dateityp an den ersten Bytes (der angegebene Content-Type zählt nicht). */
export function sniffMedia(b: Buffer): string | null {
  const s = (a: number, e: number) => b.subarray(a, e).toString('latin1');
  if (b.length < 12) return null;
  if (b[0] === 0x89 && s(1, 4) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return 'webp';
  if (s(0, 4) === 'GIF8') return 'gif';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return 'wav';
  if (s(0, 4) === 'OggS') return 'ogg';
  if (s(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (s(4, 8) === 'ftyp') {
    const brand = s(8, 12);
    return /^M4A|^M4B/.test(brand) ? 'm4a' : 'mp4';
  }
  return null;
}

const rid = (n: number) => {
  let out = '';
  while (out.length < n) out += crypto.randomBytes(n).toString('base64url').replace(/[^a-z0-9]/g, '');
  return out.slice(0, n);
};
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '');
const line = (v: unknown, max: number) => text(v, max).replace(/\s+/g, ' ');
const hex = (v: unknown, fallback: string) => (typeof v === 'string' && HEX_RE.test(v) ? v.toLowerCase() : fallback);

export function mediaUrl(file: string) {
  return `/jeopardy-media/${file}`;
}
export function mediaRef(file: string | null | undefined): JMedia | null {
  if (!file) return null;
  const t = MEDIA_TYPES[file.split('.').pop()!];
  return t ? { id: file, kind: t.kind, url: mediaUrl(file) } : null;
}

export class JeopardyBoards {
  private boards = new Map<string, JBoard>();
  private media = new Map<string, Buffer>();
  private mediaByHash = new Map<string, string>();
  /** Uploadzeit (nur im Speicher): frisch hochgeladene, noch nicht gespeicherte Medien werden nicht aufgeräumt. */
  private uploadedAt = new Map<string, number>();
  private results: JResultRecord[] = [];
  /** Geänderte Namen, Beschreibungen und Bilder der Items. */
  private itemOverrides: Record<string, ItemOverride> = {};
  readonly ready: Promise<void>;
  loadError: string | null = null;
  now: () => number = () => Date.now();

  constructor(private store: Store) {
    this.ready = store
      .loadAll('jeopardy/')
      .then((files) => {
        for (const [p, buf] of files) {
          const board = /^jeopardy\/boards\/([a-z0-9]+)\.json$/.exec(p);
          const media = /^jeopardy\/media\/([^/]+)$/.exec(p);
          const result = /^jeopardy\/results\/([a-z0-9]+)\.json$/.exec(p);
          try {
            if (board) {
              const b = JSON.parse(buf.toString('utf8')) as JBoard;
              if (b && BOARD_ID_RE.test(b.id)) this.boards.set(b.id, this.normalize(b, b.id, b.createdAt, true));
            } else if (media && MEDIA_FILE_RE.test(media[1])) {
              this.media.set(media[1], buf);
              this.mediaByHash.set(sha(buf), media[1]);
            } else if (p === ITEMS_PATH) {
              const raw = JSON.parse(buf.toString('utf8')) as Record<string, ItemOverride>;
              for (const [id, ov] of Object.entries(raw ?? {})) if (isItemId(id) && ov && typeof ov === 'object') this.itemOverrides[id] = ov;
            } else if (result) {
              this.results.push(JSON.parse(buf.toString('utf8')) as JResultRecord);
            }
          } catch {
            console.warn(`[jeopardy] ${p} ist kein gültiges JSON`);
          }
        }
        // Medien zuerst, damit Boards ihre Verweise behalten: Boards nach dem Laden nochmals prüfen
        for (const [id, b] of this.boards) this.boards.set(id, this.normalize(b, id, b.createdAt));
        this.results.sort((a, b) => b.endedAt - a.endedAt);
        console.log(`[jeopardy] ${this.boards.size} Boards, ${this.media.size} Medien geladen (${store.kind})`);
      })
      .catch((e: Error) => {
        this.loadError = e.message;
        console.error('[jeopardy] Laden fehlgeschlagen:', e.message);
      });
  }

  get storageKind() {
    return this.store.kind;
  }

  private guard() {
    if (this.loadError) throw new UserError('Die gespeicherten Boards konnten nicht geladen werden. Speichern ist gesperrt, damit nichts überschrieben wird.');
  }

  // ---------- Lesen ----------

  list(): JBoardSummary[] {
    return [...this.boards.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((b) => {
        const problems = boardProblems(b);
        return {
          id: b.id,
          title: b.title,
          categories: b.categories.length,
          rows: Math.max(0, ...b.categories.map((c) => c.questions.length)),
          complete: problems.length === 0,
          missing: problems.length,
          updatedAt: b.updatedAt,
          design: b.design,
          categoryTitles: b.categories.map((c) => c.title),
          items: boardItems(b),
        };
      });
  }

  get(id: string): JBoard | null {
    const b = this.boards.get(id);
    return b ? structuredClone(b) : null;
  }

  recentResults(limit = 12): JResultRecord[] {
    return this.results.slice(0, limit);
  }

  mediaFile(file: string): { buf: Buffer; mime: string } | null {
    if (!MEDIA_FILE_RE.test(file)) return null;
    const buf = this.media.get(file);
    return buf ? { buf, mime: MEDIA_TYPES[file.split('.').pop()!].mime } : null;
  }

  // ---------- Items ----------

  /** Item mit Name, Beschreibung und Bild (inkl. Änderungen von der Board-Seite). */
  item(id: string): PublicItem | null {
    return resolveItem(id, this.itemOverrides[id], mediaUrl);
  }

  /** Alle 10 Items für die Bearbeitung: Anzeige plus gespeicherte Bild-ID. */
  itemList(): (PublicItem & { imageId: string | null; changed: boolean })[] {
    return ITEM_DEFS.map((d) => ({ ...this.item(d.id)!, imageId: this.itemOverrides[d.id]?.image ?? null, changed: !!this.itemOverrides[d.id] }));
  }

  /** Nur Name, Beschreibung und Bild sind änderbar. Leere Felder = Standard aus dem Code. */
  async saveItem(id: string, input: unknown) {
    await this.ready;
    this.guard();
    if (!isItemId(id)) throw new UserError('Dieses Item gibt es nicht.');
    const r = (input && typeof input === 'object' ? input : {}) as ItemOverride;
    const ov: ItemOverride = {};
    const name = line(r.name, ITEM_LIMITS.maxName);
    const description = text(r.description, ITEM_LIMITS.maxDescription);
    if (name) ov.name = name;
    if (description) ov.description = description;
    if (typeof r.image === 'string' && MEDIA_FILE_RE.test(r.image) && MEDIA_TYPES[r.image.split('.').pop()!].kind === 'image' && this.media.has(r.image)) ov.image = r.image;
    const next = { ...this.itemOverrides };
    if (Object.keys(ov).length) next[id] = ov;
    else delete next[id];
    const changes: Change[] = [{ path: ITEMS_PATH, content: Buffer.from(JSON.stringify(next, null, 2) + '\n') }];
    const prev = this.itemOverrides;
    this.itemOverrides = next;
    changes.push(...this.orphanedMedia(this.boards));
    try {
      await this.store.commit(changes, `Jeopardy: Item "${name || id}" geändert`);
    } catch (e) {
      this.itemOverrides = prev;
      throw e;
    }
    this.applyMediaChanges(changes);
    return this.itemList();
  }

  // ---------- Schreiben ----------

  async uploadMedia(buf: Buffer): Promise<JMedia> {
    await this.ready;
    this.guard();
    const ext = sniffMedia(buf);
    if (!ext) throw new UserError('Dieses Dateiformat wird nicht unterstützt. Erlaubt sind PNG, JPG, WebP, GIF, MP3, OGG, WAV, M4A, MP4 und WebM.');
    const kind = MEDIA_TYPES[ext].kind;
    const max = kind === 'image' ? J_LIMITS.maxImageBytes : kind === 'audio' ? J_LIMITS.maxAudioBytes : J_LIMITS.maxVideoBytes;
    if (buf.length > max) throw new UserError(`Die Datei ist zu groß. ${kind === 'image' ? 'Bilder' : kind === 'audio' ? 'Töne' : 'Videos'} dürfen höchstens ${Math.round(max / 1_000_000)} MB haben.`);
    const h = sha(buf);
    const existing = this.mediaByHash.get(h);
    if (existing && this.media.has(existing)) {
      this.uploadedAt.set(existing, this.now());
      return mediaRef(existing)!;
    }
    const file = `${rid(16)}.${ext}`;
    await this.store.commit([{ path: `jeopardy/media/${file}`, content: buf }], `Jeopardy: Medium hochgeladen`);
    this.media.set(file, buf);
    this.mediaByHash.set(h, file);
    this.uploadedAt.set(file, this.now());
    return mediaRef(file)!;
  }

  async save(input: unknown, id?: string): Promise<JBoard> {
    await this.ready;
    this.guard();
    if (id !== undefined && !this.boards.has(id)) throw new UserError('Dieses Board gibt es nicht mehr. Bitte die Liste neu laden.');
    if (id === undefined && this.boards.size >= J_LIMITS.maxBoards) throw new UserError(`Höchstens ${J_LIMITS.maxBoards} Boards.`);
    const old = id ? this.boards.get(id) : undefined;
    const boardId = id ?? rid(12);
    const board = this.normalize(input, boardId, old?.createdAt ?? this.now());
    board.updatedAt = this.now();
    const changes: Change[] = [{ path: `jeopardy/boards/${boardId}.json`, content: Buffer.from(JSON.stringify(board, null, 2) + '\n') }];
    const next = new Map(this.boards).set(boardId, board);
    changes.push(...this.orphanedMedia(next));
    await this.store.commit(changes, `Jeopardy: Board "${board.title || 'Ohne Titel'}" ${old ? 'aktualisiert' : 'angelegt'}`);
    this.boards = next;
    this.applyMediaChanges(changes);
    return structuredClone(board);
  }

  async duplicate(id: string): Promise<JBoard> {
    const b = this.boards.get(id);
    if (!b) throw new UserError('Dieses Board gibt es nicht.');
    const copy = structuredClone(b);
    copy.title = `${b.title} (Kopie)`.slice(0, J_LIMITS.maxTitle);
    // Neue IDs, damit Kopie und Original unabhängig sind
    for (const c of copy.categories) {
      c.id = rid(10);
      for (const q of c.questions) q.id = rid(10);
    }
    return this.save(copy);
  }

  async remove(id: string): Promise<void> {
    await this.ready;
    this.guard();
    const b = this.boards.get(id);
    if (!b) throw new UserError('Dieses Board gibt es nicht.');
    const next = new Map(this.boards);
    next.delete(id);
    const changes: Change[] = [{ path: `jeopardy/boards/${id}.json`, content: null }, ...this.orphanedMedia(next)];
    await this.store.commit(changes, `Jeopardy: Board "${b.title}" gelöscht`);
    this.boards = next;
    this.applyMediaChanges(changes);
  }

  async saveResult(r: Omit<JResultRecord, 'id'>): Promise<JResultRecord> {
    const rec: JResultRecord = { ...r, id: rid(12) };
    this.results.unshift(rec);
    this.results = this.results.slice(0, 200);
    try {
      await this.ready;
      if (!this.loadError) await this.store.commit([{ path: `jeopardy/results/${rec.id}.json`, content: Buffer.from(JSON.stringify(rec, null, 2) + '\n') }], `Jeopardy: Ergebnis "${r.boardTitle}"`);
    } catch (e) {
      console.error('[jeopardy] Ergebnis konnte nicht gespeichert werden:', (e as Error).message);
    }
    return rec;
  }

  /** Medien, die kein Board mehr nutzt und die nicht gerade erst hochgeladen wurden (6 h Schonfrist). */
  private orphanedMedia(boards: Map<string, JBoard>): Change[] {
    const used = new Set<string>();
    for (const ov of Object.values(this.itemOverrides)) if (ov.image) used.add(ov.image);
    for (const b of boards.values())
      for (const c of b.categories) {
        if (c.image) used.add(c.image);
        for (const q of c.questions) for (const m of [q.image, q.video, q.audio]) if (m) used.add(m);
      }
    const out: Change[] = [];
    for (const file of this.media.keys()) {
      if (used.has(file)) continue;
      const at = this.uploadedAt.get(file);
      if (at && this.now() - at < 6 * 3600_000) continue;
      out.push({ path: `jeopardy/media/${file}`, content: null });
    }
    return out;
  }

  private applyMediaChanges(changes: Change[]) {
    for (const c of changes) {
      const m = /^jeopardy\/media\/(.+)$/.exec(c.path);
      if (!m || c.content) continue;
      const buf = this.media.get(m[1]);
      if (buf) this.mediaByHash.delete(sha(buf));
      this.media.delete(m[1]);
      this.uploadedAt.delete(m[1]);
    }
  }

  /**
   * Prüft und bereinigt ein Board aus dem Editor. Unvollständige Boards dürfen gespeichert werden (Entwurf),
   * starten lassen sie sich erst, wenn boardProblems() leer ist.
   * lenient: beim Laden Medienverweise noch nicht prüfen (Medien sind evtl. noch nicht geladen).
   */
  normalize(raw: unknown, id: string, createdAt: number, lenient = false): JBoard {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<JBoard>;
    const title = line(r.title, J_LIMITS.maxTitle);
    const media = (v: unknown, kind: MediaKind): string | null => {
      if (typeof v !== 'string' || !MEDIA_FILE_RE.test(v)) return null;
      if (MEDIA_TYPES[v.split('.').pop()!].kind !== kind) return null;
      return lenient || this.media.has(v) ? v : null;
    };
    const cats = Array.isArray(r.categories) ? r.categories : [];
    if (cats.length > J_LIMITS.maxCategories) throw new UserError(`Höchstens ${J_LIMITS.maxCategories} Kategorien.`);
    const ids = new Set<string>();
    const uniq = (v: unknown) => {
      let s = typeof v === 'string' && ITEM_ID_RE.test(v) && !ids.has(v) ? v : rid(10);
      while (ids.has(s)) s = rid(10);
      ids.add(s);
      return s;
    };
    const categories: JCategory[] = cats.map((c, ci) => {
      const qs = Array.isArray(c?.questions) ? c.questions : [];
      if (qs.length > J_LIMITS.maxRows) throw new UserError(`Höchstens ${J_LIMITS.maxRows} Fragen pro Kategorie.`);
      return {
        id: uniq(c?.id),
        title: line(c?.title, J_LIMITS.maxCategoryTitle),
        color: typeof c?.color === 'string' && HEX_RE.test(c.color) ? c.color.toLowerCase() : null,
        image: media(c?.image, 'image'),
        questions: qs.map((q, ri): JQuestion => {
          const value = Number(q?.value);
          const out: JQuestion = {
            id: uniq(q?.id),
            value: Number.isInteger(value) ? Math.max(0, Math.min(J_LIMITS.maxValue, value)) : DEFAULT_VALUES[ri] ?? (ri + 1) * 100,
            question: text(q?.question, J_LIMITS.maxQuestion),
            answer: line(q?.answer, J_LIMITS.maxAnswer),
            alt: (Array.isArray(q?.alt) ? q.alt : []).map((a) => line(a, J_LIMITS.maxAnswer)).filter(Boolean).slice(0, J_LIMITS.maxAlt),
            image: media(q?.image, 'image'),
            video: media(q?.video, 'video'),
            audio: media(q?.audio, 'audio'),
          };
          const ex = text(q?.explanation, J_LIMITS.maxExtra);
          const hint = text(q?.hint, J_LIMITS.maxExtra);
          const src = line(q?.source, J_LIMITS.maxExtra);
          if (ex) out.explanation = ex;
          if (hint) out.hint = hint;
          if (src) out.source = src;
          out.item = isItemId(q?.item) ? q.item : null;
          const luma = text(q?.lumaTip, J_LIMITS.maxExtra);
          if (luma) out.lumaTip = luma;
          const clue = normalizeClue(q?.clue, out.image ?? null);
          if (clue) out.clue = clue;
          void ci;
          return out;
        }),
      };
    });
    // Items: jedes höchstens einmal pro Board, höchstens 5 (Board und Doppelte-Punkte-Board zusammen ebenso)
    const seen = new Set<string>();
    for (const c of categories)
      for (const q of c.questions) {
        if (!q.item) continue;
        if (seen.has(q.item)) {
          if (!lenient) throw new UserError(`Ein Item liegt auf mehreren Feldern. Jedes Item darf pro Board nur einmal vorkommen.`);
          q.item = null;
        } else seen.add(q.item);
      }
    if (seen.size > ITEMS_PER_GAME && !lenient) throw new UserError(`Höchstens ${ITEMS_PER_GAME} Items pro Board.`);
    return { id, title, design: normalizeDesign(r.design), categories, createdAt: Number.isFinite(createdAt) ? createdAt : this.now(), updatedAt: Number(r.updatedAt) || this.now() };
  }
}

const LEVEL_RE = /^data:image\/(webp|png);base64,[A-Za-z0-9+/]+=*$/;

/** Auf eine Nachkommastelle, damit Regler und Server denselben Wert vergleichen. Boards ohne Angabe: Standard. */
function clueSharp(v: unknown) {
  const n = Math.round(Number(v) * 10) / 10;
  return Number(v) > 0 ? Math.max(CLUE_SHARP.min, Math.min(CLUE_SHARP.max, n)) : CLUE_SHARP.std;
}

function normalizeClue(raw: unknown, image: string | null): JClue | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<JClue>;
  if (r.kind !== 'words' && r.kind !== 'pixel') return null;
  const words = Array.isArray(r.words) ? r.words : [];
  const lv = Array.isArray(r.levels) ? r.levels : [];
  // Pixelstufen gelten nur für das Bild und die Schärfe, mit denen sie berechnet wurden
  const sharp = clueSharp(r.sharp);
  const ok = !!image && r.levelsOf === image && clueSharp(r.levelsSharp) === sharp && lv.length === CLUE_STEPS.length && lv.every((l) => typeof l === 'string' && l.length <= CLUE_MAX_LEVEL && LEVEL_RE.test(l));
  const ratio = Number(r.ratio);
  return {
    kind: r.kind,
    words: CLUE_STEPS.map((_, i) => line(words[i], CLUE_MAX_WORD)),
    levels: ok ? lv : [],
    levelsOf: ok ? image : null,
    sharp,
    levelsSharp: sharp,
    ratio: Number.isFinite(ratio) && ratio > 0 ? Math.max(0.1, Math.min(10, ratio)) : 1,
    seconds: CLUE_SECONDS.includes(Number(r.seconds)) ? Number(r.seconds) : CLUE_DEFAULT_SECONDS,
  };
}

export function normalizeDesign(raw: unknown): JDesign {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<JDesign>;
  const base = J_PRESETS.find((p) => p.preset === d.preset) ?? DEFAULT_DESIGN;
  return {
    preset: typeof d.preset === 'string' && (J_PRESETS.some((p) => p.preset === d.preset) || d.preset === 'eigen') ? d.preset : DEFAULT_DESIGN.preset,
    background: hex(d.background, base.background),
    category: hex(d.category, base.category),
    tile: hex(d.tile, base.tile),
    text: hex(d.text, base.text),
    value: hex(d.value, base.value),
    border: hex(d.border, base.border),
    accent: hex(d.accent, base.accent),
  };
}

function sha(buf: Buffer) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
