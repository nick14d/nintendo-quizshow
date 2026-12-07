import type { Category } from '../types';
import { fields } from './util';

// Nintendo-Konsolen (Heim, Handheld, Hybrid, dedizierte Geräte). Revisionen wie DS Lite, 3DS XL, Switch Lite
// oder Switch OLED zählen zur jeweiligen Konsole (Alternativen für den Host).
export const consoles: Category = {
  id: 'consoles',
  title: 'Nintendo-Konsolen',
  assetDir: '/assets/consoles',
  source: 'Nintendo Fandom "List of best-selling consoles" / Wikipedia "List of best-selling game consoles" (Dezember 2026)',
  fields: fields([
    ['color-tv-game', 'Color TV-Game'],
    ['game-and-watch', 'Game & Watch'],
    ['nes', 'NES', 'Famicom', 'Nintendo Entertainment System'],
    ['game-boy', 'Game Boy', 'Game Boy Pocket', 'Game Boy Light'],
    ['snes', 'Super Nintendo', 'SNES', 'Super Famicom'],
    ['virtual-boy', 'Virtual Boy'],
    ['nintendo-64', 'Nintendo 64', 'N64'],
    ['game-boy-color', 'Game Boy Color', 'GBC'],
    ['pokemon-mini', 'Pokémon mini'],
    ['game-boy-advance', 'Game Boy Advance', 'GBA', 'Game Boy Advance SP', 'Game Boy Micro'],
    ['gamecube', 'GameCube', 'Nintendo GameCube'],
    ['nintendo-ds', 'Nintendo DS', 'DS Lite', 'DSi'],
    ['wii', 'Wii', 'Wii mini'],
    ['nintendo-3ds', 'Nintendo 3DS', '3DS XL', '2DS', 'New 3DS'],
    ['wii-u', 'Wii U'],
    ['nes-classic', 'NES Classic Mini', 'NES Mini', 'NES Classic Edition'],
    ['switch', 'Nintendo Switch', 'Switch Lite', 'Switch OLED'],
    ['snes-classic', 'SNES Classic Mini', 'SNES Mini', 'Super Nintendo Classic Mini'],
    ['switch-2', 'Nintendo Switch 2'],
  ]),
};
