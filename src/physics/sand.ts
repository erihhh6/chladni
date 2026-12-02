/** Orice câmp de vibrație pe care poate sta nisipul (placa pătrată sau inelul). */
export interface SandField {
  size: number;
  amp: Float32Array;
  gx: Float32Array;
  gy: Float32Array;
  maxAbs: number;
}

/**
 * Simularea grăunțelor de nisip.
 *
 * La fiecare pas, fiecare grăunte primește un impuls aleator proporțional
 * cu amplitudinea locală a plăcii |u|. Unde placa vibrează tare, nisipul
 * „sare” și se împrăștie; lângă liniile nodale (u ≈ 0) rămâne pe loc.
 * Așa se adună singur pe liniile nodale. Un termen mic de drift în jos
 * pe gradientul lui u² grăbește așezarea.
 */

const KICK = 0.008;
const BASE_JITTER = 0.012;
const FRICTION = 0.82;
const DRIFT_SCALE = 0.0008;

export class Sand {
  count = 0;
  x = new Float32Array(0);
  y = new Float32Array(0);
  vx = new Float32Array(0);
  vy = new Float32Array(0);
  private seed = 0x9e3779b9 | 0;

  constructor(count: number) {
    this.resize(count);
  }

  private rand(): number {
    let s = this.seed;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.seed = s;
    return (s >>> 0) / 4294967296;
  }

  /** Schimbă numărul de grăunțe, păstrându-le pe cele existente. */
  resize(count: number): void {
    const keep = Math.min(count, this.count);
    const x = new Float32Array(count);
    const y = new Float32Array(count);
    x.set(this.x.subarray(0, keep));
    y.set(this.y.subarray(0, keep));
    for (let p = keep; p < count; p++) {
      x[p] = this.rand();
      y[p] = this.rand();
    }
    this.x = x;
    this.y = y;
    this.vx = new Float32Array(count);
    this.vy = new Float32Array(count);
    this.count = count;
  }

  /** Presară nisipul uniform pe toată placa. */
  scatter(): void {
    for (let p = 0; p < this.count; p++) {
      this.x[p] = this.rand();
      this.y[p] = this.rand();
      this.vx[p] = 0;
      this.vy[p] = 0;
    }
  }

  /** O lovitură în placă: toate grăunțele primesc un impuls. */
  shake(strength = 0.02): void {
    for (let p = 0; p < this.count; p++) {
      this.vx[p] += (this.rand() - 0.5) * strength;
      this.vy[p] += (this.rand() - 0.5) * strength;
    }
  }

  step(field: SandField, drive: number, drift: number): void {
    const G = field.size;
    const s = G - 1;
    const { amp, gx, gy } = field;
    const { x, y, vx, vy } = this;
    const kickScale = KICK * drive;
    const jitter = BASE_JITTER * drive * Math.min(1, field.maxAbs / 2);
    const driftK = DRIFT_SCALE * drift * drive;
    let seed = this.seed;

    for (let p = 0; p < this.count; p++) {
      let px = x[p];
      let py = y[p];

      const fx = px * s;
      const fy = py * s;
      let i = fx | 0;
      let j = fy | 0;
      if (i >= s) i = s - 1;
      if (j >= s) j = s - 1;
      const tx = fx - i;
      const ty = fy - j;
      const k = j * G + i;

      // amplitudinea locală, interpolare biliniară
      const a =
        (amp[k] * (1 - tx) + amp[k + 1] * tx) * (1 - ty) +
        (amp[k + G] * (1 - tx) + amp[k + G + 1] * tx) * ty;
      const kn = tx < 0.5 ? (ty < 0.5 ? k : k + G) : ty < 0.5 ? k + 1 : k + G + 1;

      const kick = kickScale * (a < 2.5 ? a : 2.5) + jitter * 0.1;

      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const r1 = (seed >>> 0) / 4294967296 - 0.5;
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const r2 = (seed >>> 0) / 4294967296 - 0.5;

      let nvx = vx[p] * FRICTION + r1 * kick - gx[kn] * driftK;
      let nvy = vy[p] * FRICTION + r2 * kick - gy[kn] * driftK;

      px += nvx;
      py += nvy;

      // grăunțele ricoșează din marginile plăcii
      if (px < 0) {
        px = -px;
        nvx = -nvx * 0.5;
      } else if (px > 1) {
        px = 2 - px;
        nvx = -nvx * 0.5;
      }
      if (py < 0) {
        py = -py;
        nvy = -nvy * 0.5;
      } else if (py > 1) {
        py = 2 - py;
        nvy = -nvy * 0.5;
      }
      if (px < 0) px = 0;
      else if (px > 0.99999) px = 0.99999;
      if (py < 0) py = 0;
      else if (py > 0.99999) py = 0.99999;

      x[p] = px;
      y[p] = py;
      vx[p] = nvx;
      vy[p] = nvy;
    }

    this.seed = seed;
  }
}
