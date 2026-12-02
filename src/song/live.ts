import { circleKey, type CircleTerm } from '../physics/circular';
import { chromaFeatures, pitchClassBins } from './analysis';
import { figureTerms, OUTER_RANGE } from './figure';

/**
 * Placa „live”: în timp ce melodia cântă, citim spectrul curent, găsim nota
 * dominantă și strălucirea, și construim figura la fel ca la analiză.
 * Ponderile sunt netezite în timp, ca nisipul să apuce să deseneze ceva.
 */
export class LiveMapper {
  private readonly db: Float32Array<ArrayBuffer>;
  private readonly pcs: Int8Array;
  private readonly binHz: number;
  private readonly chroma = new Float32Array(12);
  private readonly smooth = new Map<string, CircleTerm>();

  constructor(
    private readonly analyser: AnalyserNode,
    private readonly centroidRange: [number, number],
  ) {
    this.db = new Float32Array(analyser.frequencyBinCount);
    this.binHz = analyser.context.sampleRate / analyser.fftSize;
    this.pcs = pitchClassBins(analyser.frequencyBinCount, this.binHz, 80, 2000);
  }

  terms(): CircleTerm[] {
    const { analyser, db, pcs, chroma, binHz } = this;
    analyser.getFloatFrequencyData(db);
    chroma.fill(0);
    let loudest = -Infinity;
    let sw = 0;
    let sf = 0;
    for (let b = 1; b < db.length; b++) {
      if (db[b] > loudest) loudest = db[b];
      const m = db[b] > -140 ? Math.pow(10, db[b] / 20) : 0;
      sw += m;
      sf += m * b * binHz;
      if (pcs[b] >= 0) chroma[pcs[b]] += m * m;
    }

    const target = new Map<string, CircleTerm>();
    if (loudest > -75 && sw > 0) {
      const [lo, hi] = this.centroidRange;
      const centroid = sf / sw;
      const brightness = (Math.log(centroid) - Math.log(lo)) / (Math.log(hi) - Math.log(lo) || 1);
      const { pitchClass, harmony } = chromaFeatures(chroma);
      for (const t of figureTerms({ pitchClass, harmony, brightness, silent: false }, OUTER_RANGE)) {
        target.set(circleKey(t.mode), t);
      }
    }

    // netezire: fiecare mod urcă sau coboară lin spre ponderea țintă
    for (const [key, t] of target) {
      if (!this.smooth.has(key)) this.smooth.set(key, { mode: t.mode, weight: 0 });
    }
    for (const [key, s] of this.smooth) {
      const goal = target.get(key)?.weight ?? 0;
      s.weight += (goal - s.weight) * 0.25;
      if (s.weight < 0.02 && goal === 0) this.smooth.delete(key);
    }
    return [...this.smooth.values()].map((t) => ({ mode: t.mode, weight: t.weight }));
  }
}
