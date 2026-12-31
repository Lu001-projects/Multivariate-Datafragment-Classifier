/**
 * Reusable Web Worker client with hard per-file timeout and instant termination.
 * Guarantees that a pathological file or slow zlib call can NEVER freeze the React UI.
 */

import { analyzeFullBuffer, AnalyzeBufferOptions } from './analyzer';
import type { FileAnalysisSummary } from '../types';
import type { AnalysisWorkerRequest, AnalysisWorkerResponse } from '../workers/analysisWorker';

export const DEFAULT_ANALYSIS_TIMEOUT_MS = 10000;

export class AnalysisTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Zeitüberschreitung (Analyse dauerte länger als ${(timeoutMs / 1000).toFixed(0)} s)`);
    this.name = 'AnalysisTimeoutError';
  }
}

export class AnalysisAbortedError extends Error {
  constructor() {
    super('Analyse durch Benutzer abgebrochen');
    this.name = 'AnalysisAbortedError';
  }
}

interface PendingTask {
  id: number;
  timer: ReturnType<typeof setTimeout>;
  resolve: (summary: FileAnalysisSummary) => void;
  reject: (err: Error) => void;
}

export interface AnalyzeJobParams {
  buffer: Uint8Array;
  fileName: string;
  blockSize: number;
  stepSize: number;
  modelType: 'random_forest' | 'logistic_regression' | 'heuristic';
  relativePath?: string;
  options?: AnalyzeBufferOptions;
  timeoutMs?: number;
}

export class WorkerAnalyzerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending: PendingTask | null = null;

  private ensureWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;

    try {
      const worker = new Worker(new URL('../workers/analysisWorker.ts', import.meta.url), {
        type: 'module',
      });

      worker.onmessage = (event: MessageEvent<AnalysisWorkerResponse>) => {
        const res = event.data;
        const current = this.pending;
        if (!current || current.id !== res.id) return;
        clearTimeout(current.timer);
        this.pending = null;
        if (res.ok === true) {
          current.resolve(res.summary);
        } else {
          const errMsg = 'error' in res ? res.error : undefined;
          current.reject(new Error(errMsg || 'Analysefehler im Worker'));
        }
      };

      worker.onerror = (event: ErrorEvent) => {
        const current = this.pending;
        const detail = event.message || 'Unbekannter Worker-Fehler';
        this.terminateWorker();
        if (current) {
          clearTimeout(current.timer);
          this.pending = null;
          current.reject(new Error(detail));
        }
      };

      this.worker = worker;
      return worker;
    } catch {
      return null;
    }
  }

  private terminateWorker(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore termination errors
      }
      this.worker = null;
    }
  }

  public analyze(params: AnalyzeJobParams): Promise<FileAnalysisSummary> {
    const worker = this.ensureWorker();
    if (!worker) {
      // Fallback for non-Worker environments (e.g. unit tests)
      return Promise.resolve(
        analyzeFullBuffer(
          params.buffer,
          params.fileName,
          params.blockSize,
          params.stepSize,
          params.modelType,
          params.relativePath,
          params.options
        )
      );
    }

    if (this.pending) {
      this.abortCurrent();
    }

    const timeoutMs = params.timeoutMs ?? DEFAULT_ANALYSIS_TIMEOUT_MS;
    const id = this.nextId++;

    // Transfer a copy if needed so caller buffer isn't detached unexpectedly
    const transferable = new Uint8Array(params.buffer.byteLength);
    transferable.set(params.buffer);

    return new Promise<FileAnalysisSummary>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending && this.pending.id === id) {
          this.pending = null;
          this.terminateWorker();
          reject(new AnalysisTimeoutError(timeoutMs));
        }
      }, timeoutMs);

      this.pending = { id, timer, resolve, reject };

      const payload: AnalysisWorkerRequest = {
        id,
        buffer: transferable,
        fileName: params.fileName,
        blockSize: params.blockSize,
        stepSize: params.stepSize,
        modelType: params.modelType,
        relativePath: params.relativePath,
        options: params.options,
      };

      try {
        worker.postMessage(payload, [transferable.buffer]);
      } catch (err) {
        clearTimeout(timer);
        this.pending = null;
        this.terminateWorker();
        reject(err instanceof Error ? err : new Error('Nachricht an Worker fehlgeschlagen'));
      }
    });
  }

  public abortCurrent(): void {
    const current = this.pending;
    this.pending = null;
    if (current) {
      clearTimeout(current.timer);
      current.reject(new AnalysisAbortedError());
    }
    this.terminateWorker();
  }

  public dispose(): void {
    this.abortCurrent();
  }
}
