/** Wählbare Spielerfarben (8, aufeinander abgestimmt, bewusst ohne Lila). */
export const PLAYER_COLORS = [
  { id: 0, name: 'Rot', hex: '#e4312b', ink: '#fff' },
  { id: 1, name: 'Orange', hex: '#f0801e', ink: '#fff' },
  { id: 2, name: 'Gelb', hex: '#f5c21b', ink: '#2a1d00' },
  { id: 3, name: 'Grün', hex: '#2fae57', ink: '#fff' },
  { id: 4, name: 'Türkis', hex: '#15a597', ink: '#fff' },
  { id: 5, name: 'Himmelblau', hex: '#3a9fe6', ink: '#fff' },
  { id: 6, name: 'Blau', hex: '#2c5fd4', ink: '#fff' },
  { id: 7, name: 'Pink', hex: '#e5528f', ink: '#fff' },
] as const;

export const NO_COLOR = { hex: '#34507f', ink: '#fff' };

export function colorFor(id: number | null | undefined) {
  return id != null && PLAYER_COLORS[id] ? PLAYER_COLORS[id] : NO_COLOR;
}
