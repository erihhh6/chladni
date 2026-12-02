import type { CircleTerm } from '../physics/circular';
import type { AudioAnalysis } from './analysis';
import type { GlyphLayout } from './glyph';
import type { SectorResult } from './ring';

/** single = un inel cu cele 16 momente; dual = plus un inel interior cu basul */
export type RingMode = 'single' | 'dual';

export interface SongResult extends AudioAnalysis {
  name: string;
  /** primit printr-un link: avem simbolul, dar nu și melodia */
  shared: boolean;
  /** miniaturile celor 16 figuri (cerneală 0..1, TILE×TILE) */
  tiles: Float32Array[];
  /** cerneala simbolului (0..1) pe grila RING_GRID², pentru fiecare variantă */
  inks: Record<RingMode, Float32Array>;
  layout: GlyphLayout;
  innerLayout: GlyphLayout;
}

export type TaskRequest =
  | { id: number; task: 'analyze'; samples: Float32Array; sampleRate: number }
  | { id: number; task: 'sector'; layout: GlyphLayout; terms: CircleTerm[][]; a0: number; a1: number; seed: number }
  | { id: number; task: 'finish'; layout: GlyphLayout; counts: Float32Array; spawnCells: number; particles: number };

export type TaskResult = AudioAnalysis | SectorResult | Float32Array;

export type TaskResponse =
  | { id: number; type: 'progress'; progress: number }
  | { id: number; type: 'result'; value: TaskResult }
  | { id: number; type: 'error'; message: string };
