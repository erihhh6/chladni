import { evalCircle, type CircleTerm } from './circular';

/**
 * Fizica plăcii Chladni (placă pătrată, margini libere, aproximarea Ritz).
 *
 * Forma unui mod (n, m) pe domeniul [0,1]²:
 *   u(x,y) = cos(nπx)·cos(mπy) ± cos(mπx)·cos(nπy)
 *
 * Frecvența proprie a modului:  f = C · (n² + m²)
 * Combinațiile „+” și „−” au în realitate frecvențe ușor diferite,
 * așa că le despărțim cu un mic procent (MODE_SPLIT).
 */

export const MAX_INDEX = 20;
export const MODE_SPLIT = 0.04;
export const F_MIN = 10;
export const F_MAX = 12000;

export type Sign = 1 | -1;

export interface Mode {
  n: number;
  m: number;
  sign: Sign;
  freq: number;
}

export interface ModeTerm {
  mode: Mode;
  weight: number;
}

export function modeFrequency(n: number, m: number, sign: Sign, stiffness: number): number {
  const base = stiffness * (n * n + m * m);
  return n === m ? base : base * (1 + sign * MODE_SPLIT);
}

/** Toate modurile distincte până la MAX_INDEX, sortate după frecvență. */
export function buildModes(stiffness: number): Mode[] {
  const modes: Mode[] = [];
  for (let n = 0; n <= MAX_INDEX; n++) {
    for (let m = n; m <= MAX_INDEX; m++) {
      if (n === 0 && m === 0) continue; // mod rigid, nu vibrează
      if (n === m) {
        modes.push({ n, m, sign: 1, freq: modeFrequency(n, m, 1, stiffness) });
      } else {
        modes.push({ n, m, sign: 1, freq: modeFrequency(n, m, 1, stiffness) });
        modes.push({ n, m, sign: -1, freq: modeFrequency(n, m, -1, stiffness) });
      }
    }
  }
  return modes.sort((a, b) => a.freq - b.freq);
}

/** Modul ales manual, corectat pentru cazurile degenerate. */
export function manualMode(n: number, m: number, sign: Sign, stiffness: number): Mode {
  if (n === 0 && m === 0) m = 1;
  const s: Sign = n === m ? 1 : sign; // cu n = m, combinația „−” e identic zero
  return { n, m, sign: s, freq: modeFrequency(n, m, s, stiffness) };
}

/**
 * Răspunsul unui oscilator amortizat excitat la frecvența f,
 * normalizat astfel încât la rezonanță (f = fk) valoarea să fie 1.
 * Scade spre 0 departe de rezonanță, de ambele părți.
 */
export function response(f: number, fk: number, gamma: number): number {
  const d = f * f - fk * fk;
  const g = gamma * f * fk;
  return g / Math.sqrt(d * d + g * g);
}

/** Modurile care contează la frecvența f, ordonate după pondere. */
export function activeTerms(
  f: number,
  modes: Mode[],
  gamma: number,
  threshold = 0.03,
  maxTerms = 24,
): ModeTerm[] {
  const terms: ModeTerm[] = [];
  for (const mode of modes) {
    const weight = response(f, mode.freq, gamma);
    if (weight >= threshold) terms.push({ mode, weight });
  }
  terms.sort((a, b) => b.weight - a.weight);
  return terms.slice(0, maxTerms);
}

export function modeLabel(mode: Mode): string {
  if (mode.n === mode.m) return `(${mode.n}, ${mode.m})`;
  return `(${mode.n}, ${mode.m}) ${mode.sign > 0 ? '+' : '−'}`;
}

/**
 * Câmpul de deplasare al plăcii, eșantionat pe o grilă G×G.
 * Păstrăm u, |u| și gradientul lui u² (normalizat), folosite de nisip.
 */
export class PlateField {
  readonly size: number;
  readonly u: Float32Array;
  readonly amp: Float32Array;
  readonly gx: Float32Array;
  readonly gy: Float32Array;
  maxAbs = 0;
  private readonly cosTab: Float32Array;

  constructor(size = 256) {
    this.size = size;
    const n = size * size;
    this.u = new Float32Array(n);
    this.amp = new Float32Array(n);
    this.gx = new Float32Array(n);
    this.gy = new Float32Array(n);
    this.cosTab = new Float32Array((MAX_INDEX + 1) * size);
    for (let k = 0; k <= MAX_INDEX; k++) {
      for (let i = 0; i < size; i++) {
        this.cosTab[k * size + i] = Math.cos((k * Math.PI * i) / (size - 1));
      }
    }
  }

  /** Câmpul unei plăci rotunde (moduri Bessel), înscrisă în grilă. */
  computeCircle(terms: CircleTerm[]): void {
    const G = this.size;
    const u = this.u;
    for (let j = 0; j < G; j++) {
      const y = j / (G - 1) - 0.5;
      for (let i = 0; i < G; i++) {
        const x = i / (G - 1) - 0.5;
        u[j * G + i] = terms.length ? evalCircle(terms, 2 * Math.hypot(x, y), Math.atan2(x, -y)) : 0;
      }
    }
    this.finish();
  }

  compute(terms: ModeTerm[]): void {
    const G = this.size;
    const { u, cosTab: tab } = this;
    u.fill(0);

    // u(x,y) = Σ w · [cos(nπx)cos(mπy) + s·cos(mπx)cos(nπy)]
    for (const { mode, weight } of terms) {
      const cn = mode.n * G;
      const cm = mode.m * G;
      const sw = mode.sign * weight;
      for (let j = 0; j < G; j++) {
        const ym = tab[cm + j] * weight;
        const yn = tab[cn + j] * sw;
        const row = j * G;
        for (let i = 0; i < G; i++) {
          u[row + i] += tab[cn + i] * ym + tab[cm + i] * yn;
        }
      }
    }

    this.finish();
  }

  /** |u|, gradientul lui u² și normalizarea, comune ambelor plăci. */
  private finish(): void {
    const G = this.size;
    const { u, amp, gx, gy } = this;
    let maxAbs = 0;
    for (let k = 0; k < u.length; k++) {
      const a = Math.abs(u[k]);
      amp[k] = a;
      if (a > maxAbs) maxAbs = a;
    }

    // ∇(u²) = 2u·∇u, cu diferențe centrale
    const h = 1 / (G - 1);
    let maxG = 0;
    for (let j = 0; j < G; j++) {
      const j0 = j > 0 ? j - 1 : j;
      const j1 = j < G - 1 ? j + 1 : j;
      for (let i = 0; i < G; i++) {
        const i0 = i > 0 ? i - 1 : i;
        const i1 = i < G - 1 ? i + 1 : i;
        const k = j * G + i;
        const ux = (u[j * G + i1] - u[j * G + i0]) / ((i1 - i0) * h);
        const uy = (u[j1 * G + i] - u[j0 * G + i]) / ((j1 - j0) * h);
        const ax = 2 * u[k] * ux;
        const ay = 2 * u[k] * uy;
        gx[k] = ax;
        gy[k] = ay;
        const mag = ax * ax + ay * ay;
        if (mag > maxG) maxG = mag;
      }
    }
    maxG = Math.sqrt(maxG);

    // gradient normalizat, atenuat când placa vibrează slab (în afara rezonanței)
    const scale = maxG > 0 ? Math.min(1, maxAbs / 2) / maxG : 0;
    for (let k = 0; k < gx.length; k++) {
      gx[k] *= scale;
      gy[k] *= scale;
    }

    this.maxAbs = maxAbs;
  }
}
