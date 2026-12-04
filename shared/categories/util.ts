import type { QuizField } from '../types';

/** Kurzschreibweise: [id, name, ...alternativen] */
export type FieldTuple = [string, string, ...string[]];

export function fields(list: FieldTuple[]): QuizField[] {
  return list.map(([id, name, ...alt]) => ({ id, name, alt: alt.length ? alt : undefined }));
}
