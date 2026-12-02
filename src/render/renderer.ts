import type { PlateField } from '../physics/plate';
import type { Sand } from '../physics/sand';

export type ViewMode = 'sand' | 'field' | 'both';
/** dark = placă de metal cu nisip; ink = hârtie cu cerneală (pentru simbol) */
export type Theme = 'dark' | 'ink';

const SAND: [number, number, number] = [240, 218, 172];
const PAPER: [number, number, number] = [246, 243, 236];
const INK: [number, number, number] = [14, 13, 12];
const WARM: [number, number, number] = [255, 138, 64];
const COOL: [number, number, number] = [72, 146, 255];

function pack(r: number, g: number, b: number): number {
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

/** Fundalul plăcii: metal închis, cu vignetă și puțin zgomot. */
function makePlate(res: number): Uint32Array {
  const out = new Uint32Array(res * res);
  let seed = 12345;
  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      const dx = x / res - 0.5;
      const dy = y / res - 0.5;
      const shade = 1 - Math.sqrt(dx * dx + dy * dy) * 0.55;
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const noise = ((seed >> 16) / 32768 - 0.5) * 5;
      const edge = x < 2 || y < 2 || x >= res - 2 || y >= res - 2 ? 22 : 0;
      const r = Math.max(0, Math.min(255, 34 * shade + noise + edge)) | 0;
      const g = Math.max(0, Math.min(255, 36 * shade + noise + edge)) | 0;
      const b = Math.max(0, Math.min(255, 42 * shade + noise + edge)) | 0;
      out[y * res + x] = pack(r, g, b);
    }
  }
  return out;
}

export class Renderer {
  readonly res: number;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly image: ImageData;
  private readonly buf: Uint32Array;
  private readonly base: Uint32Array;
  private readonly plate: Uint32Array;
  private readonly paper: Uint32Array;
  private inkColor: [number, number, number] = INK;
  theme: Theme = 'dark';

  constructor(canvas: HTMLCanvasElement, res = 800) {
    this.res = res;
    canvas.width = res;
    canvas.height = res;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponibil');
    this.ctx = ctx;
    this.image = ctx.createImageData(res, res);
    this.buf = new Uint32Array(this.image.data.buffer);
    this.base = new Uint32Array(res * res);
    this.plate = makePlate(res);
    this.paper = new Uint32Array(res * res).fill(pack(PAPER[0], PAPER[1], PAPER[2]));
  }

  /** Culorile pentru tema „ink” (hârtia și cerneala simbolului). */
  setInkColors(paper: [number, number, number], ink: [number, number, number]): void {
    this.paper.fill(pack(paper[0], paper[1], paper[2]));
    this.inkColor = ink;
  }

  /** Recalculează stratul de fundal (placa sau harta de amplitudine). */
  buildBase(field: PlateField, view: ViewMode): void {
    const { res, base, plate } = this;
    if (this.theme === 'ink') {
      base.set(this.paper);
      return;
    }
    if (view === 'sand') {
      base.set(plate);
      return;
    }
    const strength = view === 'field' ? 1 : 0.45;
    const G = field.size;
    const u = field.u;
    const s = (G - 1) / (res - 1);
    for (let py = 0; py < res; py++) {
      const fy = py * s;
      let j = fy | 0;
      if (j > G - 2) j = G - 2;
      const ty = fy - j;
      for (let px = 0; px < res; px++) {
        const fx = px * s;
        let i = fx | 0;
        if (i > G - 2) i = G - 2;
        const tx = fx - i;
        const k = j * G + i;
        const v =
          (u[k] * (1 - tx) + u[k + 1] * tx) * (1 - ty) +
          (u[k + G] * (1 - tx) + u[k + G + 1] * tx) * ty;
        const t = Math.pow(Math.min(1, Math.abs(v) / 2), 0.7) * strength;
        const idx = py * res + px;
        const p = plate[idx];
        const br = p & 255;
        const bg = (p >> 8) & 255;
        const bb = (p >> 16) & 255;
        const c = v >= 0 ? WARM : COOL;
        base[idx] = pack(
          (br + (c[0] - br) * t) | 0,
          (bg + (c[1] - bg) * t) | 0,
          (bb + (c[2] - bb) * t) | 0,
        );
      }
    }
  }

  draw(sand: Sand | null): void {
    const { buf, res } = this;
    buf.set(this.base);
    if (sand) {
      const { x, y, count } = sand;
      const [sr, sg, sb] = this.theme === 'ink' ? this.inkColor : SAND;
      const k = this.theme === 'ink' ? 0.35 : 0.6;
      for (let p = 0; p < count; p++) {
        const idx = ((y[p] * res) | 0) * res + ((x[p] * res) | 0);
        const pix = buf[idx];
        let r = pix & 255;
        let g = (pix >> 8) & 255;
        let b = (pix >> 16) & 255;
        r += ((sr - r) * k) | 0;
        g += ((sg - g) * k) | 0;
        b += ((sb - b) * k) | 0;
        buf[idx] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
      }
    }
    this.ctx.putImageData(this.image, 0, 0);
  }
}
