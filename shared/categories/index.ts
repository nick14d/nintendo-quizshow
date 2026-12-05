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

export function allCategories(): Category[] {
  return [...CATEGORIES, ...custom];
}

/** Kategorie, die neu eingeplant werden darf. */
export function isSelectableCategory(id: string): boolean {
  return !!(BUILTIN_MAP[id] ?? customMap[id]);
}

export function getCategory(id: string): Category | undefined {
  return BUILTIN_MAP[id] ?? customMap[id] ?? retired[id];
}

export function categorySummaries(): CategorySummary[] {
  return allCategories().map((c) => ({ id: c.id, title: c.title, count: c.fields.length, ...(c.custom ? { custom: true } : {}) }));
}

export function imageUrl(cat: Category, fieldId: string): string | undefined {
  if (cat.images) return cat.images[fieldId];
  return `${cat.assetDir}/${fieldId}.png`;
}
