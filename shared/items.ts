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

/** Worauf ein Item zielt: anderen Spieler, ein Feld oder nichts. */
export type ItemTarget = 'player' | 'field' | null;

export interface ItemDefFull extends ItemDef {
  target: ItemTarget;
  /** Sound beim Einsetzen (Datei public/sounds/item-<name>.mp3) oder null. */
  sound: string | null;
}

/**
 * Die 10 Items von Nick und Naives (16.12.2026). Jedes Item wirkt genau einmal und ist danach weg.
 * IDs bitte nie ändern, sie stehen in gespeicherten Boards.
 */
export const ITEM_DEFS: ItemDefFull[] = [
  {
    id: 'bowser',
    name: 'Bowser-Feld',
    description: 'Die nächste Frage, die der gewählte Spieler aussucht, bringt nur halbe Punkte. Der Abzug bei Falsch bleibt normal.',
    usage: 'Jederzeit einsetzbar. Wähle danach einen anderen Spieler aus.',
    image: '/items/bowser.webp',
    target: 'player',
    sound: null,
  },
  {
    id: 'oneup',
    name: '1-UP',
    description: 'Eine zweite Chance: Ist die erste Antwort falsch, darfst du es noch einmal versuchen.',
    usage: 'Nur in deinem Zug, wenn deine Frage offen ist und bevor du antwortest.',
    image: '/items/oneup.webp',
    target: null,
    sound: 'oneup',
  },
  {
    id: 'cherry',
    name: 'Doppelkirsche',
    description: 'Deine nächste Frage bringt doppelte Punkte, wenn du richtig liegst. Falsch kostet ganz normal die Hälfte.',
    usage: 'Nur wenn du am Zug bist und noch kein Feld gewählt hast.',
    image: '/items/cherry.webp',
    target: null,
    sound: 'cherry',
  },
  {
    id: 'chomp',
    name: 'Kettenhund',
    description: 'Der gewählte Spieler darf in seinem nächsten Zug kein Feld wählen: Der Kettenhund schnappt sich eine zufällige Frage.',
    usage: 'Jederzeit einsetzbar. Wähle danach einen anderen Spieler aus.',
    image: '/items/chomp.webp',
    target: 'player',
    sound: null,
  },
  {
    id: 'lens',
    name: 'Auge der Wahrheit',
    description: 'Du darfst dir eine Frage vorab ansehen und dann entscheiden, ob du sie nimmst.',
    usage: 'Nur wenn du am Zug bist. Sag dem Host, welches Feld du sehen willst.',
    image: '/items/lens.webp',
    target: null,
    sound: null,
  },
  {
    id: 'lightning',
    name: 'Blitz',
    description: 'Trifft jeden, auch dich: Falsche Antworten kosten doppelt, auch beim Klauen. Wer getroffen ist, kann keine Items nutzen und ist kein Ziel, bis er seine eigene Frage beantwortet hat.',
    usage: 'Jederzeit, außer wenn gerade eine Frage offen ist.',
    image: '/items/lightning.webp',
    target: null,
    sound: null,
  },
  {
    id: 'boo',
    name: 'Boo-Hoo',
    description: 'Gib deine offene Frage an einen anderen Spieler weiter. Er bekommt die Punkte oder den Abzug, du darfst nicht mitklauen. Geht nicht auf einer Tintenmine.',
    usage: 'Wenn deine Frage offen ist und bevor du antwortest. Wähle danach einen Spieler aus.',
    image: '/items/boo.webp',
    target: 'player',
    sound: 'boo',
  },
  {
    id: 'luma',
    name: 'Luma',
    description: 'Für alle: Felder mit Tipp werden auf dem Brett markiert und zeigen ihren Tipp, sobald sie offen sind.',
    usage: 'Jederzeit, außer wenn gerade eine Frage offen ist.',
    image: '/items/luma.webp',
    target: null,
    sound: 'luma',
  },
  {
    id: 'star',
    name: 'Superstern',
    description: 'Bei deiner nächsten Frage gibt es keinen Abzug, wenn du falsch liegst.',
    usage: 'Nur wenn du am Zug bist und noch kein Feld gewählt hast.',
    image: '/items/star.webp',
    target: null,
    sound: null,
  },
  {
    id: 'ink',
    name: 'Tintenmine',
    description: 'Leg eine Mine auf ein Feld: Wer es wählt, hat nur 10 Sekunden für die Antwort. Auf einem Countdown-Feld läuft der ganze Balken in 10 Sekunden ab.',
    usage: 'Wenn keine Frage offen ist. Klick danach das Feld an.',
    image: '/items/ink.webp',
    target: 'field',
    sound: null,
  },
];

/** Sekunden bei der Tintenmine. */
export const INK_SECONDS = 10;
/** Timer-Stufen für den Host. */
export const TIMER_OPTIONS = [5, 10, 15, 20];

export const itemDef = (id: string) => ITEM_DEFS.find((d) => d.id === id);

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
  target: ItemTarget;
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
    target: d.target,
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
