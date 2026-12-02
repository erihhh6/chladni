import { closestMode, N_MAX, type CircleTerm } from '../physics/circular';

/**
 * Din trăsăturile muzicale ale unui moment → figura de pe placa rotundă.
 *
 *  - nota dominantă (Do, Re, Mi…) → simetria figurii (de câte ori se repetă).
 *    Notele sunt așezate pe „cercul cvintelor”, ca notele înrudite să dea forme înrudite.
 *  - strălucirea sunetului → câte inele are figura
 *  - cât de „acord” e sunetul (a doua notă ca tărie) → cât de puternic e al doilea mod amestecat
 */

export interface Features {
  /** 0 = Do, 1 = Do#, … 11 = Si */
  pitchClass: number;
  /** 0 = o singură notă clară, 1 = acord plin */
  harmony: number;
  /** 0 = întunecat / grav, 1 = strălucitor */
  brightness: number;
  silent: boolean;
}

/** trăsăturile sunt rotunjite la 16 trepte, ca un simbol trimis prin link să fie identic */
export const FEATURE_LEVELS = 15;

export function quantize(f: Features): Features {
  const q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * FEATURE_LEVELS) / FEATURE_LEVELS;
  return { ...f, harmony: q(f.harmony), brightness: q(f.brightness) };
}

export const NOTE_NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
export const NOTE_NAMES_EN = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export interface AlphaRange {
  lo: number;
  hi: number;
}

/** inelul exterior: melodia, figuri mai bogate */
export const OUTER_RANGE: AlphaRange = { lo: 7.5, hi: 14 };
/** inelul interior: basul, figuri mai simple */
export const INNER_RANGE: AlphaRange = { lo: 5, hi: 9 };

/** Simetria (3…8) și varianta (0/1) pentru o notă. */
export function symmetryFor(pitchClass: number): { fold: number; variant: number } {
  const p = (pitchClass * 7) % 12; // poziția pe cercul cvintelor
  return { fold: 3 + (p % 6), variant: p >= 6 ? 1 : 0 };
}

export function figureTerms(f: Features, range: AlphaRange): CircleTerm[] {
  // liniște: o „pauză” — cercuri concentrice simple, fără simetrie
  if (f.silent) return [{ mode: closestMode(0, range.lo), weight: 1 }];
  const { fold, variant } = symmetryFor(f.pitchClass);
  const alphaT = range.lo + (range.hi - range.lo) * Math.min(1, Math.max(0, f.brightness));

  const main = closestMode(fold, alphaT);
  // al doilea mod păstrează simetria: fie dublul simetriei (o stea), fie aceeași simetrie
  // cu alt număr de inele; simetriile prea mari ar lăsa centrul mort, deci le limităm
  const n2 = variant ? (fold * 2 <= 10 ? fold * 2 : fold) : 0;
  const second = closestMode(Math.min(N_MAX, n2), alphaT * 1.12, main);
  const w2 = 0.35 + 0.55 * Math.min(1, Math.max(0, f.harmony));
  const terms: CircleTerm[] = [
    { mode: main, weight: 1 },
    { mode: second, weight: w2 },
  ];
  // un mod radial slab dă fiecărei figuri un motiv în centru
  if (n2 !== 0) terms.push({ mode: closestMode(0, alphaT * 0.8), weight: 0.3 });
  return terms;
}
