import type { Category, CategorySummary } from '../types';
import { mk8dx } from './mk8dx';
import { mkworld } from './mkworld';
import { smash } from './smash';
import { powerups } from './powerups';
import { zelda } from './zelda';
import { switchtop20 } from './switchtop20';
import { consoles } from './consoles';

export const CATEGORIES: Category[] = [mk8dx, mkworld, smash, powerups, zelda, switchtop20, consoles];

export const CATEGORY_MAP: Record<string, Category> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export function categorySummaries(): CategorySummary[] {
  return CATEGORIES.map((c) => ({ id: c.id, title: c.title, count: c.fields.length }));
}

export function imageUrl(cat: Category, fieldId: string): string {
  return `${cat.assetDir}/${fieldId}.png`;
}
