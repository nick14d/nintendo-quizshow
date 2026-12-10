/**
 * Nintendo-Radio für Teilnehmer: Hintergrundmusik nur auf dem eigenen Gerät (geht nicht in den Stream).
 * Startet bei jedem Laden mit Luigi's Casino und spielt die Liste reihum. Wer pausiert, hört nichts,
 * bis er selbst fortsetzt (auch nach dem Neuladen). Lautstärke folgt dem Regler im V-Menü, Stumm schaltet auch das Radio stumm.
 * Die Dateien sind auf etwa −20 LUFS angeglichen (ffmpeg loudnorm), damit kein Song lauter ist als der andere.
 */
import { useEffect, useState } from 'react';
import { soundEnabled, soundVolume, useSoundEnabled, useSoundVolume } from './sound';

export interface RadioTrack {
  file: string;
  title: string;
  game: string;
}

/** Reihenfolge von Nick: immer zuerst Luigi's Casino. */
export const RADIO_TRACKS: RadioTrack[] = [
  { file: 'luigis-casino', title: "Luigi's Casino", game: 'New Super Mario Bros.' },
  { file: 'jungle-3d-world', title: 'Jungle Theme', game: 'Super Mario 3D World' },
  { file: 'mario-party-instructions', title: 'Mini-Game Instructions', game: 'Mario Party' },
  { file: 'mount-volbono', title: 'Mount Volbono', game: 'Super Mario Odyssey' },
  { file: 'miiverse', title: 'Start Up Theme', game: 'Miiverse' },
  { file: 'new-donk-city-band', title: 'New Donk City Band Performance', game: 'Super Mario Odyssey' },
  { file: 'mii-maker', title: 'Mii Maker', game: 'Nintendo 3DS' },
  { file: 'ninja-hideaway', title: 'Ninja Hideaway', game: 'Mario Kart Tour' },
  { file: 'pirate-lagoon', title: 'Pirate Lagoon', game: 'Diddy Kong Racing' },
  { file: 'snow-wonder', title: 'Snow Theme', game: 'Super Mario Bros. Wonder' },
  { file: 'steam-gardens', title: 'Steam Gardens', game: 'Super Mario Odyssey' },
];

const PAUSE_KEY = 'lh:radioPaused';
/** Musik etwas leiser als die Soundeffekte bei gleicher Reglerstellung. */
const RADIO_GAIN = 0.55;

export interface RadioState {
  index: number;
  playing: boolean;
  /** Browser hat den Start blockiert, bis man einmal klickt. */
  waiting: boolean;
}

let el: HTMLAudioElement | null = null;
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
    load(0);
  }
  return el;
}

function load(index: number) {
  const a = el!;
  const n = RADIO_TRACKS.length;
  const i = ((index % n) + n) % n;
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
  load(state.index - 1);
  if (wasPlaying) tryPlay();
}

export function next() {
  const a = audio();
  const wasPlaying = !a.paused || a.ended;
  load(state.index + 1);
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
