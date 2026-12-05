import type { Category } from '../types';
import { fields } from './util';

// Alle Spiele mit „Zelda“ im Titel (Hauptreihe, Ableger, CD-i, Satellaview) plus die Hyrule-Warriors-Reihe
// und Cadence of Hyrule. Remakes/HD-Fassungen zählen zum Original (stehen als Alternativen für den Host).
// Angezeigt wird das Spiellogo.
export const zelda: Category = {
  id: 'zelda',
  title: 'The Legend of Zelda – Spiele',
  assetDir: '/assets/zelda',
  source: 'Offizielle Zelda-Veröffentlichungen 1986 – 2025 (Nintendo), Stand Dezember 2026',
  fields: fields([
    ['loz', 'The Legend of Zelda', 'Zelda 1', 'Legend of Zelda'],
    ['adventure-of-link', 'Zelda II: The Adventure of Link', 'Zelda 2', 'Adventure of Link'],
    ['a-link-to-the-past', 'A Link to the Past', 'ALttP', 'Zelda 3', 'A Link to the Past & Four Swords'],
    ['links-awakening', "Link's Awakening", "Link's Awakening DX", "Link's Awakening (Switch)"],
    ['ocarina-of-time', 'Ocarina of Time', 'OoT', 'Ocarina of Time 3D'],
    ['majoras-mask', "Majora's Mask", "Majora's Mask 3D"],
    ['oracle-of-seasons', 'Oracle of Seasons'],
    ['oracle-of-ages', 'Oracle of Ages'],
    ['four-swords', 'Four Swords', 'Four Swords Anniversary Edition'],
    ['wind-waker', 'The Wind Waker', 'Wind Waker', 'Wind Waker HD'],
    ['four-swords-adventures', 'Four Swords Adventures'],
    ['minish-cap', 'The Minish Cap', 'Minish Cap'],
    ['twilight-princess', 'Twilight Princess', 'Twilight Princess HD'],
    ['phantom-hourglass', 'Phantom Hourglass'],
    ['spirit-tracks', 'Spirit Tracks'],
    ['skyward-sword', 'Skyward Sword', 'Skyward Sword HD'],
    ['a-link-between-worlds', 'A Link Between Worlds', 'ALBW'],
    ['tri-force-heroes', 'Tri Force Heroes', 'Triforce Heroes'],
    ['breath-of-the-wild', 'Breath of the Wild', 'BotW'],
    ['tears-of-the-kingdom', 'Tears of the Kingdom', 'TotK'],
    ['echoes-of-wisdom', 'Echoes of Wisdom'],
    ['hyrule-warriors', 'Hyrule Warriors', 'Hyrule Warriors Legends', 'Hyrule Warriors: Definitive Edition'],
    ['age-of-calamity', 'Hyrule Warriors: Age of Calamity', 'Age of Calamity', 'Zeit der Verheerung'],
    ['age-of-imprisonment', 'Hyrule Warriors: Age of Imprisonment', 'Age of Imprisonment', 'Zeit der Verbannung'],
    ['cadence-of-hyrule', 'Cadence of Hyrule'],
    ['links-crossbow-training', "Link's Crossbow Training"],
    ['faces-of-evil', 'Link: The Faces of Evil', 'Faces of Evil'],
    ['wand-of-gamelon', 'Zelda: The Wand of Gamelon', 'Wand of Gamelon'],
    ['zeldas-adventure', "Zelda's Adventure"],
    ['bs-zelda', 'BS The Legend of Zelda', 'BS Zelda'],
    ['ancient-stone-tablets', 'BS Zelda: Ancient Stone Tablets', 'Ancient Stone Tablets'],
  ]),
};
