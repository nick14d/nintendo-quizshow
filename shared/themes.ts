/** Farbschemata der Bühne (siehe src/styles/stage.css, data-theme). Eigene Kategorien wählen eines davon. */
export const THEMES: { id: string; label: string; swatch: string }[] = [
  { id: 'default', label: 'Standard (Rot/Blau)', swatch: '#e4312b' },
  { id: 'mkworld', label: 'Himmelblau', swatch: '#2a8fd8' },
  { id: 'zelda', label: 'Waldgrün & Gold', swatch: '#2f7d46' },
  { id: 'powerups', label: 'Grün & ?-Block-Gold', swatch: '#c48a1c' },
  { id: 'smash', label: 'Feuerorange', swatch: '#e0601a' },
  { id: 'switchtop20', label: 'Switch-Rot', swatch: '#e60012' },
  { id: 'mk8dx', label: 'Asphalt', swatch: '#272c35' },
  { id: 'consoles', label: 'Retro-Grau', swatch: '#9aa1ab' },
];

export const THEME_IDS = new Set(THEMES.map((t) => t.id));
