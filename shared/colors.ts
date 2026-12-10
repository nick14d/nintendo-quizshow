/** Wählbare Spielerfarben: erste Reihe die bisherigen 8, zweite Reihe 8 weitere (seit 10.12.2026, Nick-Wunsch inkl. Violett/Lila). IDs nie umsortieren. */
export const PLAYER_COLORS = [
  { id: 0, name: 'Rot', hex: '#e4312b', ink: '#fff' },
  { id: 1, name: 'Orange', hex: '#f0801e', ink: '#fff' },
  { id: 2, name: 'Gelb', hex: '#f5c21b', ink: '#2a1d00' },
  { id: 3, name: 'Grün', hex: '#2fae57', ink: '#fff' },
  { id: 4, name: 'Türkis', hex: '#15a597', ink: '#fff' },
  { id: 5, name: 'Himmelblau', hex: '#3a9fe6', ink: '#fff' },
  { id: 6, name: 'Blau', hex: '#2c5fd4', ink: '#fff' },
  { id: 7, name: 'Pink', hex: '#e5528f', ink: '#fff' },
  { id: 8, name: 'Violett', hex: '#7b4fd6', ink: '#fff' },
  { id: 9, name: 'Lila', hex: '#b25ed1', ink: '#fff' },
  { id: 10, name: 'Weinrot', hex: '#9e2846', ink: '#fff' },
  { id: 11, name: 'Koralle', hex: '#ff7a66', ink: '#2a0d08' },
  { id: 12, name: 'Braun', hex: '#8c5a34', ink: '#fff' },
  { id: 13, name: 'Limette', hex: '#94c83d', ink: '#1a2a05' },
  { id: 14, name: 'Mint', hex: '#5ed6b4', ink: '#06261d' },
  { id: 15, name: 'Silber', hex: '#a3afc4', ink: '#141c2b' },
] as const;

/** Anzahl Farben pro Reihe in der Farbauswahl. */
export const COLORS_PER_ROW = 8;

export const NO_COLOR = { hex: '#34507f', ink: '#fff' };

export function colorFor(id: number | null | undefined) {
  return id != null && PLAYER_COLORS[id] ? PLAYER_COLORS[id] : NO_COLOR;
}
