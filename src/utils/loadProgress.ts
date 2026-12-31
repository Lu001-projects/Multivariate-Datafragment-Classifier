/**
 * Pure progress calculation and formatting utilities for file & corpus loading.
 */

export type LoadPhase = 'idle' | 'reading' | 'analyzing' | 'done' | 'cancelled' | 'error';

export interface LoadProgressState {
  phase: LoadPhase;
  sourceLabel: string;
  currentFileName: string;
  processedFiles: number;
  totalFiles: number;
  processedBytes: number;
  totalBytes: number;
  percent: number;
  failedFiles: number;
  skippedEmptyFiles: number;
  durationMs: number;
  message?: string;
}

export function createIdleProgress(): LoadProgressState {
  return {
    phase: 'idle',
    sourceLabel: 'Dateien',
    currentFileName: '',
    processedFiles: 0,
    totalFiles: 0,
    processedBytes: 0,
    totalBytes: 0,
    percent: 0,
    failedFiles: 0,
    skippedEmptyFiles: 0,
    durationMs: 0,
  };
}

/**
 * Formats a byte count using German decimal notation (B / KB / MB).
 */
export function formatByteSize(bytes: number): string {
  const safe = Math.max(0, bytes);
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Computes a clamped 0..100 progress percentage combining byte progress (weighted 70%)
 * and file-count progress (weighted 30%) so both large and many small files animate smoothly.
 * Reading occupies 0..45% and analysis occupies 45..100% when `includeAnalysis` is true.
 */
export function computeLoadPercent(params: {
  phase: LoadPhase;
  processedFiles: number;
  totalFiles: number;
  processedBytes: number;
  totalBytes: number;
  includeAnalysis?: boolean;
}): number {
  const {
    phase,
    processedFiles,
    totalFiles,
    processedBytes,
    totalBytes,
    includeAnalysis = true,
  } = params;

  if (phase === 'idle') return 0;
  if (phase === 'done') return 100;

  const safeTotalFiles = Math.max(1, totalFiles);
  const fileRatio = Math.min(1, Math.max(0, processedFiles / safeTotalFiles));
  const byteRatio =
    totalBytes > 0 ? Math.min(1, Math.max(0, processedBytes / totalBytes)) : fileRatio;

  const blended = 0.7 * byteRatio + 0.3 * fileRatio;

  if (!includeAnalysis) {
    return Math.round(blended * 100);
  }
  if (phase === 'reading') {
    return Math.round(blended * 45);
  }
  if (phase === 'analyzing') {
    return Math.round(45 + blended * 55);
  }
  return Math.round(blended * 100);
}

/**
 * Yields control to the browser event loop so React commits and paints progress bar updates.
 */
export function yieldToUI(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Computes a deterministic cache key for an artifact's analysis configuration.
 */
export function getAnalysisCacheKey(
  artifactId: string,
  blockSize: number,
  stepSize: number,
  modelId: string
): string {
  return `${artifactId}::${blockSize}::${stepSize}::${modelId}`;
}
