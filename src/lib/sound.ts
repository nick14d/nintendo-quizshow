/**
 * Dezente Soundeffekte aus Kenneys „Interface Sounds“ (CC0), abgespielt über Web Audio.
 * Ein/Aus und Lautstärke werden pro Gerät gespeichert und zwischen Tabs synchronisiert
 * (z. B. Regler im Host-Panel steuert die Streamview im selben Browser).
 */
import { useEffect, useState } from 'react';

const KEY = 'lh:sound';
const VOL_KEY = 'lh:volume';
/** Maximale Gesamtlautstärke bei Regler 100 %. */
const MASTER = 0.9;
const DEFAULT_VOLUME = 70;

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

/** Lautstärke 0–100 (Standard 70). */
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
  // Änderungen aus anderen Tabs übernehmen
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) listeners.forEach((l) => l(soundEnabled()));
    if (e.key === VOL_KEY) {
      applyVolume();
      volListeners.forEach((l) => l(soundVolume()));
    }
  });
}

type SfxName = 'correct' | 'eliminated' | 'tick' | 'roundStart' | 'roundEnd';
const buffers = new Map<SfxName, AudioBuffer>();
let loading: Promise<void> | null = null;

/** Lädt die Sounddateien (CC0, siehe docs/SOUNDS.md) einmalig. */
function preload(a: AudioContext) {
  loading ??= Promise.all(
    (['correct', 'eliminated', 'tick', 'roundStart', 'roundEnd'] as SfxName[]).map(async (n) => {
      try {
        const res = await fetch(`/sounds/${n}.mp3`);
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

/** Falsch-Sound: gedämpfter, tiefer Zwei-Ton abwärts (selbst erzeugt, auf Nicks Wunsch beibehalten). */
function synthWrong() {
  if (!soundEnabled() || soundVolume() === 0) return;
  const a = audio();
  if (!a || !master || a.state !== 'running') return;
  const now = a.currentTime + 0.01;
  const notes = [
    { f: 329.63, t: 0, d: 0.16, to: 0 },
    { f: 246.94, t: 0.13, d: 0.3, to: 246.94 * 0.97 },
  ];
  for (const n of notes) {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(n.f, now + n.t);
    if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, now + n.t + n.d);
    // gleiche Lautheit wie früher (damals Master 0.16 bei Standardlautstärke)
    const v = 0.75 * 0.33;
    g.gain.setValueAtTime(0.0001, now + n.t);
    g.gain.exponentialRampToValueAtTime(v, now + n.t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
    o.connect(g).connect(master);
    o.start(now + n.t);
    o.stop(now + n.t + n.d + 0.05);
  }
}

export const sfx = {
  correct: () => play('correct'),
  wrong: () => synthWrong(),
  eliminated: () => play('eliminated'),
  tick: () => play('tick'),
  roundStart: () => play('roundStart'),
  roundEnd: () => play('roundEnd'),
};
