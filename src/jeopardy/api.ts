import { useCallback, useState } from 'react';
import type { JBoard, JBoardSummary, JMedia, JResultRecord } from '../../shared/jeopardy';
import type { PublicItem } from '../../shared/items';

export type AdminItem = PublicItem & { imageId: string | null; changed: boolean };

/** Derselbe Schlüssel wie auf der Admin-Seite: wer ihn dort schon eingegeben hat, muss ihn hier nicht erneut eingeben. */
const KEY_STORE = 'lh:adminKey';

export function useAdminKey(): [string, (k: string) => void] {
  const [key, setKeyState] = useState(() => localStorage.getItem(KEY_STORE) ?? '');
  const setKey = useCallback((k: string) => {
    if (k) localStorage.setItem(KEY_STORE, k);
    else localStorage.removeItem(KEY_STORE);
    setKeyState(k);
  }, []);
  return [key, setKey];
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(key: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/jeopardy${path}`, {
    ...init,
    headers: { 'X-Admin-Key': key, ...(init?.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((body as { error?: string }).error ?? `Fehler ${res.status}`, res.status);
  return body as T;
}

export interface BoardList {
  storage: 'github' | 'local';
  loadError: string | null;
  boards: JBoardSummary[];
  results: JResultRecord[];
}

export const jApi = {
  list: (key: string) => call<BoardList>(key, '/boards'),
  get: (key: string, id: string) => call<JBoard>(key, `/boards/${encodeURIComponent(id)}`),
  create: (key: string, b: Partial<JBoard>) => call<JBoard>(key, '/boards', { method: 'POST', body: JSON.stringify(b) }),
  update: (key: string, id: string, b: Partial<JBoard>) => call<JBoard>(key, `/boards/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(b) }),
  duplicate: (key: string, id: string) => call<JBoard>(key, `/boards/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  remove: (key: string, id: string) => call<{ ok: true }>(key, `/boards/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  items: (key: string) => call<{ items: AdminItem[] }>(key, '/items'),
  saveItem: (key: string, id: string, v: { name: string; description: string; image: string | null }) => call<{ items: AdminItem[] }>(key, `/items/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(v) }),
  upload: (key: string, file: Blob) => call<JMedia>(key, '/media', { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' } }),
};

export function mediaUrl(id: string | null | undefined) {
  return id ? `/jeopardy-media/${id}` : null;
}

export function mediaKind(id: string | null | undefined): 'image' | 'audio' | 'video' | null {
  if (!id) return null;
  const ext = id.split('.').pop();
  if (ext && ['png', 'jpg', 'webp', 'gif'].includes(ext)) return 'image';
  if (ext && ['mp3', 'ogg', 'wav', 'm4a'].includes(ext)) return 'audio';
  if (ext && ['mp4', 'webm'].includes(ext)) return 'video';
  return null;
}
