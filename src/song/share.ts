import { INNER_MOMENTS, MOMENTS } from './analysis';
import { FEATURE_LEVELS as LEVELS, type Features } from './figure';

/**
 * Linkul de share: simbolul e calculat determinist din trăsăturile celor
 * 16 + 32 de momente, deci e destul să le punem pe ele în link (~110 caractere).
 *
 * Pe figură: pauză (1 bit) + notă (4 biți) + armonie (4 biți) + strălucire (4 biți).
 */

const VERSION = '1';

class BitWriter {
  private bytes: number[] = [];
  private cur = 0;
  private n = 0;
  write(value: number, bits: number): void {
    for (let b = bits - 1; b >= 0; b--) {
      this.cur = (this.cur << 1) | ((value >> b) & 1);
      if (++this.n === 8) {
        this.bytes.push(this.cur);
        this.cur = 0;
        this.n = 0;
      }
    }
  }
  finish(): Uint8Array {
    if (this.n) this.bytes.push(this.cur << (8 - this.n));
    return Uint8Array.from(this.bytes);
  }
}

class BitReader {
  private pos = 0;
  constructor(private readonly bytes: Uint8Array) {}
  read(bits: number): number {
    let v = 0;
    for (let b = 0; b < bits; b++) {
      const byte = this.bytes[this.pos >> 3] ?? 0;
      v = (v << 1) | ((byte >> (7 - (this.pos & 7))) & 1);
      this.pos++;
    }
    return v;
  }
}

const toB64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const fromB64 = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function encodeFeatures(outer: Features[], inner: Features[]): string {
  const w = new BitWriter();
  for (const f of [...outer, ...inner]) {
    w.write(f.silent ? 1 : 0, 1);
    w.write(f.pitchClass, 4);
    w.write(Math.round(f.harmony * LEVELS), 4);
    w.write(Math.round(f.brightness * LEVELS), 4);
  }
  return VERSION + toB64(w.finish());
}

export function decodeFeatures(code: string): { outer: Features[]; inner: Features[] } | null {
  try {
    if (code[0] !== VERSION) return null;
    const r = new BitReader(fromB64(code.slice(1)));
    const read = (): Features => ({
      silent: r.read(1) === 1,
      pitchClass: Math.min(11, r.read(4)),
      harmony: r.read(4) / LEVELS,
      brightness: r.read(4) / LEVELS,
    });
    const outer = Array.from({ length: MOMENTS }, read);
    const inner = Array.from({ length: INNER_MOMENTS }, read);
    return { outer, inner };
  } catch {
    return null;
  }
}

export function shareUrl(name: string, outer: Features[], inner: Features[]): string {
  const params = new URLSearchParams({ s: encodeFeatures(outer, inner) });
  if (name) params.set('n', name.slice(0, 80));
  return `${location.origin}${location.pathname}#${params.toString()}`;
}

export function readShareHash(): { name: string; outer: Features[]; inner: Features[] } | null {
  const params = new URLSearchParams(location.hash.slice(1));
  const code = params.get('s');
  if (!code) return null;
  const decoded = decodeFeatures(code);
  return decoded ? { name: params.get('n') ?? '', ...decoded } : null;
}
