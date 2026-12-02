import { analyzeAudio } from './analysis';
import { finishRing, simulateSector } from './ring';
import type { TaskRequest, TaskResponse } from './types';

/**
 * Worker generic: primește o sarcină (analiză, un sector de nisip sau finalizarea
 * unui inel), o rulează și trimite înapoi rezultatul. Mai multe astfel de workere
 * lucrează în paralel (vezi pool.ts).
 */

interface WorkerScope {
  postMessage(msg: TaskResponse, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<TaskRequest>) => void) | null;
}

const ctx = self as unknown as WorkerScope;

ctx.onmessage = (e: MessageEvent<TaskRequest>) => {
  const req = e.data;
  const progress = (p: number) => ctx.postMessage({ id: req.id, type: 'progress', progress: p }, []);
  try {
    if (req.task === 'analyze') {
      const value = analyzeAudio(req.samples, req.sampleRate, progress);
      ctx.postMessage({ id: req.id, type: 'result', value }, [value.envelope.buffer]);
    } else if (req.task === 'sector') {
      const value = simulateSector(req.layout, req.terms, req.a0, req.a1, req.seed, progress);
      ctx.postMessage({ id: req.id, type: 'result', value }, [value.counts.buffer]);
    } else {
      const value = finishRing(req.layout, req.counts, req.spawnCells, req.particles);
      ctx.postMessage({ id: req.id, type: 'result', value }, [value.buffer]);
    }
  } catch (err) {
    ctx.postMessage({ id: req.id, type: 'error', message: err instanceof Error ? err.message : String(err) }, []);
  }
};
