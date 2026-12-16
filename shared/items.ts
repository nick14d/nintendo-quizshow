// Jeopardy-Items: feste Liste im Code. Die Wirkung steht nur hier im Code und ist nicht bearbeitbar.
// Auf der Board-Seite lassen sich pro Item nur Name, Beschreibung und Bild ändern (gespeichert als Überschreibung).

export const ITEMS_PER_GAME = 5;

export const ITEM_LIMITS = { maxName: 40, maxDescription: 240 };

export interface ItemDef {
  id: string;
  /** Standardname (falls nicht überschrieben). */
  name: string;
  /** Was das Item macht, sehen alle (Dropdown-Menü). */
  description: string;
  /** Kurz, wie man es benutzt (Tooltip am eigenen Itemslot). Fest im Code. */
  usage: string;
  /** Standardbild unter /items/ (öffentlich). */
  image: string | null;
}

/**
 * Die 10 Items. PLATZHALTER: Namen, Texte, Bilder und Wirkung kommen von Nick und Naives.
 * IDs bitte nie ändern, sie stehen in gespeicherten Boards.
 */
export const ITEM_DEFS: ItemDef[] = Array.from({ length: 10 }, (_, i) => ({
  id: `item${i + 1}`,
  name: `Item ${i + 1}`,
  description: 'Wirkung folgt.',
  usage: 'Benutzung folgt.',
  image: null,
}));

export const ITEM_IDS = new Set(ITEM_DEFS.map((d) => d.id));
export const isItemId = (v: unknown): v is string => typeof v === 'string' && ITEM_IDS.has(v);

/** Gespeicherte Änderung eines Items (nur Name, Beschreibung, Bild). */
export interface ItemOverride {
  name?: string;
  description?: string;
  /** Medien-ID eines hochgeladenen Bilds (Jeopardy-Medien). */
  image?: string | null;
}

/** Item, wie es Spieler und Stream sehen (Name, Beschreibung, Bild-URL, Benutzung). */
export interface PublicItem {
  id: string;
  name: string;
  description: string;
  usage: string;
  image: string | null;
}

/** Item mit Überschreibung zusammenführen. mediaUrl wandelt eine Medien-ID in eine URL. */
export function resolveItem(id: string, ov: ItemOverride | undefined, mediaUrl: (file: string) => string): PublicItem | null {
  const d = ITEM_DEFS.find((x) => x.id === id);
  if (!d) return null;
  return {
    id,
    name: ov?.name?.trim() || d.name,
    description: ov?.description?.trim() || d.description,
    usage: d.usage,
    image: ov?.image ? mediaUrl(ov.image) : d.image,
  };
}

/** Items eines Boards (Feld → Item-ID), in Board-Reihenfolge. */
export function boardItems(b: { categories: { questions: { item?: string | null }[] }[] }): string[] {
  const out: string[] = [];
  for (const c of b.categories) for (const q of c.questions) if (q.item) out.push(q.item);
  return out;
}

/** Prüft, ob zwei Boards zusammen ein gültiges Spiel ergeben (max. 5 Items, jedes nur einmal). */
export function itemProblem(items: string[]): string | null {
  if (items.length > ITEMS_PER_GAME) return `Zu viele Items: ${items.length}. Pro Spiel (Board und Doppelte-Punkte-Board zusammen) sind höchstens ${ITEMS_PER_GAME} erlaubt.`;
  const dup = items.find((x, i) => items.indexOf(x) !== i);
  if (dup) return `Das Item „${ITEM_DEFS.find((d) => d.id === dup)?.name ?? dup}“ ist doppelt vergeben. Jedes Item darf pro Spiel nur einmal vorkommen.`;
  return null;
}
