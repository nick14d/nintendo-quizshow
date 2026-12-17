/**
 * Nintendo-Radio für Teilnehmer und Host: Hintergrundmusik nur auf dem eigenen Gerät (geht nicht in den Stream).
 * Startet bei jedem Laden mit Luigi's Casino, danach zufällig. Wer pausiert, hört nichts,
 * bis er selbst fortsetzt (auch nach dem Neuladen). Lautstärke folgt dem Regler im V-Menü, Stumm schaltet auch das Radio stumm.
 * Die Dateien sind auf etwa −20 LUFS angeglichen (ffmpeg loudnorm), damit kein Song lauter ist als der andere.
 */
import { useEffect, useState } from 'react';
import { soundEnabled, soundVolume, useSoundEnabled, useSoundVolume } from './sound';

export interface RadioTrack {
  file: string;
  title: string;
  game: string;
  /** Farbe der Plattenmitte, passend zum Song. */
  color: string;
}

/** Immer zuerst Luigi's Casino (Nick), danach zufällig. */
export const RADIO_TRACKS: RadioTrack[] = [
  { file: 'luigis-casino', title: "Luigi's Casino", game: 'New Super Mario Bros.', color: '#e4312b' },
  { file: 'jungle-3d-world', title: 'Jungle Theme', game: 'Super Mario 3D World', color: '#2fae57' },
  { file: 'mario-party-instructions', title: 'Mini-Game Instructions', game: 'Mario Party', color: '#f5c21b' },
  { file: 'mount-volbono', title: 'Mount Volbono', game: 'Super Mario Odyssey', color: '#f0801e' },
  { file: 'miiverse', title: 'Start Up Theme', game: 'Miiverse', color: '#3a9fe6' },
  { file: 'new-donk-city-band', title: 'New Donk City Band Performance', game: 'Super Mario Odyssey', color: '#b25ed1' },
  { file: 'mii-maker', title: 'Mii Maker', game: 'Nintendo 3DS', color: '#94c83d' },
  { file: 'ninja-hideaway', title: 'Ninja Hideaway', game: 'Mario Kart Tour', color: '#7b4fd6' },
  { file: 'pirate-lagoon', title: 'Pirate Lagoon', game: 'Diddy Kong Racing', color: '#15a597' },
  { file: 'snow-wonder', title: 'Snow Theme', game: 'Super Mario Bros. Wonder', color: '#a3d4f5' },
  { file: 'steam-gardens', title: 'Steam Gardens', game: 'Super Mario Odyssey', color: '#5ed6b4' },
  { file: 'fossil-falls', title: 'Fossil Falls', game: 'Super Mario Odyssey', color: '#8c5a34' },
  { file: 'frappe-snowland', title: 'Frappe Snowland / Sherbet Land', game: 'Mario Kart', color: '#bfe3ff' },
  { file: 'gerudo-valley', title: 'Gerudo Valley', game: 'The Legend of Zelda: Ocarina of Time', color: '#e0a23a' },
  { file: 'mario-kart-world', title: 'Main Theme', game: 'Mario Kart World', color: '#ffd23f' },
  { file: 'rainbow-castle', title: "Rainbow Castle (Mario's Board)", game: 'Mario Party', color: '#e5528f' },
  { file: 'mute-city', title: 'Mute City', game: 'Mario Kart 8', color: '#2c5fd4' },
  { file: 'never-let-up', title: 'Never Let Up', game: 'Mario & Luigi: Dream Team', color: '#9e2846' },
  { file: 'nsmbw-fields', title: 'Fields', game: 'New Super Mario Bros. Wii', color: '#94c83d' },
  { file: 'somnom-woods', title: 'Sacred Somnom Woods + Dreamy Somnom Labyrinth', game: 'Mario & Luigi: Dream Team', color: '#7b4fd6' },
  { file: 'oot-shop', title: 'Shop', game: 'The Legend of Zelda: Ocarina of Time', color: '#3a9fe6' },
  { file: 'spirit-temple', title: 'Spirit Temple', game: 'The Legend of Zelda: Ocarina of Time', color: '#ff7a66' },
  { file: 'lethal-lava-land', title: 'Lethal Lava Land', game: 'Super Mario 64', color: '#f0801e' },
];

const PAUSE_KEY = 'lh:radioPaused';
/** Musik etwas leiser als die Soundeffekte bei gleicher Reglerstellung. */
const RADIO_GAIN = 0.55;

export interface RadioState {
  /** Index in RADIO_TRACKS des aktuellen Songs. */
  index: number;
  playing: boolean;
  /** Browser hat den Start blockiert, bis man einmal klickt. */
  waiting: boolean;
}

let el: HTMLAudioElement | null = null;
/** Abspielreihenfolge (Indizes in RADIO_TRACKS) und Position darin. */
let order: number[] = [];
let pos = 0;

function shuffled(items: number[]) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Start: Luigi's Casino, dann der Rest zufällig. Nach jedem Durchlauf neu gemischt, ohne denselben Song zweimal hintereinander. */
function firstOrder() {
  return [0, ...shuffled(RADIO_TRACKS.map((_, i) => i).slice(1))];
}
function nextRound(last: number) {
  let o = shuffled(RADIO_TRACKS.map((_, i) => i));
  if (o[0] === last && o.length > 1) o = [...o.slice(1), o[0]];
  return o;
}
let state: RadioState = { index: 0, playing: false, waiting: false };
const subs = new Set<(s: RadioState) => void>();

function userPaused() {
  try {
    return localStorage.getItem(PAUSE_KEY) === '1';
  } catch {
    return false;
  }
}

function setUserPaused(p: boolean) {
  try {
    if (p) localStorage.setItem(PAUSE_KEY, '1');
    else localStorage.removeItem(PAUSE_KEY);
  } catch {
    /* ignorieren */
  }
}

function emit(patch: Partial<RadioState>) {
  state = { ...state, ...patch };
  subs.forEach((f) => f(state));
}

function applyVolume() {
  if (el) el.volume = soundEnabled() ? Math.min(1, RADIO_GAIN * (soundVolume() / 100) ** 2) : 0;
}

function audio(): HTMLAudioElement {
  if (!el) {
    el = new Audio();
    el.preload = 'auto';
    el.addEventListener('ended', () => next());
    el.addEventListener('play', () => emit({ playing: true, waiting: false }));
    el.addEventListener('pause', () => emit({ playing: false }));
    order = firstOrder();
    pos = 0;
    load(0);
  }
  return el;
}

/** Lädt den Song an Position p der Abspielreihenfolge (läuft über das Ende hinaus in eine neu gemischte Runde). */
function load(p: number) {
  const a = el!;
  if (p >= order.length) {
    order = [...order, ...nextRound(order[order.length - 1])];
  }
  pos = Math.max(0, p);
  const i = order[pos];
  a.src = `/radio/${RADIO_TRACKS[i].file}.mp3`;
  applyVolume();
  emit({ index: i });
}

function tryPlay() {
  const a = audio();
  applyVolume();
  a.play().catch(() => {
    // Autoplay blockiert: beim ersten Klick oder Tastendruck noch einmal versuchen
    emit({ waiting: true });
    const once = () => {
      window.removeEventListener('pointerdown', once);
      window.removeEventListener('keydown', once);
      if (!userPaused()) void audio().play().catch(() => {});
    };
    window.addEventListener('pointerdown', once, { passive: true });
    window.addEventListener('keydown', once);
  });
}

/** Radio starten, sofern der Nutzer es nicht selbst pausiert hat. */
export function startRadio() {
  audio();
  if (!userPaused()) tryPlay();
}

export function stopRadio() {
  el?.pause();
}

export function toggleRadio() {
  const a = audio();
  if (a.paused) {
    setUserPaused(false);
    tryPlay();
  } else {
    setUserPaused(true);
    a.pause();
  }
}

/** Zurück: nach den ersten 3 Sekunden den Song von vorn, sonst der vorherige. */
export function prev() {
  const a = audio();
  if (a.currentTime > 3) {
    a.currentTime = 0;
    return;
  }
  const wasPlaying = !a.paused;
  load(pos - 1);
  if (wasPlaying) tryPlay();
}

export function next() {
  const a = audio();
  const wasPlaying = !a.paused || a.ended;
  load(pos + 1);
  if (wasPlaying) tryPlay();
}

export function useRadio(): RadioState {
  const [s, setS] = useState(state);
  const [vol] = useSoundVolume();
  const [on] = useSoundEnabled();
  useEffect(() => {
    subs.add(setS);
    setS(state);
    return () => void subs.delete(setS);
  }, []);
  useEffect(applyVolume, [vol, on]);
  return s;
}
