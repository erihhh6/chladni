# Chladni: songs as sand symbols

Upload a song and get back a circular symbol, drawn by simulated sand on a vibrating plate.

<p align="center">
  <img src="docs/interstellar.png" width="32%" alt="Symbol generated from Interstellar Main Theme (Hans Zimmer), two rings, paper theme" />
  <img src="docs/vivaldi.png" width="32%" alt="Symbol generated from Vivaldi's Winter, two rings, gold theme" />
  <img src="docs/gurdjieff.png" width="32%" alt="Symbol generated from Alchemist's Gold (Gurdjieff / de Hartmann), one ring, blueprint theme" />
</p>
<p align="center"><sub>Interstellar Main Theme · Vivaldi, Winter · Alchemist's Gold (Gurdjieff / de Hartmann)</sub></p>

If you sprinkle sand on a metal plate and make it vibrate (with a speaker, or a violin bow on the edge), the sand runs away from the parts that move and gathers on the lines that stay still. These are **Chladni figures**. This project does that digitally, for every important moment of a song, and strings the figures into one symbol.

Everything runs in the browser. The audio file never leaves your computer.

## What it does

- **Finds 16 important moments.** These are the places where the music actually changes (harmony, loudness, timbre), each snapped to the nearest attack.
- **Turns each moment into a figure on a round plate:**
  - the **dominant note** sets the symmetry: C → 3-fold, G → 4, D → 5, A → 6… (notes are placed on the circle of fifths, so related keys give related shapes)
  - the **brightness** of the sound sets how many concentric rings the figure has
  - **chords** (how strong the second note is) mix in a second vibration mode
- **Simulates sand.** Hundreds of thousands of grains are kicked around by the vibration until they settle on the nodal lines.
- **Strings the figures into a ring** as one continuous plate, so the sand lines flow from one figure into the next.
- **Optional inner ring**: 32 small figures that follow the **bass line**.

While the song plays, the symbol draws itself like the hand of a clock. A live round plate in the middle reacts to the music in real time.

### Features

- one ring or two rings (melody + bass)
- three color themes: paper & ink, gold on black, blueprint
- symbol that draws itself while the song plays
- HD image export (2400 × 2400 px)
- animation export: an ~8-second 1080 × 1080 clip of the symbol drawing itself over the loudest part of the song, ready to post
- share link: the symbol is fully determined by ~50 numbers, so it fits in a ~110-character link, and whoever opens it sees exactly the same symbol, without needing the song

## The math, briefly

A round plate vibrating in mode *(n, s)* has the shape

```
u(r, θ) = J_n(α_{n,s} · r) · cos(n · θ)
```

- `J_n` is the Bessel function of order *n* and gives the concentric rings
- `cos(nθ)` gives *n*-fold symmetry
- `α_{n,s}` is the *s*-th zero of `J_n'` (a free edge), so larger values mean more rings

Sand gets a random kick proportional to the local amplitude `|u|` plus a small drift down the gradient of `u²`. Grains sitting on a nodal line (`u ≈ 0`) stop moving, so the lines appear on their own. The density of settled sand is then turned into ink with an adaptive threshold.

## Running locally

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

`npm run build` produces a static site in `dist/`.

### Notes

- `package.json` replaces Rollup's native binary with its WebAssembly build (`@rollup/wasm-node`), because some Windows security policies (Smart App Control) block native `.node` files. It works the same everywhere.
- The sand simulation runs in parallel Web Workers (one per CPU core, up to 8). A 4-minute song takes a few seconds.
- Animation export uses `MediaRecorder`, so the ~8-second clip renders in real time. Keep the tab visible while it renders.

## Deploying to GitHub Pages

The repository includes `.github/workflows/deploy.yml`. Push to `main`, then in the repo settings go to **Settings → Pages → Source** and pick **GitHub Actions**. The site will be at `https://<user>.github.io/<repo>/`.

## Project layout

```
src/
  audio/fft.ts          FFT used by the analysis
  physics/circular.ts   round plate: Bessel functions and vibration modes
  physics/sand.ts       sand grains
  song/analysis.ts      notes, bass, brightness, moments where the music changes
  song/figure.ts        musical features → plate modes
  song/ring.ts          the ring as one plate: field + sand, split into sectors
  song/generate.ts      runs the sectors in parallel and assembles the symbol
  song/glyph.ts         ring layout, themes, image composition
  song/live.ts          live plate in the middle, driven by the current sound
  song/share.ts         share-link encoding
  song/recorder.ts      animation export
  ui/                   React components
```
