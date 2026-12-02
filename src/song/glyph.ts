import { MOMENTS } from './analysis';

/**
 * Simbolul circular: 16 figuri înșirate pe un cerc, ca mărgelele.
 *
 *  - fiecare figură e modelul plăcii dintr-un moment
 *  - toate figurile au aceeași mărime și aceeași „granulație” (vezi ring.ts)
 *  - figurile vecine sunt topite una în alta (vezi ring.ts)
 *  - fiecare e rotită cu „susul” spre exterior, ca o coroană
 */

export const GLYPH_SIZE = 1200;
/** rezoluția miniaturilor din panou */
export const TILE = 192;

export type RGB = [number, number, number];
export const PAPER: RGB = [246, 243, 236];
export const INK: RGB = [14, 13, 12];

export type ThemeId = 'paper' | 'gold' | 'blueprint';
export interface Theme {
  id: ThemeId;
  label: string;
  paper: RGB;
  ink: RGB;
}

export const THEMES: Record<ThemeId, Theme> = {
  paper: { id: 'paper', label: 'Hârtie', paper: PAPER, ink: INK },
  gold: { id: 'gold', label: 'Auriu', paper: [16, 15, 18], ink: [214, 178, 104] },
  blueprint: { id: 'blueprint', label: 'Albastru', paper: [24, 54, 98], ink: [233, 240, 250] },
};

export interface Medallion {
  /** centrul și raza, în pixeli ai simbolului */
  x: number;
  y: number;
  r: number;
  /** unghiul pe cerc, 0..1 de sus, în sensul acelor de ceasornic */
  angle: number;
}

export interface GlyphLayout {
  size: number;
  ringRadius: number;
  medallions: Medallion[];
  /** granițele unghiulare ale celor 16 felii (MOMENTS + 1 valori, 0..1) */
  angles: number[];
}

/** suprapunerea figurilor vecine: lanțul pare continuu */
const OVERLAP = 1.06;

/** `count` figuri egale pe un cerc de rază ringRadius, prima centrată sus-dreapta de vârf. */
export function layoutRing(count: number, ringRadius: number, size = GLYPH_SIZE): GlyphLayout {
  const r = (Math.PI * ringRadius * OVERLAP) / count;
  const angles: number[] = [];
  const medallions: Medallion[] = [];
  for (let i = 0; i <= count; i++) angles.push(i / count);
  for (let i = 0; i < count; i++) {
    const angle = (i + 0.5) / count;
    const th = angle * 2 * Math.PI;
    medallions.push({ x: size / 2 + ringRadius * Math.sin(th), y: size / 2 - ringRadius * Math.cos(th), r, angle });
  }
  return { size, ringRadius, medallions, angles };
}

/** Inelul exterior (16 momente): același în varianta cu un inel și cu două. */
export function outerLayout(size = GLYPH_SIZE): GlyphLayout {
  return layoutRing(MOMENTS, 0.37 * size, size);
}

/** Inelul interior (basul): `count` figuri lipite de interiorul inelului exterior. */
export function innerLayout(outer: GlyphLayout, count: number): GlyphLayout {
  const { size } = outer;
  const rOuter = outer.medallions[0].r;
  const k = (Math.PI * OVERLAP) / count; // r = k · R
  const ringRadius = (outer.ringRadius - rOuter - 0.02 * size) / (1 + k);
  return layoutRing(count, ringRadius, size);
}

/** Timpul din melodie → poziția pe cerc (0..1). */
export function timeToAngle(t: number, boundaries: number[], angles: number[]): number {
  if (t <= boundaries[0]) return 0;
  for (let i = 0; i < MOMENTS; i++) {
    const a = boundaries[i];
    const b = boundaries[i + 1];
    if (t < b) return angles[i] + (b > a ? (t - a) / (b - a) : 0) * (angles[i + 1] - angles[i]);
  }
  return 1;
}

/** Poziția pe cerc (0..1) → timpul din melodie. */
export function angleToTime(a: number, boundaries: number[], angles: number[]): number {
  for (let i = 0; i < MOMENTS; i++) {
    if (a < angles[i + 1] || i === MOMENTS - 1) {
      const u = Math.min(1, Math.max(0, (a - angles[i]) / (angles[i + 1] - angles[i])));
      return boundaries[i] + u * (boundaries[i + 1] - boundaries[i]);
    }
  }
  return boundaries[MOMENTS];
}

/** Cerneala inelului (grilă G×G) → imaginea finală pe hârtie. */
export function composeRingGlyph(ink: Float32Array, G: number, size = GLYPH_SIZE): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const s = G / size;
  let seed = 7;
  for (let y = 0; y < size; y++) {
    const fy = Math.min(G - 1.001, Math.max(0, (y + 0.5) * s - 0.5));
    const iy = fy | 0;
    const ay = fy - iy;
    for (let x = 0; x < size; x++) {
      const fx = Math.min(G - 1.001, Math.max(0, (x + 0.5) * s - 0.5));
      const ix = fx | 0;
      const ax = fx - ix;
      const k = iy * G + ix;
      const v =
        (ink[k] * (1 - ax) + ink[k + 1] * ax) * (1 - ay) + (ink[k + G] * (1 - ax) + ink[k + G + 1] * ax) * ay;
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const grain = ((seed >> 16) / 32768 - 0.5) * 5;
      const a = Math.min(1, v * 1.05);
      const p = (y * size + x) * 4;
      out[p] = PAPER[0] + grain + (INK[0] - PAPER[0]) * a;
      out[p + 1] = PAPER[1] + grain + (INK[1] - PAPER[1]) * a;
      out[p + 2] = PAPER[2] + grain + (INK[2] - PAPER[2]) * a;
      out[p + 3] = 255;
    }
  }
  return out;
}

/** Miniaturile din panou: fiecare figură decupată din inel, cu susul spre exterior. */
export function extractTiles(ink: Float32Array, G: number, layout: GlyphLayout): Float32Array[] {
  const toGrid = G / layout.size;
  return layout.medallions.map((m) => {
    const tile = new Float32Array(TILE * TILE);
    const th = m.angle * 2 * Math.PI;
    const tx = Math.cos(th);
    const ty = Math.sin(th);
    const ox = Math.sin(th);
    const oy = -Math.cos(th);
    const reach = m.r * 1.05;
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const lx = ((x + 0.5) / TILE) * 2 - 1;
        const ly = 1 - ((y + 0.5) / TILE) * 2;
        const rr = Math.hypot(lx, ly);
        if (rr > 1) continue;
        const gx = (m.x + (lx * tx + ly * ox) * reach) * toGrid - 0.5;
        const gy = (m.y + (lx * ty + ly * oy) * reach) * toGrid - 0.5;
        const ix = Math.min(G - 2, Math.max(0, gx | 0));
        const iy = Math.min(G - 2, Math.max(0, gy | 0));
        const ax = Math.min(1, Math.max(0, gx - ix));
        const ay = Math.min(1, Math.max(0, gy - iy));
        const k = iy * G + ix;
        const v = (ink[k] * (1 - ax) + ink[k + 1] * ax) * (1 - ay) + (ink[k + G] * (1 - ax) + ink[k + G + 1] * ax) * ay;
        tile[y * TILE + x] = v * Math.min(1, (1 - rr) * 40);
      }
    }
    return tile;
  });
}

/** Fundalul: culoarea hârtiei cu puțină granulație. */
export function composePaper(size: number, theme: Theme): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(size * size * 4);
  let seed = 7;
  const [r, g, b] = theme.paper;
  for (let o = 0; o < size * size; o++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const grain = ((seed >> 16) / 32768 - 0.5) * 5;
    const p = o * 4;
    out[p] = r + grain;
    out[p + 1] = g + grain;
    out[p + 2] = b + grain;
    out[p + 3] = 255;
  }
  return out;
}

/**
 * Stratul de cerneală (transparent unde nu e cerneală), la orice mărime.
 * La mărimi mari, `sharpen` reface marginile clare după mărire.
 */
export function composeInk(ink: Float32Array, G: number, size: number, color: RGB, sharpen = false): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(size * size * 4);
  const s = G / size;
  for (let y = 0; y < size; y++) {
    const fy = Math.min(G - 1.001, Math.max(0, (y + 0.5) * s - 0.5));
    const iy = fy | 0;
    const ay = fy - iy;
    for (let x = 0; x < size; x++) {
      const fx = Math.min(G - 1.001, Math.max(0, (x + 0.5) * s - 0.5));
      const ix = fx | 0;
      const ax = fx - ix;
      const k = iy * G + ix;
      let v = (ink[k] * (1 - ax) + ink[k + 1] * ax) * (1 - ay) + (ink[k + G] * (1 - ax) + ink[k + G + 1] * ax) * ay;
      if (v <= 0) continue;
      if (sharpen) {
        const t = Math.min(1, Math.max(0, (v - 0.3) / 0.4));
        v = t * t * (3 - 2 * t);
      }
      const p = (y * size + x) * 4;
      out[p] = color[0];
      out[p + 1] = color[1];
      out[p + 2] = color[2];
      out[p + 3] = Math.min(255, v * 1.05 * 255);
    }
  }
  return out;
}
