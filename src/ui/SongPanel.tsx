import { useEffect, useRef, useState } from 'react';
import { NOTE_NAMES, symmetryFor } from '../song/figure';
import { composeInk, composePaper, THEMES, TILE, type Theme, type ThemeId } from '../song/glyph';
import { downloadBlob } from '../song/recorder';
import { RING_GRID } from '../song/ring';
import { shareUrl } from '../song/share';
import type { SongResult } from '../song/types';
import type { SongController } from '../song/useSong';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const HD_SIZE = 2400;

function Thumb({ ink, theme }: { ink: Float32Array; theme: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = TILE;
    c.height = TILE;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(TILE, TILE);
    const { paper: P, ink: I } = theme;
    for (let k = 0; k < ink.length; k++) {
      const a = Math.min(1, ink[k] * 1.05);
      img.data[k * 4] = P[0] + (I[0] - P[0]) * a;
      img.data[k * 4 + 1] = P[1] + (I[1] - P[1]) * a;
      img.data[k * 4 + 2] = P[2] + (I[2] - P[2]) * a;
      img.data[k * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [ink, theme]);
  return <canvas ref={ref} />;
}

function FilePicker({ label, primary, onFile }: { label: string; primary?: boolean; onFile: (f: File) => void }) {
  return (
    <label className={`file-btn${primary ? ' primary' : ''}`}>
      {label}
      <input
        type="file"
        accept="audio/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </label>
  );
}

/** Imaginea la rezoluție mare: aceeași cerneală, mărită și cu marginile reascuțite. */
function downloadHd(result: SongResult, ringMode: SongController['ringMode'], theme: Theme): void {
  const c = document.createElement('canvas');
  c.width = HD_SIZE;
  c.height = HD_SIZE;
  const ctx = c.getContext('2d')!;
  ctx.putImageData(new ImageData(composePaper(HD_SIZE, theme), HD_SIZE), 0, 0);
  const ink = document.createElement('canvas');
  ink.width = HD_SIZE;
  ink.height = HD_SIZE;
  ink.getContext('2d')!.putImageData(
    new ImageData(composeInk(result.inks[ringMode], RING_GRID, HD_SIZE, theme.ink, true), HD_SIZE),
    0,
    0,
  );
  ctx.drawImage(ink, 0, 0);
  c.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${result.name || 'simbol'}${ringMode === 'dual' ? ' (2 inele)' : ''}.png`);
  }, 'image/png');
}

export function SongPanel({ song, onRecord }: { song: SongController; onRecord: () => void }) {
  const { status, result, name, playing, activeIndex, second, ringMode, theme, reveal, recording } = song;
  const [dragOver, setDragOver] = useState(false);
  const [copied, setCopied] = useState(false);
  const th = THEMES[theme];

  const copyLink = async () => {
    if (!result) return;
    const url = shareUrl(result.name, result.outer, result.inner);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt('Copiază linkul:', url);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (status.kind === 'working') {
    return (
      <section className="section">
        <h2>{name || 'Simbol'}</h2>
        <p className="hint">{status.label}</p>
        <span className="progress">
          <span style={{ width: `${status.progress * 100}%` }} />
        </span>
      </section>
    );
  }

  if (!result) {
    return (
      <section className="section">
        <div
          className={`dropzone${dragOver ? ' over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files[0];
            if (f) void song.load(f);
          }}
        >
          <FilePicker label="Alege o melodie" primary onFile={(f) => void song.load(f)} />
          <span className="hint">sau trage fișierul aici</span>
        </div>
        {status.kind === 'error' && <p className="error">{status.message}</p>}
        <p className="hint">
          Găsesc cele 16 momente în care muzica se schimbă și pun placa să vibreze cu sunetul din fiecare. Nisipul
          desenează câte o figură, iar figurile se înșiră pe un cerc: simbolul melodiei. Fișierul rămâne pe
          calculatorul tău.
        </p>
      </section>
    );
  }

  const setTheme = (t: ThemeId) => song.setTheme(t);

  return (
    <>
      <section className="section">
        {result.shared ? (
          <>
            <h2>Simbol primit prin link</h2>
            <p className="song-title">{result.name || 'Fără nume'}</p>
            <p className="hint">Linkul conține doar simbolul, nu și melodia. Încarcă propria melodie ca să faci unul nou.</p>
          </>
        ) : (
          <>
            <h2>{name}</h2>
            <div className="row">
              <button className="primary play" onClick={song.toggle} disabled={recording}>
                {playing ? '❚❚ Pauză' : '▶ Ascultă'}
              </button>
              <span className="time">
                {fmt(second)} / {fmt(result.duration)}
              </span>
            </div>
          </>
        )}
      </section>

      <section className="section">
        <h2>Simbol</h2>
        <div className="segmented">
          <button className={ringMode === 'single' ? 'active' : ''} onClick={() => song.setRingMode('single')}>
            Un inel
          </button>
          <button className={ringMode === 'dual' ? 'active' : ''} onClick={() => song.setRingMode('dual')}>
            Două inele
          </button>
        </div>
        <div className="segmented">
          {Object.values(THEMES).map((t) => (
            <button key={t.id} className={theme === t.id ? 'active' : ''} onClick={() => setTheme(t.id)}>
              <span
                className="swatch"
                style={{ background: `rgb(${t.paper.join(',')})`, borderColor: `rgb(${t.ink.join(',')})` }}
              />
              {t.label}
            </button>
          ))}
        </div>
        {!result.shared && (
          <label className="toggle">
            <input type="checkbox" checked={reveal} onChange={(e) => song.setReveal(e.target.checked)} />
            <span>Desenează simbolul pe măsură ce cântă</span>
          </label>
        )}
        <p className="hint">
          Nota dominantă dă simetria figurii (de câte ori se repetă), strălucirea sunetului dă numărul de inele.
          {ringMode === 'dual' ? ' Inelul interior arată basul.' : ''}
        </p>
      </section>

      <section className="section">
        <h2>Cele 16 momente</h2>
        <div className="thumbs">
          {result.tiles.map((tile, i) => (
            <button
              key={i}
              className={`thumb${i === activeIndex ? ' active' : ''}`}
              onClick={() => song.seek(result.moments[i])}
              disabled={result.shared}
              title={result.shared ? undefined : `Momentul ${i + 1}: ${fmt(result.moments[i])}`}
              style={{ background: `rgb(${th.paper.join(',')})` }}
            >
              <Thumb ink={tile} theme={th} />
              <span className="thumb-note" style={{ color: `rgb(${th.ink.join(',')})` }}>
                {result.outer[i].silent
                  ? 'pauză'
                  : `${NOTE_NAMES[result.outer[i].pitchClass]} · ${symmetryFor(result.outer[i].pitchClass).fold}×`}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="actions">
          <button onClick={() => downloadHd(result, ringMode, th)}>Descarcă imaginea (HD)</button>
          {!result.shared &&
            (recording ? (
              <button className="recording" onClick={song.stopVideo}>
                ● Oprește și salvează video
              </button>
            ) : (
              <button onClick={onRecord}>Înregistrează video</button>
            ))}
          <button onClick={() => void copyLink()}>{copied ? 'Link copiat ✓' : 'Copiază linkul simbolului'}</button>
          <FilePicker
            label={result.shared ? 'Încarcă propria melodie' : 'Altă melodie'}
            primary={result.shared}
            onFile={(f) => void song.load(f)}
          />
        </div>
        {recording && (
          <p className="hint">
            Se înregistrează melodia de la început, cu simbolul desenându-se. Lasă tab-ul deschis și vizibil până la
            final.
          </p>
        )}
      </section>
    </>
  );
}
