/**
 * Animația exportată: un clip scurt (~8 s) în care simbolul se desenează
 * singur, ca acele unui ceas, peste un fragment din melodie.
 */

const SIZE = 1080;
const FPS = 30;
const DRAW = 6.5; // secunde în care se desenează
const HOLD = 1.5; // secunde cu simbolul complet
export const CLIP_SECONDS = DRAW + HOLD;

function pickMime(): string {
  const options = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return options.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * Desenează cerneala „dezvelită” până la unghiul a (0..1, de sus, în sensul acelor de ceasornic),
 * cu o margine moale care se estompează în față.
 */
export function drawReveal(
  ctx: CanvasRenderingContext2D,
  ink: CanvasImageSource,
  size: number,
  a: number,
  soft = 0.025,
): void {
  if (a <= 0) return;
  const mid = size / 2;
  const start = -Math.PI / 2;
  const wedge = (from: number, to: number, alpha: number) => {
    if (to <= from) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(mid, mid);
    ctx.arc(mid, mid, size, start + from * 2 * Math.PI, start + to * 2 * Math.PI);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(ink, 0, 0, size, size);
    ctx.restore();
  };
  if (a >= 1) {
    ctx.drawImage(ink, 0, 0, size, size);
    return;
  }
  const solid = Math.max(0, a - soft);
  wedge(0, solid, 1);
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const f0 = solid + ((a - solid) * i) / steps;
    const f1 = solid + ((a - solid) * (i + 1)) / steps;
    wedge(f0, f1, 1 - (i + 0.5) / steps);
  }
}

export interface AnimationOptions {
  paper: HTMLCanvasElement;
  ink: HTMLCanvasElement;
  /** melodia (blob URL) și de unde începe fragmentul, în secunde */
  audio?: { url: string; offset: number };
  onProgress?: (p: number) => void;
}

/** Înregistrează clipul și întoarce fișierul video. */
export async function exportAnimation(opts: AnimationOptions): Promise<{ blob: Blob; extension: string }> {
  // contextul audio se creează imediat, cât încă suntem în click-ul utilizatorului
  const audioCtx = opts.audio ? new AudioContext() : null;

  const out = document.createElement('canvas');
  out.width = SIZE;
  out.height = SIZE;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(opts.paper, 0, 0, SIZE, SIZE);
  const stream = out.captureStream(FPS);

  let source: AudioBufferSourceNode | null = null;
  if (audioCtx && opts.audio) {
    const data = await (await fetch(opts.audio.url)).arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(data);
    source = audioCtx.createBufferSource();
    source.buffer = decoded;
    const gain = audioCtx.createGain();
    const dest = audioCtx.createMediaStreamDestination();
    source.connect(gain).connect(dest);
    stream.addTrack(dest.stream.getAudioTracks()[0]);
    const t0 = audioCtx.currentTime + 0.05;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(1, t0 + 0.6);
    gain.gain.setValueAtTime(1, t0 + CLIP_SECONDS - 0.9);
    gain.gain.linearRampToValueAtTime(0, t0 + CLIP_SECONDS);
    const offset = Math.max(0, Math.min(opts.audio.offset, decoded.duration - CLIP_SECONDS));
    source.start(t0, offset, CLIP_SECONDS + 0.2);
  }

  const mimeType = pickMime();
  const recorder = new MediaRecorder(stream, { mimeType: mimeType || undefined, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
  recorder.start(250);

  await new Promise<void>((resolve) => {
    const start = performance.now();
    const frame = () => {
      const t = (performance.now() - start) / 1000;
      ctx.drawImage(opts.paper, 0, 0, SIZE, SIZE);
      drawReveal(ctx, opts.ink, SIZE, easeInOut(Math.min(1, t / DRAW)));
      opts.onProgress?.(Math.min(1, t / CLIP_SECONDS));
      if (t >= CLIP_SECONDS) resolve();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });

  recorder.stop();
  await stopped;
  source?.stop();
  void audioCtx?.close();
  const type = recorder.mimeType || mimeType || 'video/webm';
  return { blob: new Blob(chunks, { type }), extension: type.includes('mp4') ? 'mp4' : 'webm' };
}

/** Un canvas cu imaginea dată (RGBA, size×size). */
export function imageCanvas(data: Uint8ClampedArray<ArrayBuffer>, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  c.getContext('2d')!.putImageData(new ImageData(data, size), 0, 0);
  return c;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
