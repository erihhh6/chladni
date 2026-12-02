/**
 * Înregistrarea video: în fiecare cadru copiem simbolul (care se desenează pe
 * măsură ce cântă melodia) și placa live din centru într-un canvas pătrat,
 * iar canvasul + sunetul melodiei sunt înregistrate cu MediaRecorder.
 */

const SIZE = 1080;
const FPS = 30;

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

export interface Recording {
  stop(): void;
  /** fișierul video, după oprire */
  done: Promise<{ blob: Blob; extension: string }>;
}

export function startRecording(opts: {
  glyph: HTMLCanvasElement;
  plate: HTMLCanvasElement;
  /** diametrul plăcii live, ca fracție din lățimea simbolului */
  plateFraction: number;
  /** dacă placa live e vizibilă în acest moment */
  plateVisible: () => boolean;
  audio: MediaStream;
}): Recording {
  const out = document.createElement('canvas');
  out.width = SIZE;
  out.height = SIZE;
  const ctx = out.getContext('2d')!;
  let raf = 0;

  const draw = () => {
    raf = requestAnimationFrame(draw);
    ctx.drawImage(opts.glyph, 0, 0, SIZE, SIZE);
    if (opts.plateVisible()) {
      const r = (opts.plateFraction * SIZE) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(SIZE / 2, SIZE / 2, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(opts.plate, SIZE / 2 - r, SIZE / 2 - r, 2 * r, 2 * r);
      ctx.restore();
    }
  };
  draw();

  const stream = out.captureStream(FPS);
  for (const track of opts.audio.getAudioTracks()) stream.addTrack(track);
  const mimeType = pickMime();
  const recorder = new MediaRecorder(stream, { mimeType: mimeType || undefined, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  const done = new Promise<{ blob: Blob; extension: string }>((resolve) => {
    recorder.onstop = () => {
      cancelAnimationFrame(raf);
      const type = recorder.mimeType || mimeType || 'video/webm';
      resolve({ blob: new Blob(chunks, { type }), extension: type.includes('mp4') ? 'mp4' : 'webm' });
    };
  });
  recorder.start(500);

  return {
    stop: () => recorder.state !== 'inactive' && recorder.stop(),
    done,
  };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
