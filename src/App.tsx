import { useEffect, useRef } from 'react';
import { THEMES } from './song/glyph';
import { useSong } from './song/useSong';
import { DEFAULT_PARAMS, Engine } from './sim/engine';
import { GlyphView } from './ui/GlyphView';
import { SongPanel } from './ui/SongPanel';

/** diametrul plăcii live din mijloc, ca fracție din lățimea simbolului */
const PLATE_FRACTION = 0.38;

export default function App() {
  const plateRef = useRef<HTMLCanvasElement>(null);
  const glyphRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const song = useSong();
  const { liveMapper, playing, toggle, theme } = song;

  // placa live din mijlocul inelului: o placă rotundă cu nisip, în culorile simbolului
  useEffect(() => {
    const canvas = plateRef.current;
    if (!canvas) return;
    const engine = new Engine(canvas, DEFAULT_PARAMS, () => {});
    engine.setTheme('ink');
    engine.setExternalTerms([]);
    engineRef.current = engine;
    engine.start();
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const t = THEMES[theme];
    engineRef.current?.setInkColors(t.paper, t.ink);
  }, [theme]);

  // cât timp cântă melodia, modurile plăcii vin din spectrul curent
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 80) return;
      last = t;
      const mapper = liveMapper();
      if (mapper) engineRef.current?.setExternalTerms(mapper.terms());
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, liveMapper]);

  // o melodie nouă începe cu nisipul împrăștiat și placa liniștită
  useEffect(() => {
    engineRef.current?.setExternalTerms([]);
    engineRef.current?.scatter();
  }, [song.result]);

  // Spațiu = play / pauză
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'BUTTON') return;
      if (e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);

  const showLive = song.result !== null && !song.result.shared && (song.playing || song.second > 0);
  const record = () => {
    if (glyphRef.current && plateRef.current) song.startVideo(glyphRef.current, plateRef.current, PLATE_FRACTION);
  };

  return (
    <div className="app">
      <main className="stage">
        <GlyphView
          ref={glyphRef}
          result={song.result}
          ringMode={song.ringMode}
          theme={song.theme}
          reveal={song.reveal || song.recording}
          status={song.status}
          getTime={song.getTime}
          onSeek={song.seek}
        />
        <div className={`plate-wrap live-center${showLive ? ' visible' : ''}`}>
          <canvas ref={plateRef} />
        </div>
      </main>

      <aside className="panel">
        <header className="panel-header">
          <h1>Chladni</h1>
          <p>Transformă o melodie într-un simbol circular, desenat de nisipul de pe o placă care vibrează.</p>
        </header>
        <SongPanel song={song} onRecord={record} />
        <footer className="panel-footer">Tastatură: Spațiu play / pauză</footer>
      </aside>
    </div>
  );
}
