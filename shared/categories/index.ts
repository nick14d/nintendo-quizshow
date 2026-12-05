import type { Category, CategorySummary } from '../types';
import { mk8dx } from './mk8dx';
import { mkworld } from './mkworld';
import { smash } from './smash';
import { powerups } from './powerups';
import { zelda } from './zelda';
import { switchtop20 } from './switchtop20';
import { consoles } from './consoles';

/** Fest eingebaute Kategorien. */
export const CATEGORIES: Category[] = [mk8dx, mkworld, smash, powerups, zelda, switchtop20, consoles];

const BUILTIN_MAP: Record<string, Category> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

/** Über die Admin-Seite angelegte Kategorien (vom Server gesetzt). */
let custom: Category[] = [];
let customMap: Record<string, Category> = {};
/** Gelöschte oder ersetzte eigene Kategorien bleiben für laufende Runden erhalten. */
const retired: Record<string, Category> = {};

export function setCustomCategories(list: Category[]) {
  for (const c of custom) retired[c.id] = c;
  custom = list;
  customMap = Object.fromEntries(list.map((c) => [c.id, c]));
}

/** Eingebaute Kategorien (ggf. auf der Admin-Seite überarbeitet), danach eigene. */
export function allCategories(): Category[] {
  return [...CATEGORIES.map((c) => customMap[c.id] ?? c), ...custom.filter((c) => !BUILTIN_MAP[c.id])];
}

export function isBuiltinCategory(id: string): boolean {
  return !!BUILTIN_MAP[id];
}

/** Kategorie, die neu eingeplant werden darf. */
export function isSelectableCategory(id: string): boolean {
  return !!(customMap[id] ?? BUILTIN_MAP[id]);
}

export function getCategory(id: string): Category | undefined {
  return customMap[id] ?? BUILTIN_MAP[id] ?? retired[id];
}

export function categorySummaries(): CategorySummary[] {
  return allCategories().map((c) => ({ id: c.id, title: c.title, count: c.fields.length, ...(c.custom && !BUILTIN_MAP[c.id] ? { custom: true } : {}) }));
}

export function imageUrl(cat: Category, fieldId: string): string | undefined {
  if (cat.images) return cat.images[fieldId];
  return `${cat.assetDir}/${fieldId}.png`;
}
