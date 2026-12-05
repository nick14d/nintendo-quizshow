import { randomBytes, timingSafeEqual } from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // ohne 0/O/1/I

export function newToken(bytes = 24): string {
  return randomBytes(bytes).toString('base64url');
}

/** 8-stelliger Code aus 32 Zeichen ≈ 10^12 Kombinationen; zusätzlich Rate-Limit beim Beitritt. */
export function newSessionCode(length = 8): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

export function isValidCodeFormat(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Z2-9]{8}$/.test(code);
}

export function safeEqual(a: unknown, b: string): boolean {
  if (typeof a !== 'string') return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** Einfaches Rate-Limit pro Schlüssel (z. B. IP) im Speicher. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly max: number, private readonly windowMs: number) {}

  /** record = false: nur prüfen, ohne einen Versuch zu zählen. */
  allow(key: string, record = true): boolean {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return false;
    }
    if (!record) return true;
    list.push(now);
    this.hits.set(key, list);
    return true;
  }

  /** true, wenn das Limit erreicht ist (ohne einen Treffer zu zählen). */
  isBlocked(key: string): boolean {
    const now = Date.now();
    return (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs).length >= this.max;
  }

  prune() {
    const now = Date.now();
    for (const [k, v] of this.hits) {
      const kept = v.filter((t) => now - t < this.windowMs);
      if (kept.length) this.hits.set(k, kept);
      else this.hits.delete(k);
    }
  }
}
