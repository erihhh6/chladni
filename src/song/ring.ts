import { evalCircle, type CircleTerm } from '../physics/circular';
import { Sand, type SandField } from '../physics/sand';
import type { GlyphLayout, Medallion } from './glyph';

/**
 * Inelul ca o singură placă.
 *
 * Fiecare moment are un centru pe cerc. În orice punct dintre două centre,
 * vibrația e un amestec lin al vibrațiilor celor două momente vecine
 * (fiecare evaluată în sistemul ei de coordonate). Amestecând câmpurile
 * de vibrație, nu imaginile, liniile nodale curg continuu de la o figură
 * la alta. Apoi simulăm nisipul pe tot inelul deodată.
 */

export const RING_GRID = 1000;
const ANG = 4096;
const STEPS = 300;
/** pașii nisipului, raportați la raza figurilor (figuri mici → pași mici) */
const DRIVE_PER_RADIUS = 2.3;

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

class RingField implements SandField {
  readonly size: number;
  readonly u: Float32Array;
  readonly amp: Float32Array;
  readonly gx: Float32Array;
  readonly gy: Float32Array;
  maxAbs = 0;

  constructor(size: number) {
    this.size = size;
    const n = size * size;
    this.u = new Float32Array(n);
    this.amp = new Float32Array(n);
    this.gx = new Float32Array(n);
    this.gy = new Float32Array(n);
  }
}

/**
 * Vibrația unui moment, pe placa rotundă a figurii lui.
 * Unghiul e măsurat de la direcția spre exterior, ca figurile să stea „în picioare” pe inel.
 */
function evalMoment(m: Medallion, terms: CircleTerm[], px: number, py: number): number {
  if (!terms.length) return 0;
  const th = m.angle * 2 * Math.PI;
  const dx = px - m.x;
  const dy = py - m.y;
  const lx = (dx * Math.cos(th) + dy * Math.sin(th)) / m.r; // de-a lungul cercului
  const ly = (dx * Math.sin(th) - dy * Math.cos(th)) / m.r; // spre exterior
  return evalCircle(terms, Math.hypot(lx, ly), Math.atan2(lx, ly));
}

/** Pentru fiecare unghi: cele două momente vecine între care se află. */
function angleTable(layout: GlyphLayout) {
  const ms = layout.medallions;
  const n = ms.length;
  const first = new Int16Array(ANG);
  const second = new Int16Array(ANG);
  for (let k = 0; k < ANG; k++) {
    const a = (k + 0.5) / ANG;
    let i = n - 1;
    for (let j = 0; j < n; j++) {
      if (ms[j].angle <= a) i = j;
      else break;
    }
    if (a < ms[0].angle) i = n - 1;
    first[k] = i;
    second[k] = (i + 1) % n;
  }
  return { first, second };
}

/** Minim „moale”: uniunea a două cercuri cu un gât lin între ele. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

/** Geometria comună: unghiuri, vecini, raze. */
function geometry(layout: GlyphLayout) {
  const G = RING_GRID;
  const S = layout.size;
  const ms = layout.medallions;
  return {
    G,
    S,
    cell: S / G,
    c: S / 2,
    R: layout.ringRadius,
    ms,
    rMean: ms.reduce((acc, m) => acc + m.r, 0) / ms.length,
    ...angleTable(layout),
  };
}

/** Distanța unghiulară (0..1) a lui a față de începutul sectorului, cu trecere peste 1 → 0. */
function sectorOffset(a: number, a0: number): number {
  return (((a - a0) % 1) + 1) % 1;
}

export interface SectorResult {
  /** câte grăunțe au ajuns în fiecare celulă a grilei */
  counts: Float32Array;
  /** câte celule au primit nisip la început */
  spawnCells: number;
  particles: number;
}

/**
 * Simulează nisipul doar pe un sector al inelului (unghiurile [a0, a1)).
 * Sectoarele sunt independente, deci pot rula în paralel pe mai multe nuclee:
 * câmpul e calculat și puțin dincolo de margini, ca grăunțele de la graniță să nu „cadă”.
 */
export function simulateSector(
  layout: GlyphLayout,
  terms: CircleTerm[][],
  a0: number,
  a1: number,
  seed: number,
  onProgress: (p: number) => void = () => {},
): SectorResult {
  const { G, S, cell, c, R, ms, rMean, first, second } = geometry(layout);
  const width = a1 - a0;
  const margin = Math.min(0.5, (1.6 * rMean) / (2 * Math.PI * R));
  const field = new RingField(G);
  const { u } = field;
  const spawn: number[] = [];

  // 1. câmpul de vibrație: mărgele (medalioane) unite prin gâturi line
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const px = (i + 0.5) * cell;
      const py = (j + 0.5) * cell;
      const dx = px - c;
      const dy = py - c;
      if (Math.abs(Math.hypot(dx, dy) - R) > rMean * 2.2) continue;
      const a = (Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1;
      const off = sectorOffset(a, a0);
      const inside = off < width;
      // în afara sectorului calculăm câmpul doar pe o margine îngustă
      if (!inside && !(off < width + margin || off > 1 - margin)) continue;
      const k = Math.min(ANG - 1, (a * ANG) | 0);
      const mi = ms[first[k]];
      const mj = ms[second[k]];
      const di = Math.hypot(px - mi.x, py - mi.y);
      const dj = Math.hypot(px - mj.x, py - mj.y);

      // forma: uniunea celor două cercuri, cu gât lin
      const d = smin(di - mi.r, dj - mj.r, 0.5 * Math.min(mi.r, mj.r));
      if (d > 0.25 * rMean) continue;
      const idx = j * G + i;
      if (inside && d < 0.1 * rMean) spawn.push(idx);

      // spre centrul unei figuri vibrația e pură; amestecul are loc doar în gât
      const w = smoothstep(-0.3, 0.3, di / mi.r - dj / mj.r);
      let v = 0;
      if (w < 0.999) v += (1 - w) * evalMoment(mi, terms[first[k]], px, py);
      if (w > 0.001) v += w * evalMoment(mj, terms[second[k]], px, py);
      u[idx] = v;
    }
  }
  onProgress(0.15);

  // amplitudinea și gradientul lui u², ca la placa pătrată
  let maxAbs = 0;
  for (let k = 0; k < u.length; k++) {
    const v = Math.abs(u[k]);
    field.amp[k] = v;
    if (v > maxAbs) maxAbs = v;
  }
  let maxG = 0;
  for (let j = 1; j < G - 1; j++) {
    for (let i = 1; i < G - 1; i++) {
      const k = j * G + i;
      if (u[k] === 0) continue;
      const gx = 2 * u[k] * (u[k + 1] - u[k - 1]);
      const gy = 2 * u[k] * (u[k + G] - u[k - G]);
      field.gx[k] = gx;
      field.gy[k] = gy;
      const m = gx * gx + gy * gy;
      if (m > maxG) maxG = m;
    }
  }
  maxG = Math.sqrt(maxG);
  const gs = maxG > 0 ? Math.min(1, maxAbs / 2) / maxG : 0;
  for (let k = 0; k < u.length; k++) {
    field.gx[k] *= gs;
    field.gy[k] *= gs;
  }
  field.maxAbs = maxAbs;

  // 2. presărăm nisip pe sector și îl lăsăm să se așeze (aleator, dar reproductibil)
  let rs = (seed * 2654435761) >>> 0 || 1;
  const rand = () => {
    rs ^= rs << 13;
    rs ^= rs >>> 17;
    rs ^= rs << 5;
    return (rs >>> 0) / 4294967296;
  };
  const count = Math.round(spawn.length * 2.2);
  const sand = new Sand(count);
  for (let p = 0; p < count; p++) {
    const idx = spawn[(rand() * spawn.length) | 0];
    sand.x[p] = ((idx % G) + rand()) / G;
    sand.y[p] = (((idx / G) | 0) + rand()) / G;
  }
  const drive = (DRIVE_PER_RADIUS * rMean) / S;
  for (let s = 0; s < STEPS; s++) {
    sand.step(field, drive, 0.45);
    if (s % 30 === 0) onProgress(0.15 + (0.85 * s) / STEPS);
  }

  const counts = new Float32Array(G * G);
  for (let p = 0; p < count; p++) {
    const i = Math.min(G - 1, (sand.x[p] * G) | 0);
    const j = Math.min(G - 1, (sand.y[p] * G) | 0);
    counts[j * G + i] += 1;
  }
  onProgress(1);
  return { counts, spawnCells: spawn.length, particles: count };
}

/** Din nisipul așezat (adunat din toate sectoarele) → cerneala inelului (0..1). */
export function finishRing(layout: GlyphLayout, counts: Float32Array, spawnCells: number, particles: number): Float32Array {
  const { G, cell, c, R, ms, rMean, first, second } = geometry(layout);

  // forma inelului (mărgele cu gâturi), cu margine fină
  const mask = new Float32Array(G * G);
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const px = (i + 0.5) * cell;
      const py = (j + 0.5) * cell;
      const dx = px - c;
      const dy = py - c;
      if (Math.abs(Math.hypot(dx, dy) - R) > rMean * 2.2) continue;
      const a = (Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1;
      const k = Math.min(ANG - 1, (a * ANG) | 0);
      const mi = ms[first[k]];
      const mj = ms[second[k]];
      const d = smin(
        Math.hypot(px - mi.x, py - mi.y) - mi.r,
        Math.hypot(px - mj.x, py - mj.y) - mj.r,
        0.5 * Math.min(mi.r, mj.r),
      );
      mask[j * G + i] = smoothstep(cell * 0.75, -cell * 0.75, d);
    }
  }

  const blurred = new Float32Array(G * G);
  const tmp = new Float32Array(G * G);
  boxBlur(counts, tmp, G);
  boxBlur(tmp, blurred, G);
  // prag adaptiv: comparăm cu cât nisip e în jur, nu cu media globală,
  // ca figurile dense (multe linii) să rămână linii, nu doar puncte
  const avg = particles / Math.max(1, spawnCells);
  const local = localMean(blurred, G, Math.round(rMean / cell / 3));
  const ink = new Float32Array(G * G);
  for (let k = 0; k < ink.length; k++) {
    if (mask[k] === 0) continue;
    ink[k] = smoothstep(1.15, 1.75, blurred[k] / Math.max(local[k], 0.35 * avg)) * mask[k];
  }
  return ink;
}

/** Varianta pe un singur fir: tot inelul ca un singur sector. */
export function renderRing(layout: GlyphLayout, terms: CircleTerm[][], onProgress: (p: number) => void = () => {}): Float32Array {
  const s = simulateSector(layout, terms, 0, 1, 1, onProgress);
  return finishRing(layout, s.counts, s.spawnCells, s.particles);
}

/** Media pe o fereastră pătrată de rază rad (cu tabel de sume parțiale). */
function localMean(src: Float32Array, N: number, rad: number): Float32Array {
  const sat = new Float64Array((N + 1) * (N + 1));
  for (let y = 0; y < N; y++) {
    let row = 0;
    for (let x = 0; x < N; x++) {
      row += src[y * N + x];
      sat[(y + 1) * (N + 1) + x + 1] = sat[y * (N + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const y0 = Math.max(0, y - rad);
    const y1 = Math.min(N, y + rad + 1);
    for (let x = 0; x < N; x++) {
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(N, x + rad + 1);
      const sum = sat[y1 * (N + 1) + x1] - sat[y0 * (N + 1) + x1] - sat[y1 * (N + 1) + x0] + sat[y0 * (N + 1) + x0];
      out[y * N + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

function boxBlur(src: Float32Array, dst: Float32Array, N: number): void {
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= N) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= N) continue;
          s += src[yy * N + xx];
          n++;
        }
      }
      dst[y * N + x] = s / n;
    }
  }
}
