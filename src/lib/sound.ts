/**
 * Dezente Soundeffekte (Ocarina-of-Time-Sounds, von Nick ausgewählt), abgespielt über Web Audio.
 * Ein/Aus und Lautstärke werden pro Gerät gespeichert und zwischen Tabs synchronisiert
 * (z. B. Regler im Host-Panel steuert die Streamview im selben Browser).
 */
import { useEffect, useState } from 'react';

const KEY = 'lh:sound';
const VOL_KEY = 'lh:volume';
/** Maximale Gesamtlautstärke bei Regler 100 %. */
const MASTER = 0.7;
const DEFAULT_VOLUME = 60;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const listeners = new Set<(on: boolean) => void>();

export function soundEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* ignorieren */
  }
  listeners.forEach((l) => l(on));
  if (on) unlock();
}

const volListeners = new Set<(v: number) => void>();

/** Lautstärke 0–100 (Standard 60). */
export function soundVolume(): number {
  try {
    const v = Number(localStorage.getItem(VOL_KEY));
    return localStorage.getItem(VOL_KEY) !== null && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

export function setSoundVolume(v: number) {
  const vol = Math.max(0, Math.min(100, Math.round(v)));
  try {
    localStorage.setItem(VOL_KEY, String(vol));
  } catch {
    /* ignorieren */
  }
  applyVolume();
  volListeners.forEach((l) => l(vol));
}

function applyVolume() {
  if (master && ctx) master.gain.setTargetAtTime(MASTER * (soundVolume() / 100) ** 2, ctx.currentTime, 0.02);
}

export function useSoundVolume(): [number, (v: number) => void] {
  const [v, setV] = useState(soundVolume);
  useEffect(() => {
    volListeners.add(setV);
    return () => void volListeners.delete(setV);
  }, []);
  return [v, setSoundVolume];
}

export function useSoundEnabled(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(soundEnabled);
  useEffect(() => {
    listeners.add(setOn);
    return () => void listeners.delete(setOn);
  }, []);
  return [on, setSoundEnabled];
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = MASTER * (soundVolume() / 100) ** 2;
    master.connect(ctx.destination);
    preload(ctx);
  }
  return ctx;
}

/** Browser erlauben Ton erst nach einer Nutzeraktion: beim ersten Klick/Tastendruck freischalten. */
export function unlock() {
  const a = audio();
  if (a && a.state === 'suspended') void a.resume().catch(() => {});
}
if (typeof window !== 'undefined') {
  const once = () => unlock();
  window.addEventListener('pointerdown', once, { passive: true });
  window.addEventListener('keydown', once);
  // Sounds schon beim Laden dekodieren (geht auch, solange der Ton noch gesperrt ist), damit der erste Effekt nicht fehlt
  setTimeout(() => {
    const a = audio();
    if (a) preload(a);
  }, 0);
  // Änderungen aus anderen Tabs übernehmen
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) listeners.forEach((l) => l(soundEnabled()));
    if (e.key === VOL_KEY) {
      applyVolume();
      volListeners.forEach((l) => l(soundVolume()));
    }
  });
}

export const ITEM_SOUNDS = ['bowser', 'oneup', 'cherry', 'chomp', 'lens', 'boo', 'luma', 'ink', 'get'] as const;
export type ItemSound = (typeof ITEM_SOUNDS)[number];
type SfxName = 'correct' | 'wrong' | 'final' | 'eliminated' | 'tick' | 'buzzer' | 'roundStart' | 'roundEnd' | `item-${ItemSound}`;
const buffers = new Map<SfxName, AudioBuffer>();
let loading: Promise<void> | null = null;
/** Bei jedem Austausch der Sounddateien hochzählen. */
const SOUND_VERSION = 'oot-5';

/** Lädt die Sounddateien (CC0, siehe docs/SOUNDS.md) einmalig. */
function preload(a: AudioContext) {
  loading ??= Promise.all(
    ([...(['correct', 'wrong', 'eliminated', 'final', 'tick', 'buzzer', 'roundStart', 'roundEnd'] as SfxName[]), ...ITEM_SOUNDS.map((n) => `item-${n}` as SfxName)]).map(async (n) => {
      try {
        // Versionskennung, damit der Browser nach einem Sound-Wechsel nicht die alten Dateien aus dem Cache nimmt
        const res = await fetch(`/sounds/${n}.mp3?v=${SOUND_VERSION}`);
        buffers.set(n, await a.decodeAudioData(await res.arrayBuffer()));
      } catch {
        /* Sound fehlt: dann eben still */
      }
    }),
  ).then(() => {});
}

function play(name: SfxName) {
  if (!soundEnabled() || soundVolume() === 0) return;
  const a = audio();
  if (!a || !master || a.state !== 'running') return;
  preload(a);
  const buf = buffers.get(name);
  if (!buf) return;
  const src = a.createBufferSource();
  src.buffer = buf;
  src.connect(master);
  src.start();
}

export const sfx = {
  correct: () => play('correct'),
  wrong: () => play('wrong'),
  eliminated: () => play('eliminated'),
  tick: () => play('tick'),
  /** Jemand hat gebuzzert, auch beim Klauen. Etwas lauter als der Rest, damit es auffällt. */
  buzzer: () => play('buzzer'),
  roundStart: () => play('roundStart'),
  roundEnd: () => play('roundEnd'),
  final: () => play('final'),
  /** Item-Sounds (von Nick ausgewählt, siehe docs/SOUNDS.md). */
  item: (n: ItemSound) => play(`item-${n}`),
};
