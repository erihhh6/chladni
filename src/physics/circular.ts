/**
 * Placa rotundă (ca discurile de metal vibrate cu arcușul pe margine).
 *
 * Un mod al plăcii circulare arată așa, în coordonate polare (r, θ), cu r ∈ [0, 1]:
 *   u(r, θ) = J_n(α · r) · cos(n · θ)
 *
 *  - J_n e funcția Bessel de ordin n: dă inelele concentrice
 *  - cos(nθ) dă n „diametre nodale”: figura are simetrie de n ori
 *  - α e ales astfel încât marginea să fie liberă (J_n'(α) = 0),
 *    iar al s-lea α dă al s-lea mod: cu cât α e mai mare, cu atât mai multe inele
 */

export const N_MAX = 16;
const X_MAX = 40;
const XS = 4096;
const tables: (Float32Array | undefined)[] = [];

/** Tabel cu J_n(x) pe [0, X_MAX], calculat o singură dată (integrala lui Bessel). */
function table(n: number): Float32Array {
  let t = tables[n];
  if (t) return t;
  t = new Float32Array(XS + 1);
  const K = 384; // pași Simpson pe [0, π]
  for (let i = 0; i <= XS; i++) {
    const x = (i / XS) * X_MAX;
    let s = 0;
    for (let k = 0; k <= K; k++) {
      const tau = (Math.PI * k) / K;
      const w = k === 0 || k === K ? 1 : k % 2 ? 4 : 2;
      s += w * Math.cos(n * tau - x * Math.sin(tau));
    }
    t[i] = (s * (Math.PI / K)) / 3 / Math.PI;
  }
  tables[n] = t;
  return t;
}

export function besselJ(n: number, x: number): number {
  const t = table(n);
  const f = Math.min(XS - 1e-6, Math.max(0, (x / X_MAX) * XS));
  const i = f | 0;
  return t[i] + (t[i + 1] - t[i]) * (f - i);
}

export interface CircleMode {
  /** de câte ori se repetă figura în jurul centrului */
  n: number;
  /** al câtelea mod radial (1 = cele mai puține inele) */
  s: number;
  alpha: number;
  /** amplitudinea maximă, ca toate modurile să cântărească la fel */
  norm: number;
}

export interface CircleTerm {
  mode: CircleMode;
  weight: number;
}

const modeCache: (CircleMode[] | undefined)[] = [];

/** Modurile de ordin n, în ordinea lui α (zerourile lui J_n'). */
export function circleModes(n: number): CircleMode[] {
  let list = modeCache[n];
  if (list) return list;
  const t = table(n);
  list = [];
  const step = X_MAX / XS;
  for (let i = 2; i < XS - 1; i++) {
    const d0 = t[i] - t[i - 1];
    const d1 = t[i + 1] - t[i];
    if (i * step > 0.5 && ((d0 > 0 && d1 <= 0) || (d0 < 0 && d1 >= 0))) {
      const alpha = i * step;
      if (alpha > 36) break;
      let norm = 0;
      for (let j = 0; j <= i; j++) norm = Math.max(norm, Math.abs(t[j]));
      list.push({ n, s: list.length + 1, alpha, norm: norm || 1 });
    }
  }
  modeCache[n] = list;
  return list;
}

/** Modul de ordin n cu α cât mai aproape de țintă (diferit de `avoid`). */
export function closestMode(n: number, alphaTarget: number, avoid?: CircleMode): CircleMode {
  const list = circleModes(n);
  let best = list[0];
  let bestD = Infinity;
  for (const m of list) {
    if (avoid && m.n === avoid.n && m.s === avoid.s) continue;
    const d = Math.abs(m.alpha - alphaTarget);
    if (d < bestD) {
      bestD = d;
      best = m;
    }
  }
  return best;
}

/** Vibrația plăcii rotunde în punctul (r, θ). */
export function evalCircle(terms: CircleTerm[], r: number, theta: number): number {
  let v = 0;
  for (const { mode, weight } of terms) {
    const radial = besselJ(mode.n, mode.alpha * r) / mode.norm;
    v += weight * radial * (mode.n === 0 ? 1 : Math.cos(mode.n * theta));
  }
  return v;
}

export function circleKey(m: CircleMode): string {
  return `${m.n}:${m.s}`;
}
