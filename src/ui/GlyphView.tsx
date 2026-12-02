import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { INNER_MOMENTS, MOMENTS } from '../song/analysis';
import { angleToTime, composeInk, composePaper, THEMES, timeToAngle, type ThemeId } from '../song/glyph';
import { RING_GRID } from '../song/ring';
import type { RingMode, SongResult } from '../song/types';
import type { SongStatus } from '../song/useSong';

interface GlyphViewProps {
  result: SongResult | null;
  ringMode: RingMode;
  theme: ThemeId;
  /** simbolul se desenează pe măsură ce cântă melodia */
  reveal: boolean;
  status: SongStatus;
  getTime: () => number;
  onSeek: (t: number) => void;
}

const MARK = '#c4512a';
/** cât de vizibil e simbolul încă nedesenat (o „fantomă”) */
const GHOST = 0.07;

function toCanvas(data: Uint8ClampedArray, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), size), 0, 0);
  return c;
}

/**
 * Simbolul pe hârtie. Cât timp cântă melodia, cerneala apare ca acele unui ceas,
 * figura curentă e încercuită, iar un punct arată unde suntem.
 */
export const GlyphView = forwardRef<HTMLCanvasElement | null, GlyphViewProps>(function GlyphView(
  { result, ringMode, theme, reveal, status, getTime, onSeek },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useImperativeHandle<HTMLCanvasElement | null, HTMLCanvasElement | null>(ref, () => canvasRef.current, [result]);
  const th = THEMES[theme];

  const layers = useMemo(() => {
    if (!result) return null;
    const size = result.layout.size;
    return {
      size,
      paper: toCanvas(composePaper(size, th), size),
      ink: toCanvas(composeInk(result.inks[ringMode], RING_GRID, size, th.ink), size),
    };
  }, [result, ringMode, th]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !result || !layers) return;
    const { size, paper, ink } = layers;
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const { ringRadius, medallions, angles } = result.layout;
    const mid = size / 2;
    const maxR = Math.max(...medallions.map((m) => m.r));
    let lastT = -1;
    let raf = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const t = getTime();
      if (t === lastT) return;
      lastT = t;

      ctx.drawImage(paper, 0, 0);
      const a = t > 0 ? timeToAngle(t, result.boundaries, angles) : 0;
      if (reveal && !result.shared) {
        ctx.globalAlpha = GHOST;
        ctx.drawImage(ink, 0, 0);
        ctx.globalAlpha = 1;
        if (a > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(mid, mid);
          ctx.arc(mid, mid, size, -Math.PI / 2, -Math.PI / 2 + a * 2 * Math.PI);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(ink, 0, 0);
          ctx.restore();
        }
      } else {
        ctx.drawImage(ink, 0, 0);
      }
      if (t <= 0) return;

      // figura curentă, încercuită (și basul ei, în varianta cu două inele)
      const slice = Math.min(MOMENTS - 1, Math.floor(a * MOMENTS));
      const circled = [medallions[slice]];
      if (ringMode === 'dual') {
        circled.push(result.innerLayout.medallions[Math.min(INNER_MOMENTS - 1, Math.floor(a * INNER_MOMENTS))]);
      }
      ctx.strokeStyle = MARK;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = size * 0.003;
      for (const m of circled) {
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r + size * 0.008, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // punctul care se plimbă în jurul inelului
      const th2 = a * 2 * Math.PI;
      const rr = ringRadius + maxR + size * 0.03;
      ctx.beginPath();
      ctx.arc(mid + Math.sin(th2) * rr, mid - Math.cos(th2) * rr, size * 0.007, 0, Math.PI * 2);
      ctx.fillStyle = MARK;
      ctx.fill();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [result, layers, ringMode, reveal, getTime]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!result || result.shared) return;
    const { size, medallions, angles } = result.layout;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * size;
    const y = ((e.clientY - rect.top) / rect.height) * size;
    // click pe o figură → sari la momentul ei; altfel, după unghi
    const hit = medallions.findIndex((m) => Math.hypot(x - m.x, y - m.y) <= m.r);
    if (hit >= 0) {
      onSeek(result.moments[hit]);
      return;
    }
    if (ringMode === 'dual') {
      const inner = result.innerLayout.medallions.findIndex((m) => Math.hypot(x - m.x, y - m.y) <= m.r);
      if (inner >= 0) {
        onSeek(result.innerBoundaries[inner]);
        return;
      }
    }
    const dx = x - size / 2;
    const dy = y - size / 2;
    const r = Math.hypot(dx, dy) / size;
    if (r < 0.22 || r > 0.5) return;
    const ang = (Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1;
    onSeek(angleToTime(ang, result.boundaries, angles));
  };

  const paperCss = `rgb(${th.paper.join(',')})`;
  return (
    <div className="glyph-wrap" style={{ background: paperCss }}>
      {result ? (
        <canvas
          ref={canvasRef}
          className={result.shared ? '' : 'clickable'}
          onClick={onClick}
          title={result.shared ? undefined : 'Click pe o figură ca să sari acolo'}
        />
      ) : (
        <div className="glyph-empty" style={{ color: `rgb(${th.ink.join(',')})` }}>
          <div className="glyph-ring" />
          <p>
            {status.kind === 'working'
              ? status.label
              : 'Alege o melodie din panoul din dreapta. Simbolul ei va apărea aici.'}
          </p>
        </div>
      )}
    </div>
  );
});
