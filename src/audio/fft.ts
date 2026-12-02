/** FFT radix-2 simplă, cu fereastră Hann, care întoarce magnitudinile. */
export class FFT {
  readonly size: number;
  private readonly rev: Uint32Array;
  private readonly cos: Float32Array;
  private readonly sin: Float32Array;
  private readonly win: Float32Array;
  private readonly re: Float32Array;
  private readonly im: Float32Array;

  constructor(size: number) {
    if (size & (size - 1)) throw new Error('Dimensiunea FFT trebuie să fie putere a lui 2');
    this.size = size;
    const bits = Math.log2(size);
    this.rev = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float32Array(size / 2);
    this.sin = new Float32Array(size / 2);
    for (let k = 0; k < size / 2; k++) {
      this.cos[k] = Math.cos((2 * Math.PI * k) / size);
      this.sin[k] = Math.sin((2 * Math.PI * k) / size);
    }
    this.win = new Float32Array(size);
    for (let i = 0; i < size; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
    this.re = new Float32Array(size);
    this.im = new Float32Array(size);
  }

  /** Magnitudinile cadrului input[offset .. offset+size) în out (lungime size/2 + 1). */
  magnitudes(input: Float32Array, offset: number, out: Float32Array): void {
    const N = this.size;
    const { re, im, rev, win, cos, sin } = this;
    for (let i = 0; i < N; i++) {
      const idx = offset + i;
      const v = idx >= 0 && idx < input.length ? input[idx] : 0;
      re[rev[i]] = v * win[i];
      im[rev[i]] = 0;
    }
    for (let len = 2; len <= N; len <<= 1) {
      const half = len >> 1;
      const step = N / len;
      for (let i = 0; i < N; i += len) {
        for (let j = 0; j < half; j++) {
          const k = j * step;
          const wr = cos[k];
          const wi = -sin[k];
          const a = i + j;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    const scale = 2 / N;
    for (let k = 0; k <= N / 2; k++) out[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * scale;
  }
}
