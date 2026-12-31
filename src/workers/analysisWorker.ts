/// <reference lib="webworker" />

import { analyzeFullBuffer, AnalyzeBufferOptions } from '../utils/analyzer';
import type { FileAnalysisSummary } from '../types';

export interface AnalysisWorkerRequest {
  id: number;
  buffer: Uint8Array;
  fileName: string;
  blockSize: number;
  stepSize: number;
  modelType: 'random_forest' | 'logistic_regression' | 'heuristic';
  relativePath?: string;
  options?: AnalyzeBufferOptions;
}

export type AnalysisWorkerResponse =
  | { id: number; ok: true; summary: FileAnalysisSummary }
  | { id: number; ok: false; error: string };

self.onmessage = (event: MessageEvent<AnalysisWorkerRequest>) => {
  const req = event.data;
  try {
    const summary = analyzeFullBuffer(
      req.buffer,
      req.fileName,
      req.blockSize,
      req.stepSize,
      req.modelType,
      req.relativePath,
      req.options
    );
    const msg: AnalysisWorkerResponse = { id: req.id, ok: true, summary };
    self.postMessage(msg);
  } catch (err) {
    const message =
      err instanceof Error ? `${err.name}: ${err.message}` : String(err || 'Unbekannter Analysefehler');
    const msg: AnalysisWorkerResponse = { id: req.id, ok: false, error: message };
    self.postMessage(msg);
  }
};
