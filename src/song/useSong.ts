import { useCallback, useEffect, useRef, useState } from 'react';
import { MOMENTS, type AudioAnalysis } from './analysis';
import { analysisFromFeatures, generateSymbol } from './generate';
import type { ThemeId } from './glyph';
import { LiveMapper } from './live';
import { WorkerPool } from './pool';
import { readShareHash } from './share';
import type { RingMode, SongResult } from './types';

export type SongStatus =
  | { kind: 'idle' }
  | { kind: 'working'; label: string; progress: number }
  | { kind: 'ready' }
  | { kind: 'error'; message: string };

const ANALYSIS_RATE = 22050;

/** Indexul feliei din inel în care se află timpul t. */
function sliceAt(t: number, boundaries: number[]): number {
  for (let i = 0; i < MOMENTS; i++) if (t < boundaries[i + 1]) return i;
  return MOMENTS - 1;
}

export function useSong() {
  const [status, setStatus] = useState<SongStatus>({ kind: 'idle' });
  const [result, setResult] = useState<SongResult | null>(null);
  const [name, setName] = useState('');
  const [playing, setPlaying] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [second, setSecond] = useState(0);
  const [ringMode, setRingMode] = useState<RingMode>('dual');
  const [theme, setTheme] = useState<ThemeId>('paper');
  const [reveal, setReveal] = useState(true);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mapperRef = useRef<{ result: SongResult; mapper: LiveMapper } | null>(null);
  const urlRef = useRef<string | null>(null);
  const poolRef = useRef<WorkerPool | null>(null);
  const resultRef = useRef<SongResult | null>(null);
  resultRef.current = result;

  const syncTime = useCallback(() => {
    const a = audioRef.current;
    const r = resultRef.current;
    if (!a) return;
    setSecond(Math.floor(a.currentTime));
    if (r) setActiveIndex(a.currentTime > 0 ? sliceAt(a.currentTime, r.boundaries) : -1);
  }, []);

  const getAudio = useCallback(() => {
    if (!audioRef.current) {
      const a = new Audio();
      a.preload = 'auto';
      a.addEventListener('play', () => setPlaying(true));
      a.addEventListener('pause', () => setPlaying(false));
      a.addEventListener('ended', () => setPlaying(false));
      a.addEventListener('seeked', syncTime);
      audioRef.current = a;
    }
    return audioRef.current;
  }, [syncTime]);

  /** Graful audio (melodie → analizor → difuzoare) se creează la primul Play. */
  const ensureGraph = useCallback(() => {
    if (ctxRef.current) {
      if (ctxRef.current.state === 'suspended') void ctxRef.current.resume();
      return;
    }
    const ctx = new AudioContext();
    const source = ctx.createMediaElementSource(getAudio());
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.5;
    source.connect(analyser);
    analyser.connect(ctx.destination);
    ctxRef.current = ctx;
    analyserRef.current = analyser;
  }, [getAudio]);

  /** Un pool nou de workere pentru fiecare simbol: anulează orice calcul vechi. */
  const freshPool = useCallback(() => {
    poolRef.current?.terminate();
    const pool = new WorkerPool();
    poolRef.current = pool;
    return pool;
  }, []);

  const build = useCallback(
    async (pool: WorkerPool, analysis: AudioAnalysis, meta: { name: string; shared: boolean }) => {
      const t0 = performance.now();
      const r = await generateSymbol(pool, analysis, meta, (p) =>
        setStatus({
          kind: 'working',
          label: `Sand settling · ${Math.round(p * 100)}%`,
          progress: 0.2 + p * 0.8,
        }),
      );
      if (poolRef.current !== pool) return;
      console.info(`simbol generat în ${((performance.now() - t0) / 1000).toFixed(1)} s pe ${pool.size} workere`);
      setResult(r);
      setStatus({ kind: 'ready' });
    },
    [],
  );

  const fail = useCallback((pool: WorkerPool, err: unknown, fallback: string) => {
    if (poolRef.current !== pool) return; // anulat de o încărcare nouă
    console.error(err);
    setStatus({ kind: 'error', message: fallback });
  }, []);

  const load = useCallback(
    async (file: File) => {
      const pool = freshPool();
      const audio = getAudio();
      audio.pause();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(file);
      audio.src = urlRef.current;
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);

      const songName = file.name.replace(/\.[^.]+$/, '');
      setResult(null);
      setActiveIndex(-1);
      setSecond(0);
      setName(songName);
      setStatus({ kind: 'working', label: 'Reading file', progress: 0.02 });

      let mono: Float32Array;
      let sampleRate: number;
      try {
        const buf = await file.arrayBuffer();
        // decodăm direct la 22 kHz: ajunge pentru analiză și e de 2× mai rapid
        const decoded = await new OfflineAudioContext(1, 1, ANALYSIS_RATE).decodeAudioData(buf);
        sampleRate = decoded.sampleRate;
        mono = new Float32Array(decoded.length);
        const nc = decoded.numberOfChannels;
        for (let c = 0; c < nc; c++) {
          const ch = decoded.getChannelData(c);
          for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / nc;
        }
      } catch {
        setStatus({ kind: 'error', message: "Couldn't read this file. Try an mp3, wav or m4a." });
        return;
      }

      try {
        const analysis = await pool.run<AudioAnalysis>(
          { task: 'analyze', samples: mono, sampleRate },
          [mono.buffer],
          (p) => setStatus({ kind: 'working', label: 'Listening', progress: 0.05 + p * 0.15 }),
        );
        await build(pool, analysis, { name: songName, shared: false });
      } catch (err) {
        fail(pool, err, 'Something went wrong while analysing this song. Try another file.');
      }
    },
    [build, fail, freshPool, getAudio],
  );

  // un link de share în adresă → generăm simbolul fără melodie
  useEffect(() => {
    const shared = readShareHash();
    if (!shared) return;
    const pool = freshPool();
    setName(shared.name);
    setStatus({ kind: 'working', label: 'Redrawing shared symbol', progress: 0.1 });
    build(pool, analysisFromFeatures(shared.outer, shared.inner), { name: shared.name, shared: true }).catch((err) =>
      fail(pool, err, 'This link looks broken.'),
    );
  }, [build, fail, freshPool]);

  const toggle = useCallback(() => {
    const a = getAudio();
    if (!a.src || resultRef.current?.shared) return;
    ensureGraph();
    if (a.paused) void a.play();
    else a.pause();
  }, [ensureGraph, getAudio]);

  const pause = useCallback(() => audioRef.current?.pause(), []);

  const seek = useCallback(
    (t: number) => {
      const a = getAudio();
      if (!a.src || resultRef.current?.shared) return;
      ensureGraph();
      a.currentTime = t;
      if (a.paused) void a.play();
    },
    [ensureGraph, getAudio],
  );

  const getTime = useCallback(() => (resultRef.current?.shared ? 0 : (audioRef.current?.currentTime ?? 0)), []);

  /** Mapper-ul pentru placa live; există doar după analiză și după primul Play. */
  const liveMapper = useCallback((): LiveMapper | null => {
    const r = resultRef.current;
    const analyser = analyserRef.current;
    if (!r || !analyser) return null;
    if (mapperRef.current?.result !== r) mapperRef.current = { result: r, mapper: new LiveMapper(analyser, r.centroidRange) };
    return mapperRef.current.mapper;
  }, []);

  /** Fișierul melodiei curente (pentru fragmentul audio din animație). */
  const audioUrl = useCallback(() => urlRef.current, []);

  const seekFraction = useCallback(
    (f: number) => {
      const r = resultRef.current;
      if (r) seek(Math.max(0, Math.min(1, f)) * r.duration);
    },
    [seek],
  );

  // cât timp cântă, urmărim felia curentă și secunda
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      syncTime();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, syncTime]);

  useEffect(
    () => () => {
      poolRef.current?.terminate();
      audioRef.current?.pause();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      void ctxRef.current?.close();
    },
    [],
  );

  return {
    status,
    result,
    name,
    playing,
    activeIndex,
    second,
    ringMode,
    setRingMode,
    theme,
    setTheme,
    reveal,
    setReveal,
    load,
    toggle,
    pause,
    seek,
    getTime,
    liveMapper,
    audioUrl,
    seekFraction,
  };
}

export type SongController = ReturnType<typeof useSong>;
