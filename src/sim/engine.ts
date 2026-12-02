import type { CircleTerm } from '../physics/circular';
import {
  PlateField,
  activeTerms,
  buildModes,
  manualMode,
  modeFrequency,
  modeLabel,
  type Mode,
  type ModeTerm,
  type Sign,
} from '../physics/plate';
import { Sand } from '../physics/sand';
import { Renderer, type Theme, type ViewMode } from '../render/renderer';

export interface SimParams {
  frequency: number;
  damping: number;
  stiffness: number;
  drive: number;
  drift: number;
  speed: number;
  particleCount: number;
  view: ViewMode;
  manual: boolean;
  n: number;
  m: number;
  sign: Sign;
  paused: boolean;
  sound: boolean;
  volume: number;
}

export const DEFAULT_PARAMS: SimParams = {
  frequency: modeFrequency(2, 6, 1, 25),
  damping: 0.006,
  stiffness: 25,
  drive: 1,
  drift: 0.35,
  speed: 2,
  particleCount: 60000,
  view: 'sand',
  manual: false,
  n: 2,
  m: 6,
  sign: 1,
  paused: false,
  sound: false,
  volume: 0.3,
};

export interface TermInfo {
  label: string;
  weight: number;
  mode: Mode;
}

export interface EngineInfo {
  fps: number;
  intensity: number;
  terms: TermInfo[];
}

export class Engine {
  private params: SimParams;
  private readonly field = new PlateField(256);
  private readonly sand: Sand;
  private readonly renderer: Renderer;
  private modes: Mode[];
  private terms: ModeTerm[] = [];
  private external: CircleTerm[] | null = null;
  private raf = 0;
  private baseDirty = true;
  private frames = 0;
  private fpsTime = 0;
  private fps = 0;
  private infoTime = 0;

  constructor(
    canvas: HTMLCanvasElement,
    params: SimParams,
    private readonly onInfo: (info: EngineInfo) => void,
  ) {
    this.params = params;
    this.renderer = new Renderer(canvas, 800);
    this.sand = new Sand(params.particleCount);
    this.modes = buildModes(params.stiffness);
    this.recomputeField();
  }

  setParams(p: SimParams): void {
    const prev = this.params;
    this.params = p;
    if (p.stiffness !== prev.stiffness) this.modes = buildModes(p.stiffness);
    if (
      p.stiffness !== prev.stiffness ||
      p.frequency !== prev.frequency ||
      p.damping !== prev.damping ||
      p.manual !== prev.manual ||
      p.n !== prev.n ||
      p.m !== prev.m ||
      p.sign !== prev.sign
    ) {
      this.recomputeField();
    }
    if (p.particleCount !== prev.particleCount) this.sand.resize(p.particleCount);
    if (p.view !== prev.view) this.baseDirty = true;
  }

  /** Placa rotundă condusă din afară (melodia live). null = înapoi la placa pătrată din panou. */
  setExternalTerms(terms: CircleTerm[] | null): void {
    this.external = terms;
    this.recomputeField();
  }

  setInkColors(paper: [number, number, number], ink: [number, number, number]): void {
    this.renderer.setInkColors(paper, ink);
    this.baseDirty = true;
  }

  setTheme(theme: Theme): void {
    this.renderer.theme = theme;
    this.baseDirty = true;
  }

  scatter(): void {
    this.sand.scatter();
  }

  shake(): void {
    this.sand.shake(0.03);
  }

  start(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private recomputeField(): void {
    const p = this.params;
    if (this.external) {
      this.terms = [];
      this.field.computeCircle(this.external);
      this.baseDirty = true;
      return;
    }
    if (p.manual) {
      this.terms = [{ mode: manualMode(p.n, p.m, p.sign, p.stiffness), weight: 1 }];
    } else {
      this.terms = activeTerms(p.frequency, this.modes, p.damping);
    }
    this.field.compute(this.terms);
    this.baseDirty = true;
  }

  private loop = (t: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const p = this.params;

    if (!p.paused) {
      for (let s = 0; s < p.speed; s++) this.sand.step(this.field, p.drive, p.drift);
    }
    if (this.baseDirty) {
      this.renderer.buildBase(this.field, p.view);
      this.baseDirty = false;
    }
    this.renderer.draw(p.view === 'field' ? null : this.sand);

    this.frames++;
    if (t - this.fpsTime >= 500) {
      this.fps = (this.frames * 1000) / (t - this.fpsTime);
      this.frames = 0;
      this.fpsTime = t;
    }
    if (t - this.infoTime >= 200) {
      this.infoTime = t;
      this.onInfo({
        fps: this.fps,
        intensity: Math.min(1, this.field.maxAbs / 2),
        terms: this.terms.slice(0, 4).map((term) => ({
          label: modeLabel(term.mode),
          weight: term.weight,
          mode: term.mode,
        })),
      });
    }
  };
}
