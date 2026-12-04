/** Vereinfacht Text für die Suche: Kleinschreibung, ohne Akzente/Sonderzeichen. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]/g, '');
}

export interface Searchable { id: string; name: string; alt?: string[] }

/** Sortiert Treffer: exakte Treffer zuerst, dann Präfix, dann enthält. */
export function searchFields<T extends Searchable>(fields: T[], query: string): T[] {
  const q = normalize(query);
  if (!q) return fields;
  const scored: { f: T; score: number }[] = [];
  for (const f of fields) {
    const names = [f.name, ...(f.alt ?? [])].map(normalize);
    let score = 0;
    for (const n of names) {
      if (n === q) score = Math.max(score, 3);
      else if (n.startsWith(q)) score = Math.max(score, 2);
      else if (n.includes(q)) score = Math.max(score, 1);
    }
    if (score) scored.push({ f, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.f);
}
