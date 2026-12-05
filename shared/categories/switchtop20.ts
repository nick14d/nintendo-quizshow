import type { Category } from '../types';
import { fields } from './util';

// Die 20 meistverkauften Spiele für Nintendo Switch (nicht Switch 2).
// Plätze 1–10: Nintendo IR, Stand 30.09.2026; Plätze 11–20: Wikipedia „List of best-selling Nintendo Switch video games“
// (letzte offizielle Zahlen, Stand Dezember 2026).
export const switchtop20: Category = {
  id: 'switchtop20',
  title: 'Top 20 – meistverkaufte Switch-Spiele',
  assetDir: '/assets/switchtop20',
  source:
    'Nintendo IR „Top Selling Title Sales Units“ (Stand 30.09.2026) und Wikipedia „List of best-selling Nintendo Switch video games“ (Dezember 2026)',
  fields: fields([
    ['mario-kart-8-deluxe', 'Mario Kart 8 Deluxe', 'MK8DX'],
    ['animal-crossing-new-horizons', 'Animal Crossing: New Horizons', 'ACNH'],
    ['smash-ultimate', 'Super Smash Bros. Ultimate', 'Smash Ultimate'],
    ['breath-of-the-wild', 'Zelda: Breath of the Wild', 'BotW'],
    ['super-mario-odyssey', 'Super Mario Odyssey'],
    ['pokemon-scarlet-violet', 'Pokémon Scarlet & Violet', 'Pokémon Karmesin & Purpur'],
    ['pokemon-sword-shield', 'Pokémon Sword & Shield', 'Pokémon Schwert & Schild'],
    ['tears-of-the-kingdom', 'Zelda: Tears of the Kingdom', 'TotK'],
    ['super-mario-party', 'Super Mario Party'],
    ['nsmbu-deluxe', 'New Super Mario Bros. U Deluxe', 'NSMBU Deluxe'],
    ['switch-sports', 'Nintendo Switch Sports'],
    ['super-mario-bros-wonder', 'Super Mario Bros. Wonder'],
    ['ring-fit-adventure', 'Ring Fit Adventure'],
    ['pokemon-lets-go', "Pokémon: Let's Go, Pikachu! & Eevee!", "Let's Go Pikachu", "Let's Go Evoli"],
    ['pokemon-bdsp', 'Pokémon Brilliant Diamond & Shining Pearl', 'Pokémon Strahlender Diamant & Leuchtende Perle'],
    ['pokemon-legends-arceus', 'Pokémon Legends: Arceus', 'Pokémon-Legenden: Arceus'],
    ['luigis-mansion-3', "Luigi's Mansion 3"],
    ['mario-party-superstars', 'Mario Party Superstars'],
    ['splatoon-2', 'Splatoon 2'],
    ['super-mario-3d-world', "Super Mario 3D World + Bowser's Fury", '3D World'],
  ]),
};
