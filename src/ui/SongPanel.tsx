import { useEffect, useRef, useState } from 'react';
import { NOTE_NAMES_EN, symmetryFor } from '../song/figure';
import { composeInk, composePaper, THEMES, TILE, type Theme } from '../song/glyph';
import { downloadBlob, exportAnimation, imageCanvas } from '../song/recorder';
import { RING_GRID } from '../song/ring';
import { shareUrl } from '../song/share';
import type { RingMode, SongResult } from '../song/types';
import type { SongController } from '../song/useSong';
import { CheckIcon, FilmIcon, ImageIcon, LinkIcon, MusicIcon, PauseIcon, PlayIcon } from './icons';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const HD_SIZE = 2400;
const CLIP_SIZE = 1080;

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

function FilePicker({ children, className, onFile }: { children: React.ReactNode; className: string; onFile: (f: File) => void }) {
  return (
    <label className={className}>
      {children}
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

/** Hârtia și cerneala simbolului, la o anumită mărime. */
function layers(result: SongResult, ringMode: RingMode, theme: Theme, size: number) {
  return {
    paper: imageCanvas(composePaper(size, theme), size),
    ink: imageCanvas(composeInk(result.inks[ringMode], RING_GRID, size, theme.ink, true), size),
  };
}

function fileName(result: SongResult, ringMode: RingMode, ext: string) {
  return `${result.name || 'symbol'}${ringMode === 'dual' ? ' (2 rings)' : ''}.${ext}`;
}

function downloadImage(result: SongResult, ringMode: RingMode, theme: Theme): void {
  const { paper, ink } = layers(result, ringMode, theme, HD_SIZE);
  paper.getContext('2d')!.drawImage(ink, 0, 0);
  paper.toBlob((blob) => blob && downloadBlob(blob, fileName(result, ringMode, 'png')), 'image/png');
}

export function SongPanel({ song }: { song: SongController }) {
  const { status, result, name, playing, second, activeIndex, ringMode, theme, reveal } = song;
  const [dragOver, setDragOver] = useState(false);
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState<number | null>(null);
  const th = THEMES[theme];

  const load = (f: File) => void song.load(f);

  const copyLink = async () => {
    if (!result) return;
    const url = shareUrl(result.name, result.outer, result.inner);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt('Copy this link:', url);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const exportClip = async () => {
    if (!result || exporting !== null) return;
    setExporting(0);
    const { paper, ink } = layers(result, ringMode, th, CLIP_SIZE);
    // fragmentul audio: în jurul celui mai puternic moment din melodie
    const url = song.audioUrl();
    const loudest = result.loudness.indexOf(Math.max(...result.loudness));
    const audio = !result.shared && url ? { url, offset: Math.max(0, result.moments[loudest] - 2) } : undefined;
    try {
      const { blob, extension } = await exportAnimation({ paper, ink, audio, onProgress: setExporting });
      downloadBlob(blob, fileName(result, ringMode, extension));
    } catch (err) {
      console.error(err);
    } finally {
      setExporting(null);
    }
  };

  if (status.kind === 'working') {
    return (
      <div className="card">
        <div className="card-title">{name || 'Symbol'}</div>
        <div className="progress">
          <span style={{ width: `${status.progress * 100}%` }} />
        </div>
        <div className="muted small">{status.label}</div>
      </div>
    );
  }

  if (!result) {
    return (
      <>
        <FilePicker className={`dropzone${dragOver ? ' over' : ''}`} onFile={load}>
          <span
            className="dropzone-inner"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files[0];
              if (f) load(f);
            }}
          >
            <MusicIcon size={22} />
            <span className="dropzone-title">Choose a song</span>
            <span className="muted small">or drop an audio file here</span>
          </span>
        </FilePicker>
        {status.kind === 'error' && <p className="error">{status.message}</p>}
      </>
    );
  }

  return (
    <>
      <div className="card">
        <div className="now-head">
          <div className="card-title" title={result.name}>
            {result.name || 'Untitled'}
          </div>
          {result.shared && <span className="badge">Shared</span>}
        </div>
        {!result.shared && (
          <div className="player">
            <button className="play-btn" onClick={song.toggle} aria-label={playing ? 'Pause' : 'Play'}>
              {playing ? <PauseIcon /> : <PlayIcon />}
            </button>
            <div
              className="timeline"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                song.seekFraction((e.clientX - r.left) / r.width);
              }}
            >
              <span style={{ width: `${(second / result.duration) * 100}%` }} />
            </div>
            <span className="time">
              {fmt(second)} / {fmt(result.duration)}
            </span>
          </div>
        )}
      </div>

      <div className="group">
        <div className="label">Symbol</div>
        <div className="segmented">
          {(['single', 'dual'] as const).map((m) => (
            <button key={m} className={ringMode === m ? 'active' : ''} onClick={() => song.setRingMode(m)}>
              {m === 'single' ? 'One ring' : 'Two rings'}
            </button>
          ))}
        </div>
        <div className="swatches">
          {Object.values(THEMES).map((t) => (
            <button
              key={t.id}
              className={`swatch${theme === t.id ? ' active' : ''}`}
              onClick={() => song.setTheme(t.id)}
              title={t.label}
              aria-label={t.label}
            >
              <span style={{ background: `rgb(${t.paper.join(',')})`, color: `rgb(${t.ink.join(',')})` }}>
                <i />
              </span>
              {t.label}
            </button>
          ))}
        </div>
        {!result.shared && (
          <label className="switch">
            <input type="checkbox" checked={reveal} onChange={(e) => song.setReveal(e.target.checked)} />
            <span className="switch-track" />
            <span>Draw while playing</span>
          </label>
        )}
      </div>

      <div className="group">
        <div className="label">Moments</div>
        <div className="thumbs">
          {result.tiles.map((tile, i) => (
            <button
              key={i}
              className={`thumb${i === activeIndex ? ' active' : ''}`}
              onClick={() => song.seek(result.moments[i])}
              disabled={result.shared}
              title={result.shared ? undefined : fmt(result.moments[i])}
              style={{ background: `rgb(${th.paper.join(',')})` }}
            >
              <Thumb ink={tile} theme={th} />
              <span className="thumb-note">
                {result.outer[i].silent
                  ? 'rest'
                  : `${NOTE_NAMES_EN[result.outer[i].pitchClass]} · ${symmetryFor(result.outer[i].pitchClass).fold}`}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="actions">
        <button onClick={() => downloadImage(result, ringMode, th)}>
          <ImageIcon /> Image
        </button>
        <button onClick={() => void exportClip()} disabled={exporting !== null} className={exporting !== null ? 'busy' : ''}>
          {exporting !== null && <span className="busy-fill" style={{ width: `${exporting * 100}%` }} />}
          <FilmIcon /> {exporting !== null ? 'Rendering' : 'Animation'}
        </button>
        <button onClick={() => void copyLink()}>
          {copied ? <CheckIcon /> : <LinkIcon />} {copied ? 'Copied' : 'Link'}
        </button>
      </div>

      <FilePicker className="text-btn" onFile={load}>
        <MusicIcon /> {result.shared ? 'Make your own' : 'New song'}
      </FilePicker>
    </>
  );
}
