/**
 * Farbschemata der Bühne. Die festen Schemata stehen in src/styles/stage.css (data-theme),
 * alle übrigen werden aus Farbton/Sättigung berechnet und als CSS-Variablen direkt gesetzt.
 */
export interface ThemeDef {
  id: string;
  label: string;
  swatch: string;
  /** Berechnetes Schema: Farbton 0–360 und Sättigung 0–100. */
  hue?: number;
  sat?: number;
}

const FIXED: ThemeDef[] = [
  { id: 'default', label: 'Standard (Rot/Navy)', swatch: '#e4312b' },
  { id: 'mkworld', label: 'Mario Kart World (Himmelblau)', swatch: '#2a8fd8' },
  { id: 'zelda', label: 'Zelda (Waldgrün & Gold)', swatch: '#2f7d46' },
  { id: 'powerups', label: 'Power-ups (Grün & ?-Block-Gold)', swatch: '#c48a1c' },
  { id: 'smash', label: 'Smash (Feuerorange)', swatch: '#e0601a' },
  { id: 'switchtop20', label: 'Switch-Rot', swatch: '#e60012' },
  { id: 'mk8dx', label: 'Asphalt', swatch: '#272c35' },
  { id: 'consoles', label: 'Retro-Grau', swatch: '#9aa1ab' },
];

const GENERATED: [string, string, number, number][] = [
  ['rot', 'Rot', 2, 78],
  ['kirsche', 'Kirschrot', 350, 70],
  ['koralle', 'Koralle', 12, 82],
  ['orange', 'Orange', 26, 88],
  ['bernstein', 'Bernstein', 38, 90],
  ['gelb', 'Gelb', 48, 92],
  ['oliv', 'Oliv', 66, 45],
  ['limette', 'Limette', 84, 62],
  ['gruen', 'Grün', 125, 55],
  ['smaragd', 'Smaragd', 152, 62],
  ['tuerkis', 'Türkis', 172, 70],
  ['cyan', 'Cyan', 188, 78],
  ['himmel', 'Himmelblau', 202, 80],
  ['blau', 'Blau', 218, 75],
  ['koenigsblau', 'Königsblau', 230, 72],
  ['indigo', 'Indigo', 245, 58],
  ['violett', 'Violett', 262, 60],
  ['lila', 'Lila', 280, 55],
  ['magenta', 'Magenta', 305, 62],
  ['pink', 'Pink', 325, 75],
  ['rosa', 'Rosa', 340, 70],
  ['braun', 'Braun', 24, 38],
  ['sand', 'Sand', 40, 35],
  ['schiefer', 'Schiefer', 210, 18],
  ['petrol', 'Petrol', 190, 45],
  ['mint', 'Mint', 158, 45],
];

const hsl = (h: number, s: number, l: number) => `hsl(${h} ${Math.round(s)}% ${Math.round(l)}%)`;

export const THEMES: ThemeDef[] = [
  ...FIXED,
  ...GENERATED.map(([id, label, hue, sat]) => ({ id: `h-${id}`, label, hue, sat, swatch: hsl(hue, sat, 46) })),
];

export const THEME_IDS = new Set(THEMES.map((t) => t.id));
const BY_ID = new Map(THEMES.map((t) => [t.id, t]));

/** CSS-Variablen für berechnete Schemata (leer für feste Schemata aus stage.css). */
export function themeVars(id: string | null | undefined): Record<string, string> {
  const t = id ? BY_ID.get(id) : undefined;
  if (!t || t.hue == null) return {};
  const h = t.hue;
  const s = t.sat ?? 60;
  // Helle Farbtöne (Gelb, Limette) brauchen dunklere Bänder und dunkle Schrift darauf
  const light = h >= 40 && h <= 95 && s > 50;
  return {
    '--t-bg': hsl(h, s * 0.35, 7),
    '--t-surface': hsl(h, s * 0.32, 11),
    '--t-line': hsl(h, s * 0.3, 21),
    '--t-band': hsl(h, s, light ? 48 : 42),
    '--t-band-deep': hsl(h, s, light ? 32 : 27),
    '--t-band-ink': light ? hsl(h, 60, 12) : hsl(h, 70, 93),
    '--t-tile': hsl(h, s * 0.55, 25),
    '--t-tile-line': hsl(h, s * 0.55, 35),
    '--t-tile-deep': hsl(h, s * 0.55, 15),
    '--t-q': 'rgba(255,255,255,.5)',
  };
}
