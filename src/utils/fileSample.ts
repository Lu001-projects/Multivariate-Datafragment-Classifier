/**
 * Memory-safe file reader using Blob.slice() so even multi-gigabyte archives,
 * videos, or encrypted images inside large folders can be analyzed in milliseconds
 * without calling file.arrayBuffer() on the entire file.
 */

export const MAX_DIRECT_READ_BYTES = 4 * 1024 * 1024; // 4 MiB
const HEADER_SLICE_BYTES = 128 * 1024; // 128 KiB
const TAIL_SLICE_BYTES = 128 * 1024; // 128 KiB
const INTERIOR_SLICE_COUNT = 30;
const INTERIOR_SLICE_BYTES = 32 * 1024; // 32 KiB
const READ_TIMEOUT_MS = 15000;

export interface FileSampleResult {
  buffer: Uint8Array;
  originalSize: number;
  isSampled: boolean;
  estimatedTotalBlocks: number;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Zeitüberschreitung beim Lesen von ${label}`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function estimateTotalBlocks(totalBytes: number, blockSize: number, stepSize?: number): number {
  const safeBlock = Math.max(1, Math.floor(blockSize));
  const safeStep = Math.max(1, Math.floor(stepSize !== undefined ? stepSize : safeBlock));
  if (totalBytes <= 0) return 0;
  const lastStart = totalBytes > safeBlock ? totalBytes - safeBlock : 0;
  return safeStep >= safeBlock
    ? Math.ceil(totalBytes / safeStep)
    : Math.floor(lastStart / safeStep) + 1;
}

/**
 * Reads a File/Blob safely for statistical block analysis & ELDA scoring.
 * Files <= 4 MiB are read in full. Larger files use stratified Blob.slice() chunks
 * covering header, evenly spaced interior windows, and tail (~1.2 MiB total RAM).
 */
export async function readFileSample(
  blob: Blob,
  blockSize: number = 2048,
  stepSize?: number,
  label: string = 'Datei'
): Promise<FileSampleResult> {
  const originalSize = blob.size;
  const estimatedTotalBlocks = estimateTotalBlocks(originalSize, blockSize, stepSize);

  if (originalSize <= MAX_DIRECT_READ_BYTES) {
    const raw = await withTimeout(blob.arrayBuffer(), READ_TIMEOUT_MS, label);
    return {
      buffer: new Uint8Array(raw),
      originalSize,
      isSampled: false,
      estimatedTotalBlocks,
    };
  }

  // Stratified disk read: header + evenly spaced interior chunks + tail
  const ranges: Array<[number, number]> = [];
  const addRange = (start: number, end: number) => {
    const s = Math.max(0, Math.min(originalSize, Math.floor(start)));
    const e = Math.max(s, Math.min(originalSize, Math.floor(end)));
    if (e <= s) return;
    if (ranges.length > 0 && s <= ranges[ranges.length - 1][1]) {
      ranges[ranges.length - 1][1] = Math.max(ranges[ranges.length - 1][1], e);
    } else {
      ranges.push([s, e]);
    }
  };

  addRange(0, HEADER_SLICE_BYTES);

  const interiorStart = HEADER_SLICE_BYTES;
  const interiorEnd = Math.max(interiorStart, originalSize - TAIL_SLICE_BYTES);
  const interiorSpan = interiorEnd - interiorStart;

  if (interiorSpan > INTERIOR_SLICE_BYTES) {
    const step = (interiorSpan - INTERIOR_SLICE_BYTES) / Math.max(1, INTERIOR_SLICE_COUNT - 1);
    for (let i = 0; i < INTERIOR_SLICE_COUNT; i++) {
      const start = interiorStart + Math.floor(i * step);
      addRange(start, start + INTERIOR_SLICE_BYTES);
    }
  } else if (interiorSpan > 0) {
    addRange(interiorStart, interiorEnd);
  }

  addRange(originalSize - TAIL_SLICE_BYTES, originalSize);

  const chunks: Uint8Array[] = [];
  let totalRead = 0;
  for (const [start, end] of ranges) {
    const part = await withTimeout(blob.slice(start, end).arrayBuffer(), READ_TIMEOUT_MS, label);
    const bytes = new Uint8Array(part);
    chunks.push(bytes);
    totalRead += bytes.byteLength;
  }

  const combined = new Uint8Array(totalRead);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return {
    buffer: combined,
    originalSize,
    isSampled: true,
    estimatedTotalBlocks,
  };
}
