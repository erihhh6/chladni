import { INNER_MOMENTS, MOMENTS, type AudioAnalysis } from './analysis';
import { figureTerms, INNER_RANGE, OUTER_RANGE } from './figure';
import { extractTiles, innerLayout, outerLayout, type GlyphLayout } from './glyph';
import type { WorkerPool } from './pool';
import { RING_GRID, type SectorResult } from './ring';
import type { CircleTerm } from '../physics/circular';
import type { SongResult } from './types';

/**
 * Din trăsăturile unei melodii → simbolul complet.
 * Fiecare inel e împărțit în sectoare simulate în paralel pe toate nucleele,
 * apoi nisipul din sectoare e adunat și transformat în cerneală.
 */

async function ring(
  pool: WorkerPool,
  layout: GlyphLayout,
  terms: CircleTerm[][],
  sectors: number,
  seedBase: number,
  onProgress: (p: number) => void,
): Promise<Float32Array> {
  const progress = new Array(sectors).fill(0);
  const parts = await Promise.all(
    Array.from({ length: sectors }, (_, k) =>
      pool.run<SectorResult>(
        { task: 'sector', layout, terms, a0: k / sectors, a1: (k + 1) / sectors, seed: seedBase + k },
        [],
        (p) => {
          progress[k] = p;
          onProgress(progress.reduce((a, b) => a + b, 0) / sectors);
        },
      ),
    ),
  );
  const counts = parts[0].counts;
  let spawnCells = parts[0].spawnCells;
  let particles = parts[0].particles;
  for (const part of parts.slice(1)) {
    for (let i = 0; i < counts.length; i++) counts[i] += part.counts[i];
    spawnCells += part.spawnCells;
    particles += part.particles;
  }
  return pool.run<Float32Array>({ task: 'finish', layout, counts, spawnCells, particles }, [counts.buffer]);
}

export async function generateSymbol(
  pool: WorkerPool,
  analysis: AudioAnalysis,
  meta: { name: string; shared: boolean },
  onProgress: (p: number) => void,
): Promise<SongResult> {
  const outerTerms = analysis.outer.map((f) => figureTerms(f, OUTER_RANGE));
  const innerTerms = analysis.inner.map((f) => figureTerms(f, INNER_RANGE));
  const layout = outerLayout();
  const inLayout = innerLayout(layout, INNER_MOMENTS);

  // inelul exterior e mai mare, deci primește mai multe sectoare
  const outerSectors = Math.max(2, pool.size);
  const innerSectors = Math.max(2, Math.ceil(pool.size / 2));
  let pOuter = 0;
  let pInner = 0;
  const report = () => onProgress(0.75 * pOuter + 0.25 * pInner);
  const [outerInk, innerInk] = await Promise.all([
    ring(pool, layout, outerTerms, outerSectors, 1, (p) => ((pOuter = p), report())),
    ring(pool, inLayout, innerTerms, innerSectors, 101, (p) => ((pInner = p), report())),
  ]);

  const tiles = extractTiles(outerInk, RING_GRID, layout);
  const dualInk = new Float32Array(outerInk.length);
  for (let k = 0; k < dualInk.length; k++) dualInk[k] = Math.max(outerInk[k], innerInk[k]);

  return {
    ...analysis,
    ...meta,
    tiles,
    inks: { single: outerInk, dual: dualInk },
    layout,
    innerLayout: inLayout,
  };
}

/** O „analiză” fără melodie, doar cu trăsăturile (pentru simbolurile primite prin link). */
export function analysisFromFeatures(outer: AudioAnalysis['outer'], inner: AudioAnalysis['inner']): AudioAnalysis {
  const boundaries = Array.from({ length: MOMENTS + 1 }, (_, i) => i);
  const innerBoundaries = Array.from({ length: INNER_MOMENTS + 1 }, (_, i) => (i * MOMENTS) / INNER_MOMENTS);
  return {
    duration: MOMENTS,
    moments: boundaries.slice(0, MOMENTS).map((b) => b + 0.5),
    boundaries,
    innerBoundaries,
    envelope: new Float32Array(2),
    loudness: outer.map(() => 1),
    outer,
    inner,
    centroidRange: [500, 3000],
  };
}
