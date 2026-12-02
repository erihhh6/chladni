import type { TaskRequest, TaskResponse } from './types';

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
export type Task = DistributiveOmit<TaskRequest, 'id'>;

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  onProgress?: (p: number) => void;
}

/** Câte workere pornim: toate nucleele minus unul pentru pagină, între 2 și 8. */
export function poolSize(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return Math.min(8, Math.max(2, cores - 1));
}

/** Un grup de workere care primesc sarcini pe rând, cât sunt libere. */
export class WorkerPool {
  readonly size: number;
  private readonly workers: Worker[] = [];
  private readonly idle: Worker[] = [];
  private readonly queue: { req: TaskRequest; transfer: Transferable[] }[] = [];
  private readonly pending = new Map<number, Pending>();
  private readonly busy = new Map<Worker, number>();
  private nextId = 1;
  private closed = false;

  constructor(size = poolSize()) {
    this.size = size;
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<TaskResponse>) => this.onMessage(w, e.data);
      w.onerror = (e) => this.onMessage(w, { id: this.busy.get(w) ?? -1, type: 'error', message: e.message });
      this.workers.push(w);
      this.idle.push(w);
    }
  }

  run<T>(task: Task, transfer: Transferable[] = [], onProgress?: (p: number) => void): Promise<T> {
    if (this.closed) return Promise.reject(new Error('anulat'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      this.queue.push({ req: { ...task, id } as TaskRequest, transfer });
      this.pump();
    });
  }

  terminate(): void {
    this.closed = true;
    for (const w of this.workers) w.terminate();
    for (const p of this.pending.values()) p.reject(new Error('anulat'));
    this.pending.clear();
  }

  private pump(): void {
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop()!;
      const { req, transfer } = this.queue.shift()!;
      this.busy.set(w, req.id);
      w.postMessage(req, transfer);
    }
  }

  private onMessage(w: Worker, msg: TaskResponse): void {
    const p = this.pending.get(msg.id);
    if (msg.type === 'progress') {
      p?.onProgress?.(msg.progress);
      return;
    }
    this.pending.delete(msg.id);
    this.busy.delete(w);
    this.idle.push(w);
    if (msg.type === 'result') p?.resolve(msg.value);
    else p?.reject(new Error(msg.message));
    this.pump();
  }
}
