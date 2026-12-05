/**
 * Dezente Soundeffekte, komplett im Browser erzeugt (Web Audio, keine Audiodateien).
 * Bewusst leise, kurz und mit weichen Hüllkurven. Ein/Aus wird pro Gerät gespeichert.
 */
import { useEffect, useState } from 'react';

const KEY = 'lh:sound';
const VOL_KEY = 'lh:volume';
/** Maximale Gesamtlautstärke bei Regler 100 %. */
const MASTER = 0.32;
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
    // sanfter Tiefpass gegen spitze Höhen
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5200;
    master.connect(lp).connect(ctx.destination);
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
}

interface Note {
  f: number;
  /** Start relativ in Sekunden */
  t: number;
  /** Dauer in Sekunden */
  d: number;
  v?: number;
  type?: OscillatorType;
  /** Zielfrequenz für leichten Gleitton */
  to?: number;
}

function play(notes: Note[]) {
  if (!soundEnabled() || soundVolume() === 0) return;
  const a = audio();
  if (!a || !master || a.state !== 'running') return;
  const now = a.currentTime + 0.01;
  for (const n of notes) {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = n.type ?? 'sine';
    o.frequency.setValueAtTime(n.f, now + n.t);
    if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, now + n.t + n.d);
    const v = n.v ?? 1;
    g.gain.setValueAtTime(0.0001, now + n.t);
    g.gain.exponentialRampToValueAtTime(v, now + n.t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
    o.connect(g).connect(master);
    o.start(now + n.t);
    o.stop(now + n.t + n.d + 0.05);
  }
}

// Notenfrequenzen
const C5 = 523.25, E5 = 659.25, G5 = 783.99, B5 = 987.77, C6 = 1046.5, E6 = 1318.5;
const C4 = 261.63, E4 = 329.63, G4 = 392.0, B3 = 246.94;

export const sfx = {
  /** Richtig: kurzes, helles Zwei-Ton-Pling */
  correct: () =>
    play([
      { f: B5, t: 0, d: 0.09, v: 0.7 },
      { f: E6, t: 0.075, d: 0.32, v: 0.75 },
      { f: E6 * 2, t: 0.075, d: 0.2, v: 0.08 },
    ]),
  /** Falsch: gedämpftes, tiefes Zwei-Ton-Abwärts */
  wrong: () =>
    play([
      { f: E4, t: 0, d: 0.16, v: 0.75, type: 'triangle' },
      { f: B3, t: 0.13, d: 0.3, v: 0.75, type: 'triangle', to: B3 * 0.97 },
    ]),
  /** Ausgeschieden: drei weiche Töne abwärts */
  eliminated: () =>
    play([
      { f: G4, t: 0, d: 0.2, v: 0.55, type: 'triangle' },
      { f: E4, t: 0.16, d: 0.2, v: 0.55, type: 'triangle' },
      { f: C4, t: 0.32, d: 0.45, v: 0.6, type: 'triangle' },
    ]),
  /** Countdown, letzte 3 Sekunden */
  tick: () => play([{ f: 880, t: 0, d: 0.06, v: 0.35 }]),
  /** Neue Runde */
  roundStart: () =>
    play([
      { f: C5, t: 0, d: 0.14, v: 0.5 },
      { f: E5, t: 0.09, d: 0.14, v: 0.5 },
      { f: G5, t: 0.18, d: 0.3, v: 0.55 },
    ]),
  /** Rundenende / Endstand */
  roundEnd: () =>
    play([
      { f: C5, t: 0, d: 0.5, v: 0.35 },
      { f: E5, t: 0.08, d: 0.5, v: 0.35 },
      { f: G5, t: 0.16, d: 0.55, v: 0.35 },
      { f: C6, t: 0.24, d: 0.8, v: 0.4 },
    ]),
};
