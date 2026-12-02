import { FFT } from '../audio/fft';
import { quantize, type Features } from './figure';

/**
 * Analiza melodiei:
 *  1. spectrograma (FFT pe ferestre scurte de ~0.1 s)
 *  2. pentru fiecare fereastră: „chroma” (cât de tare sună fiecare din cele 12 note),
 *     strălucirea (centroidul spectral), volumul, atacurile, iar separat basul
 *  3. momentele: locurile unde muzica se schimbă cu adevărat (altă armonie,
 *     alt volum, alt timbru), aliniate pe cel mai apropiat atac
 *  4. trăsăturile fiecărui moment → figura plăcii (vezi figure.ts)
 */

export const MOMENTS = 16;
export const INNER_MOMENTS = 32;

const FFT_SIZE = 2048;
const HOP = 512;
const MOMENT_FRAMES = 20; // ~0.45 s de sunet după fiecare moment, la 22 kHz
const BLOCK = 8; // ferestre per bloc pentru detecția schimbărilor (~0.19 s)
const NOVELTY_W = 16; // blocuri de fiecare parte (~3 s)

/** Pentru fiecare bin FFT: nota (0..11) sau -1 dacă e în afara gamei. */
export function pitchClassBins(binCount: number, binHz: number, lo: number, hi: number): Int8Array {
  const out = new Int8Array(binCount).fill(-1);
  for (let b = 1; b < binCount; b++) {
    const f = b * binHz;
    if (f < lo || f > hi) continue;
    const midi = 69 + 12 * Math.log2(f / 440);
    out[b] = ((Math.round(midi) % 12) + 12) % 12;
  }
  return out;
}

/** Nota dominantă și cât de „acord” e sunetul, dintr-un vector chroma. */
export function chromaFeatures(chroma: ArrayLike<number>): { pitchClass: number; harmony: number; energy: number } {
  let best = 0;
  let second = 0;
  let pc = 0;
  let energy = 0;
  for (let i = 0; i < 12; i++) {
    const v = chroma[i];
    energy += v;
    if (v > best) {
      second = best;
      best = v;
      pc = i;
    } else if (v > second) second = v;
  }
  return { pitchClass: pc, harmony: best > 0 ? second / best : 0, energy };
}

export interface AudioAnalysis {
  duration: number;
  /** momentele alese, în secunde */
  moments: number[];
  /** granițele feliilor din inel (MOMENTS + 1 valori), în secunde */
  boundaries: number[];
  /** volumul melodiei în timp, normalizat 0..1, eșantionat uniform pe [0, duration] */
  envelope: Float32Array;
  /** volumul (0..1) în fiecare moment */
  loudness: number[];
  /** trăsăturile celor 16 momente (inelul exterior) */
  outer: Features[];
  /** trăsăturile basului pe 32 de felii (inelul interior) */
  inner: Features[];
  /** granițele feliilor din inelul interior (INNER_MOMENTS + 1 valori), în secunde */
  innerBoundaries: number[];
  /** strălucirea tipică a melodiei (Hz, percentilele 10 și 90), pentru placa live */
  centroidRange: [number, number];
}

function rankOf(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const ranks = new Array<number>(values.length);
  order.forEach(([, i], r) => (ranks[i] = values.length > 1 ? r / (values.length - 1) : 0.5));
  return ranks;
}

export function analyzeAudio(
  samples: Float32Array,
  sampleRate: number,
  onProgress: (p: number) => void = () => {},
): AudioAnalysis {
  const fft = new FFT(FFT_SIZE);
  const nb = FFT_SIZE / 2 + 1;
  const binHz = sampleRate / FFT_SIZE;
  const frames = Math.max(1, Math.floor((samples.length - FFT_SIZE) / HOP) + 1);
  const duration = samples.length / sampleRate;
  const frameTime = (f: number) => Math.min(duration, (f * HOP + FFT_SIZE / 2) / sampleRate);
  const timeFrame = (t: number) => Math.min(frames - 1, Math.max(0, Math.round((t * sampleRate - FFT_SIZE / 2) / HOP)));

  const pcMain = pitchClassBins(nb, binHz, 80, 2000);
  const pcBass = pitchClassBins(nb, binHz, 35, 260);

  const rms = new Float32Array(frames);
  const flux = new Float32Array(frames);
  const centroid = new Float32Array(frames);
  const chroma = new Float32Array(frames * 12);
  const bassChroma = new Float32Array(frames * 12);
  const bassEnergy = new Float32Array(frames);
  const spec = new Float32Array(nb);
  const prevLog = new Float32Array(nb);

  // 1–2. spectrograma și trăsăturile pe fiecare fereastră
  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    fft.magnitudes(samples, off, spec);

    let e = 0;
    const end = Math.min(samples.length, off + FFT_SIZE);
    for (let i = off; i < end; i++) e += samples[i] * samples[i];
    rms[f] = Math.sqrt(e / FFT_SIZE);

    let fl = 0;
    let sw = 0;
    let sf = 0;
    let be = 0;
    for (let b = 1; b < nb; b++) {
      const m = spec[b];
      const lm = Math.log1p(1000 * m);
      const d = lm - prevLog[b];
      if (d > 0) fl += d;
      prevLog[b] = lm;
      sw += m;
      sf += m * b * binHz;
      const p = m * m;
      if (pcMain[b] >= 0) chroma[f * 12 + pcMain[b]] += p;
      if (pcBass[b] >= 0) {
        bassChroma[f * 12 + pcBass[b]] += p;
        be += p;
      }
    }
    flux[f] = f === 0 ? 0 : fl;
    centroid[f] = sw > 0 ? sf / sw : 0;
    bassEnergy[f] = be;
    if (f % 256 === 0) onProgress((0.8 * f) / frames);
  }

  // tăiem liniștea de la început și sfârșit
  let maxRms = 0;
  for (let f = 0; f < frames; f++) if (rms[f] > maxRms) maxRms = rms[f];
  let start = 0;
  let end = frames - 1;
  if (maxRms > 0) {
    while (start < end && rms[start] < maxRms * 0.05) start++;
    while (end > start && rms[end] < maxRms * 0.05) end--;
  }

  // 3. detecția schimbărilor: comparăm ce e înainte și după fiecare punct
  const blocks = Math.ceil(frames / BLOCK);
  const DIM = 14;
  const feat = new Float32Array(blocks * DIM);
  const blockFlux = new Float32Array(blocks);
  for (let b = 0; b < blocks; b++) {
    const f0 = b * BLOCK;
    const f1 = Math.min(frames, f0 + BLOCK);
    const v = feat.subarray(b * DIM, b * DIM + DIM);
    let r = 0;
    let c = 0;
    for (let f = f0; f < f1; f++) {
      for (let i = 0; i < 12; i++) v[i] += chroma[f * 12 + i];
      r += rms[f];
      c += centroid[f];
      blockFlux[b] = Math.max(blockFlux[b], flux[f]);
    }
    let norm = 0;
    for (let i = 0; i < 12; i++) norm += v[i] * v[i];
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < 12; i++) v[i] /= norm;
    v[12] = Math.log1p((50 * r) / (f1 - f0) / (maxRms || 1)) * 0.8;
    v[13] = Math.log2(1 + c / (f1 - f0) / 500) * 0.4;
  }
  const novelty = new Float32Array(blocks);
  const sb = Math.floor(start / BLOCK);
  const eb = Math.floor(end / BLOCK);
  for (let b = sb + 2; b <= eb - 2; b++) {
    const w = Math.min(NOVELTY_W, b - sb, eb - b);
    let d2 = 0;
    for (let k = 0; k < DIM; k++) {
      let before = 0;
      let after = 0;
      for (let j = 1; j <= w; j++) {
        before += feat[(b - j) * DIM + k];
        after += feat[(b + j - 1) * DIM + k];
      }
      const d = (after - before) / w;
      d2 += d * d;
    }
    novelty[b] = Math.sqrt(d2);
  }
  let maxNov = 1e-9;
  let maxBF = 1e-9;
  for (let b = 0; b < blocks; b++) {
    if (novelty[b] > maxNov) maxNov = novelty[b];
    if (blockFlux[b] > maxBF) maxBF = blockFlux[b];
  }
  const score = novelty.map((v, b) => v / maxNov + (0.25 * blockFlux[b]) / maxBF);

  // vârfurile cele mai puternice, distanțate între ele ca să acopere toată melodia
  const span = Math.max(1, eb - sb);
  const minGap = Math.max(1, Math.floor((0.55 * span) / MOMENTS));
  const candidates: number[] = [];
  for (let b = sb + 1; b < eb; b++) {
    let isPeak = true;
    for (let j = -2; j <= 2 && isPeak; j++) if (j && score[b + j] > score[b]) isPeak = false;
    if (isPeak) candidates.push(b);
  }
  candidates.sort((x, y) => score[y] - score[x]);
  const chosen: number[] = [];
  for (const b of candidates) {
    if (chosen.length >= MOMENTS) break;
    if (chosen.every((c) => Math.abs(c - b) >= minGap)) chosen.push(b);
  }
  // dacă melodia e prea scurtă sau prea uniformă, completăm cu puncte distribuite uniform
  for (let i = 0; chosen.length < MOMENTS && i < MOMENTS * 4; i++) {
    const b = sb + Math.floor(((i % MOMENTS) + 0.5) * (span / MOMENTS));
    if (chosen.every((c) => Math.abs(c - b) >= minGap / (1 + Math.floor(i / MOMENTS)))) chosen.push(b);
  }
  while (chosen.length < MOMENTS) chosen.push(sb + Math.floor((chosen.length * span) / MOMENTS));
  chosen.sort((x, y) => x - y);

  // aliniem fiecare moment pe cel mai puternic atac din jur (±0.5 s)
  const snap = Math.round((0.5 * sampleRate) / HOP);
  const momentFrames = chosen.map((b) => {
    const c = Math.min(frames - 1, b * BLOCK + BLOCK / 2);
    let best = c;
    for (let f = Math.max(start, c - snap); f <= Math.min(end, c + snap); f++) if (flux[f] > flux[best]) best = f;
    return best;
  });
  for (let i = 1; i < MOMENTS; i++) if (momentFrames[i] <= momentFrames[i - 1]) momentFrames[i] = momentFrames[i - 1] + 1;
  const moments = momentFrames.map(frameTime);

  const boundaries = [Math.min(frameTime(start), moments[0])];
  for (let i = 1; i < MOMENTS; i++) boundaries.push((moments[i - 1] + moments[i]) / 2);
  boundaries.push(Math.max(frameTime(end), moments[MOMENTS - 1] + 0.01));

  // volumul în timp, netezit (~0.4 s) și normalizat
  const smoothW = Math.max(1, Math.round((0.2 * sampleRate) / HOP));
  const loud = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    let n = 0;
    for (let g = Math.max(0, f - smoothW); g <= Math.min(frames - 1, f + smoothW); g++) {
      s += rms[g];
      n++;
    }
    loud[f] = s / n;
  }
  const sortedLoud = Array.from(loud).sort((a, b) => a - b);
  const ref = sortedLoud[Math.floor(sortedLoud.length * 0.97)] || 1;
  const ENV_N = 1024;
  const envelope = new Float32Array(ENV_N);
  for (let i = 0; i < ENV_N; i++) envelope[i] = Math.min(1, loud[timeFrame((i / (ENV_N - 1)) * duration)] / ref);

  // 4. trăsăturile fiecărui moment
  const acc = new Float32Array(12);
  const loudness: number[] = [];
  const centroids: number[] = [];
  const outerRaw = momentFrames.map((mf) => {
    acc.fill(0);
    let c = 0;
    let l = 0;
    const last = Math.min(frames - 1, mf + MOMENT_FRAMES - 1);
    for (let f = mf; f <= last; f++) {
      for (let i = 0; i < 12; i++) acc[i] += chroma[f * 12 + i];
      c += centroid[f];
      l += loud[f];
    }
    const n = last - mf + 1;
    loudness.push(Math.min(1, l / n / ref));
    centroids.push(c / n);
    return chromaFeatures(acc);
  });
  const bright = rankOf(centroids);
  const outer: Features[] = outerRaw.map((r, i) => ({
    pitchClass: r.pitchClass,
    harmony: r.harmony,
    brightness: bright[i],
    silent: loudness[i] < 0.02,
  }));

  // basul pe felii mai fine: fiecare felie a inelului exterior e împărțită în părți egale
  const per = INNER_MOMENTS / MOMENTS;
  const innerBoundaries: number[] = [];
  for (let i = 0; i <= INNER_MOMENTS; i++) {
    const j = Math.min(MOMENTS - 1, Math.floor(i / per));
    const h = i / per - j;
    innerBoundaries.push(boundaries[j] + h * (boundaries[j + 1] - boundaries[j]));
  }
  const bassE: number[] = [];
  const innerRaw = Array.from({ length: INNER_MOMENTS }, (_, i) => {
    acc.fill(0);
    const f0 = timeFrame(innerBoundaries[i]);
    const f1 = timeFrame(innerBoundaries[i + 1]);
    let e = 0;
    for (let f = f0; f <= f1; f++) {
      for (let k = 0; k < 12; k++) acc[k] += bassChroma[f * 12 + k];
      e += bassEnergy[f];
    }
    bassE.push(e / Math.max(1, f1 - f0 + 1));
    return chromaFeatures(acc);
  });
  const maxBass = Math.max(1e-12, ...bassE);
  const bassRank = rankOf(bassE);
  const inner: Features[] = innerRaw.map((r, i) => ({
    pitchClass: r.pitchClass,
    harmony: r.harmony,
    brightness: bassRank[i],
    silent: bassE[i] < maxBass * 0.002,
  }));

  const voiced = Array.from(centroid.subarray(start, end + 1))
    .filter((c) => c > 0)
    .sort((a, b) => a - b);
  const centroidRange: [number, number] = voiced.length
    ? [voiced[Math.floor(voiced.length * 0.1)], voiced[Math.floor(voiced.length * 0.9)]]
    : [500, 3000];

  onProgress(1);
  return {
    duration,
    moments,
    boundaries,
    envelope,
    loudness,
    outer: outer.map(quantize),
    inner: inner.map(quantize),
    innerBoundaries,
    centroidRange,
  };
}
