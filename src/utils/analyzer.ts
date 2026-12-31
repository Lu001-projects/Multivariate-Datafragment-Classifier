/**
 * Hochschule Niederrhein (HSNR)
 * Frontend Multivariate Statistical Calculation, RQI, ELDA & ML Engine
 */

import { zlibSync } from 'fflate';
import {
  ByteFragmentMetrics,
  ClassificationResult,
  DataCategoryType,
  EldaClassification,
  EldaResult,
  EldaSubScores,
  EldaWeights,
  FileAnalysisSummary,
} from '../types';

// ASCII printable lookup table: 0x20..0x7E + \t, \n, \r (much faster than Set.has)
const ASCII_PRINTABLE_TABLE = new Uint8Array(256);
for (let i = 0x20; i <= 0x7E; i++) ASCII_PRINTABLE_TABLE[i] = 1;
ASCII_PRINTABLE_TABLE[0x09] = 1;
ASCII_PRINTABLE_TABLE[0x0A] = 1;
ASCII_PRINTABLE_TABLE[0x0D] = 1;

const MAX_ANALYZE_BLOCKS = 512;
const MAX_ELDA_WINDOWS = 512;
const LARGE_FILE_BYTE_SAMPLE_THRESHOLD = 4 * 1024 * 1024; // 4 MiB
const LARGE_FILE_SAMPLE_CHUNK = 4096;
const LARGE_FILE_SAMPLE_CHUNKS = 256; // 1 MiB stratified total sample

function isAsciiPrintable(byte: number): boolean {
  return ASCII_PRINTABLE_TABLE[byte] === 1;
}

/**
 * Generates block offsets across [0, totalBytes) capped at `maxBlocks`.
 * Always preserves exact offsets for small/normal files, and guarantees header + tail
 * coverage via stratified sampling for very large files so partial encryption is caught.
 */
export function buildStratifiedOffsets(
  totalBytes: number,
  blockSize: number,
  stepSize: number,
  maxBlocks: number = MAX_ANALYZE_BLOCKS
): { offsets: number[]; estimatedTotalBlocks: number; isSampled: boolean } {
  const safeBlock = Math.max(1, Math.floor(blockSize));
  const safeStep = Math.max(1, Math.floor(stepSize));
  if (totalBytes <= 0) {
    return { offsets: [], estimatedTotalBlocks: 0, isSampled: false };
  }

  const lastStart = totalBytes > safeBlock ? totalBytes - safeBlock : 0;
  const estimatedTotalBlocks =
    safeStep >= safeBlock
      ? Math.ceil(totalBytes / safeStep)
      : Math.floor(lastStart / safeStep) + 1;

  if (estimatedTotalBlocks <= maxBlocks) {
    const offsets: number[] = [];
    let off = 0;
    while (off < totalBytes) {
      offsets.push(off);
      off += safeStep;
      if (safeStep >= safeBlock && off >= totalBytes) break;
      if (safeStep < safeBlock && off > lastStart && offsets[offsets.length - 1] >= lastStart) break;
    }
    return { offsets, estimatedTotalBlocks: offsets.length, isSampled: false };
  }

  const cap = Math.max(2, maxBlocks);
  const offsets: number[] = [];
  for (let i = 0; i < cap; i++) {
    const rawOff = Math.floor((i * lastStart) / (cap - 1));
    if (offsets.length === 0 || rawOff > offsets[offsets.length - 1]) {
      offsets.push(rawOff);
    }
  }
  return { offsets, estimatedTotalBlocks, isSampled: true };
}

const ENCRYPTION_EXTENSIONS = new Set([
  'enc', 'encrypted', 'locked', 'crypt', 'crypted', 'crypto', 'aes', 'gpg',
  'pgp', 'ransom', 'wcry', 'wncry', 'locky', 'cerber', 'ryuk', 'conti',
  'akira', 'blackcat', 'alphv', 'revil', 'maze', 'egregor', 'bitlocker',
  'age', 'kdbx', 'vault', 'sealed',
]);

const GENERIC_BINARY_EXTENSIONS = new Set(['bin', 'dat', 'tmp', 'payload']);

const KNOWN_HIGH_ENTROPY_EXTENSIONS = new Set([
  'zip', 'gz', 'gzip', 'tgz', 'bz2', 'xz', 'zst', 'zstd', '7z', 'rar', 'cab',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'heic', 'heif', 'tif', 'tiff',
  'mp3', 'mp4', 'm4a', 'm4v', 'mov', 'avi', 'mkv', 'webm', 'ogg', 'opus', 'flac', 'aac',
  'pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'jar', 'war', 'apk', 'ipa',
  'woff', 'woff2', 'wasm', 'whl', 'lz4', 'br', 'dmg', 'iso',
]);

function clip(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Computes 256-bin histogram of byte occurrences
 */
export function calculateByteCounts(data: Uint8Array): number[] {
  const counts = new Array<number>(256).fill(0);
  for (let i = 0; i < data.length; i++) {
    counts[data[i]]++;
  }
  return counts;
}

/**
 * Calculates Shannon Entropy H = - sum(p * log2(p))
 */
export function calculateEntropy(data: Uint8Array, counts?: number[]): number {
  const n = data.length;
  if (n === 0) return 0;
  const c = counts || calculateByteCounts(data);
  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    if (c[i] > 0) {
      const p = c[i] / n;
      entropy -= p * Math.log2(p);
    }
  }
  return Math.max(0, Math.min(8.0, entropy));
}

/**
 * Calculates conditional byte entropy H1 = H(X_t | X_{t-1}) for Markov order-1 analysis
 */
export function calculateMarkovH1(data: Uint8Array): number {
  const n = data.length;
  if (n < 2) return 0;

  // Use flat Int32Array of size 65536 for transition counts (prev, curr)
  const transitions = new Int32Array(256 * 256);
  const prevCounts = new Int32Array(256);

  const totalPairs = n - 1;
  for (let i = 0; i < totalPairs; i++) {
    const a = data[i];
    const b = data[i + 1];
    prevCounts[a]++;
    transitions[(a << 8) | b]++;
  }

  let h1 = 0;
  for (let a = 0; a < 256; a++) {
    const paCount = prevCounts[a];
    if (paCount === 0) continue;
    const rowOffset = a << 8;
    const pA = paCount / totalPairs;
    let condEntropy = 0;
    for (let b = 0; b < 256; b++) {
      const abCount = transitions[rowOffset | b];
      if (abCount > 0) {
        const pBGivenA = abCount / paCount;
        condEntropy -= pBGivenA * Math.log2(pBGivenA);
      }
    }
    h1 += pA * condEntropy;
  }
  return clip(h1, 0, 8.0);
}

/**
 * Calculates Pearson's Chi-Square Goodness-of-Fit vs Uniform Distribution
 */
export function calculateChiSquare(data: Uint8Array, counts?: number[]): { chi2: number; pValue: number } {
  const n = data.length;
  if (n === 0) return { chi2: 0, pValue: 1.0 };
  const c = counts || calculateByteCounts(data);
  const expected = n / 256.0;
  if (expected <= 0) return { chi2: 0, pValue: 1.0 };

  let chi2 = 0;
  for (let i = 0; i < 256; i++) {
    const diff = c[i] - expected;
    chi2 += (diff * diff) / expected;
  }

  // Wilson-Hilferty approximation for p-value with df=255
  const df = 255.0;
  const z = (Math.pow(chi2 / df, 1 / 3) - (1.0 - 2.0 / (9.0 * df))) / Math.sqrt(2.0 / (9.0 * df));
  const pValue = Math.max(0, Math.min(1, 0.5 * (1 - erf(z / Math.SQRT2))));

  return { chi2, pValue };
}

function erf(x: number): number {
  const sign = x >= 0 ? 1 : -1;
  x = Math.abs(x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const t = 1.0 / (1.0 + p * x);
  const y = 1.0 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-x * x));
  return sign * y;
}

/**
 * Calculates arithmetic mean of bytes
 */
export function calculateMean(data: Uint8Array): number {
  if (data.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i];
  return sum / data.length;
}

/**
 * Calculates serial correlation (lag-1 autocorrelation)
 */
export function calculateSerialCorrelation(data: Uint8Array, meanVal?: number): number {
  const n = data.length;
  if (n <= 1) return 0;
  const mu = meanVal !== undefined ? meanVal : calculateMean(data);

  let num = 0;
  let den = 0;
  for (let i = 0; i < n - 1; i++) {
    num += (data[i] - mu) * (data[i + 1] - mu);
  }
  for (let i = 0; i < n; i++) {
    den += (data[i] - mu) * (data[i] - mu);
  }

  if (Math.abs(den) < 1e-12) return 0;
  return Math.max(-1.0, Math.min(1.0, num / den));
}

/**
 * Calculates standard deviation of byte frequencies (deviation from uniform expected count)
 */
export function calculateStdDev(data: Uint8Array, counts?: number[]): number {
  const n = data.length;
  if (n === 0) return 0;
  const c = counts || calculateByteCounts(data);
  const expected = n / 256.0;
  let variance = 0;
  for (let i = 0; i < 256; i++) {
    variance += (c[i] - expected) ** 2;
  }
  return Math.sqrt(variance / 256.0);
}

/**
 * Calculates standard deviation of raw byte values [0..255] (theoretical uniform ≈ 73.90)
 */
export function calculateByteValueStdDev(data: Uint8Array, meanVal?: number): number {
  const n = data.length;
  if (n === 0) return 0;
  const mu = meanVal !== undefined ? meanVal : calculateMean(data);
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const d = data[i] - mu;
    variance += d * d;
  }
  return Math.sqrt(variance / n);
}

/**
 * 2D Monte Carlo Pi estimation from consecutive byte pairs
 */
export function calculateMonteCarloPi(data: Uint8Array): { pi: number; errorPct: number } {
  const pairs = Math.floor(data.length / 2);
  if (pairs === 0) return { pi: 0, errorPct: 100 };

  let inCircle = 0;
  for (let i = 0; i < pairs * 2; i += 2) {
    const x = (data[i] + 0.5) / 256.0;
    const y = (data[i + 1] + 0.5) / 256.0;
    if (x * x + y * y <= 1.0) inCircle++;
  }
  const estPi = (4.0 * inCircle) / pairs;
  const errorPct = (Math.abs(estPi - Math.PI) / Math.PI) * 100.0;
  return { pi: estPi, errorPct };
}

/**
 * Real zlib/DEFLATE recompression ratio: |zlib(data)| / |data|
 * Subtracts fixed 6-byte zlib header/trailer overhead for small buffers so pure compression ratio is accurate.
 */
export function calculateRecompressionRatio(data: Uint8Array, level: 1 | 6 = 6): number {
  const n = data.length;
  if (n === 0) return 0;
  try {
    const sample = n > 262144 ? data.subarray(0, 262144) : data;
    const compressed = zlibSync(sample, { level });
    const rawLen = Math.max(1, compressed.length - (sample.length < 4096 ? 6 : 0));
    return rawLen / sample.length;
  } catch {
    return 1.0;
  }
}

/**
 * Calculates RQI = 0.5·D_χ² + 0.3·D_π + 0.2·D_rek
 * Normalized sub-scores ∈ [0, 1] where 1.0 = maximum randomness/encryption-like behavior.
 */
export function calculateRQI(
  chi2: number,
  mcErrorPct: number,
  recompressionRatio: number
): { rqi: number; dChi2: number; dPi: number; dRek: number } {
  const dChi2 = clip(Math.exp(-Math.abs(chi2 - 255.0) / 180.0), 0, 1);
  const dPi = clip(1.0 - mcErrorPct / 25.0, 0, 1);
  const dRek = clip((recompressionRatio - 0.5) / 0.5, 0, 1);
  const rqi = 0.5 * dChi2 + 0.3 * dPi + 0.2 * dRek;
  return { rqi: clip(rqi, 0, 1), dChi2, dPi, dRek };
}

/**
 * Detects known file format from magic bytes and extension
 */
function detectFileFormat(
  data: Uint8Array,
  fileName: string
): { format: string; ext: string; baselineExpectedHigh: boolean; isKnownFormat: boolean } {
  const parts = fileName.toLowerCase().split('.');
  const ext = parts.length > 1 ? parts[parts.length - 1] : '';

  const startsWith = (bytes: number[], offset = 0): boolean => {
    if (data.length < offset + bytes.length) return false;
    for (let i = 0; i < bytes.length; i++) {
      if (data[offset + i] !== bytes[i]) return false;
    }
    return true;
  };

  if (startsWith([0x50, 0x4b, 0x03, 0x04]) || startsWith([0x50, 0x4b, 0x05, 0x06])) {
    return { format: 'ZIP/OOXML-Container', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x1f, 0x8b])) {
    return { format: 'GZIP-Archiv', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { format: 'PNG-Bild', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0xff, 0xd8, 0xff])) {
    return { format: 'JPEG-Bild', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x47, 0x49, 0x46, 0x38])) {
    return { format: 'GIF-Bild', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x25, 0x50, 0x44, 0x46])) {
    return { format: 'PDF-Dokument', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) {
    return { format: '7-Zip-Archiv', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) {
    return { format: 'RAR-Archiv', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x42, 0x5a, 0x68])) {
    return { format: 'BZIP2-Archiv', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) {
    return { format: 'XZ-Archiv', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x66, 0x74, 0x79, 0x70], 4)) {
    return { format: 'MP4/HEIC-Container', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x52, 0x49, 0x46, 0x46])) {
    return { format: 'RIFF (WEBP/AVI/WAV)', ext, baselineExpectedHigh: ext === 'webp' || ext === 'avi', isKnownFormat: true };
  }
  if (startsWith([0x4f, 0x67, 0x67, 0x53])) {
    return { format: 'OGG-Audio/Video', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x66, 0x4c, 0x61, 0x43])) {
    return { format: 'FLAC-Audio', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x49, 0x44, 0x33]) || startsWith([0xff, 0xfb])) {
    return { format: 'MP3-Audio', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x1a, 0x45, 0xdf, 0xa3])) {
    return { format: 'MKV/WebM-Video', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x00, 0x61, 0x73, 0x6d])) {
    return { format: 'WebAssembly (WASM)', ext, baselineExpectedHigh: true, isKnownFormat: true };
  }
  if (startsWith([0x7f, 0x45, 0x4c, 0x46])) {
    return { format: 'ELF-Executable', ext, baselineExpectedHigh: false, isKnownFormat: true };
  }
  if (startsWith([0x4d, 0x5a])) {
    return { format: 'PE/MZ-Executable', ext, baselineExpectedHigh: false, isKnownFormat: true };
  }
  if (startsWith([0x53, 0x51, 0x4c, 0x69, 0x74, 0x65])) {
    return { format: 'SQLite-Datenbank', ext, baselineExpectedHigh: false, isKnownFormat: true };
  }

  if (KNOWN_HIGH_ENTROPY_EXTENSIONS.has(ext) && !ENCRYPTION_EXTENSIONS.has(ext)) {
    return { format: `Bekanntes Medien-/Archivformat (.${ext})`, ext, baselineExpectedHigh: true, isKnownFormat: true };
  }

  if (['txt', 'csv', 'json', 'xml', 'html', 'md', 'log', 'py', 'ts', 'tsx', 'js', 'c', 'cpp', 'h', 'yaml', 'yml', 'ini', 'sql'].includes(ext)) {
    return { format: `Text-/Quellcode (.${ext})`, ext, baselineExpectedHigh: false, isKnownFormat: true };
  }

  return { format: 'Unbekanntes Binärformat', ext, baselineExpectedHigh: false, isKnownFormat: false };
}

/**
 * Full ELDA Algorithm (Exact formula from thesis specification):
 * ELDA = 100 · f_fmt · clip( p_perm · max( v_comp · S , f_partial ) + b , 0 , 1 )
 */
export function calculateELDA(data: Uint8Array, fileName: string = 'sample.bin'): EldaResult {
  const n = data.length;
  const usesMarkov = n >= 32768;

  const weights: EldaWeights = usesMarkov
    ? {
        s_entropy: 0.15,
        s_windows: 0.14,
        s_incompressible: 0.15,
        s_block: 0.10,
        s_markov: 0.10,
        s_body: 0.07,
        s_structure: 0.07,
        s_coherence: 0.04,
        s_partial: 0.18,
      }
    : {
        s_entropy: 0.18,
        s_windows: 0.16,
        s_incompressible: 0.16,
        s_block: 0.12,
        s_markov: 0.0,
        s_body: 0.08,
        s_structure: 0.08,
        s_coherence: 0.04,
        s_partial: 0.18,
      };

  if (n === 0) {
    return {
      score: 0,
      classification: 'unauffällig',
      usesMarkov: false,
      weightedSumS: 0,
      subScores: {
        s_entropy: 0,
        s_windows: 0,
        s_incompressible: 0,
        s_block: 0,
        s_markov: null,
        s_body: 0,
        s_structure: 0,
        s_coherence: 0,
        s_partial: 0,
      },
      weights,
      factors: {
        v_comp: 1.0,
        v_comp_relaxed: false,
        f_partial: 0,
        p_perm: 1.0,
        b: 0,
        f_fmt: 1.0,
        baselineExpectedHigh: false,
      },
      diagnostics: {
        globalEntropy: 0,
        markovH1: null,
        ratioBody: 0,
        share4KiBGe75: 0,
        gapBodyHeader: 0,
        headerEntropy: 0,
        bodyEntropy: 0,
        detectedFormat: 'Leere Datei',
        isUniquePermutation: false,
      },
    };
  }

  // For very large files (> 4 MiB), use stratified 4-KiB chunks (1 MiB total) so giant
  // archives/videos/encrypted images complete in milliseconds without browser stalls.
  let globalCounts: number[];
  let globalSampleSize: number;
  let globalAsciiCount = 0;

  if (n > LARGE_FILE_BYTE_SAMPLE_THRESHOLD) {
    globalCounts = new Array<number>(256).fill(0);
    globalSampleSize = 0;
    const maxStart = Math.max(0, n - LARGE_FILE_SAMPLE_CHUNK);
    for (let i = 0; i < LARGE_FILE_SAMPLE_CHUNKS; i++) {
      const start = Math.floor((i * maxStart) / Math.max(1, LARGE_FILE_SAMPLE_CHUNKS - 1));
      const end = Math.min(n, start + LARGE_FILE_SAMPLE_CHUNK);
      for (let j = start; j < end; j++) {
        const b = data[j];
        globalCounts[b]++;
        if (ASCII_PRINTABLE_TABLE[b] === 1) globalAsciiCount++;
      }
      globalSampleSize += end - start;
    }
  } else {
    globalCounts = calculateByteCounts(data);
    globalSampleSize = n;
    for (let i = 0; i < n; i++) {
      if (ASCII_PRINTABLE_TABLE[data[i]] === 1) globalAsciiCount++;
    }
  }

  let globalEntropy = 0;
  for (let i = 0; i < 256; i++) {
    if (globalCounts[i] > 0) {
      const p = globalCounts[i] / Math.max(1, globalSampleSize);
      globalEntropy -= p * Math.log2(p);
    }
  }
  globalEntropy = clip(globalEntropy, 0, 8.0);

  // Unique permutation check (for 32 <= n <= 1024 and all bytes unique)
  let uniqueBytes = 0;
  for (let i = 0; i < 256; i++) {
    if (globalCounts[i] > 0) uniqueBytes++;
  }
  const isUniquePermutation = n >= 32 && n <= 1024 && uniqueBytes === n;

  // s_entropy: global Shannon entropy normalized [5.5 -> 0, 7.95 -> 1]
  const s_entropy = clip((globalEntropy - 5.5) / 2.45, 0, 1);

  // s_windows: 4-KiB windows (stratified cap of MAX_ELDA_WINDOWS for huge files)
  const winSize = 4096;
  const windowEntropies: number[] = [];
  if (n >= winSize) {
    const winPlan = buildStratifiedOffsets(n, winSize, winSize, MAX_ELDA_WINDOWS);
    for (const off of winPlan.offsets) {
      const end = Math.min(n, off + winSize);
      if (end - off >= 512) {
        windowEntropies.push(calculateEntropy(data.subarray(off, end)));
      }
    }
    if (windowEntropies.length === 0) {
      windowEntropies.push(globalEntropy);
    }
  } else {
    windowEntropies.push(globalEntropy);
  }
  const high4KiBCount = windowEntropies.filter((h) => h >= 7.5).length;
  const share4KiBGe75 = high4KiBCount / Math.max(1, windowEntropies.length);
  const meanWindowH = windowEntropies.reduce((a, b) => a + b, 0) / Math.max(1, windowEntropies.length);
  const s_windows = clip(0.5 * share4KiBGe75 + 0.5 * clip((meanWindowH - 6.0) / 1.95, 0, 1), 0, 1);

  // Body / header / footer slices
  const headerLen = n >= 1024 ? Math.min(512, Math.floor(n / 6)) : Math.max(1, Math.floor(n / 4));
  const bodyStart = n >= 1024 ? headerLen : 0;
  const bodyEnd = n >= 1024 ? Math.max(bodyStart + 256, n - headerLen) : n;
  const headerSlice = data.subarray(0, headerLen);
  const bodySlice = data.subarray(bodyStart, Math.min(bodyEnd, n));

  const headerEntropy = calculateEntropy(headerSlice);
  const bodyEntropy = calculateEntropy(bodySlice);
  const gapBodyHeader = bodyEntropy - headerEntropy;

  // s_incompressible: zlib recompression ratio on body (level 1 for large slices keeps corpus scans fast)
  const ratioBody = calculateRecompressionRatio(bodySlice, bodySlice.length > 65536 ? 1 : 6);
  const s_incompressible = clip((ratioBody - 0.70) / 0.30, 0, 1);

  // s_block: 256-B block profile (expected uniform entropy for 256 B is ~7.18 bit/B)
  const blockEntropies: number[] = [];
  const step256 = n > 256 * 512 ? Math.floor(n / 512) : 256;
  if (n >= 256) {
    for (let off = 0; off + 256 <= n; off += step256) {
      blockEntropies.push(calculateEntropy(data.subarray(off, off + 256)));
    }
  } else {
    blockEntropies.push(globalEntropy);
  }
  const highBlockShare = blockEntropies.filter((h) => h >= 6.95).length / Math.max(1, blockEntropies.length);
  const meanBlockH = blockEntropies.reduce((a, b) => a + b, 0) / Math.max(1, blockEntropies.length);
  const s_block = clip(0.5 * highBlockShare + 0.5 * clip((meanBlockH - 5.2) / 2.0, 0, 1), 0, 1);

  // s_markov: conditional byte entropy H1 (only for n >= 32 KiB)
  const markovH1 = usesMarkov ? calculateMarkovH1(data.length > 262144 ? data.subarray(0, 262144) : data) : null;
  const s_markov = markovH1 !== null ? clip((markovH1 - 5.0) / 2.85, 0, 1) : null;

  // s_body: Header/Body/Tail profile
  const bodyHighScore = clip((bodyEntropy - 5.5) / 2.45, 0, 1);
  const flatGapScore = Math.abs(gapBodyHeader) < 0.8 ? 1.0 : clip(1.0 - Math.abs(gapBodyHeader) / 4.0, 0, 1);
  const s_body = clip(0.6 * bodyHighScore + 0.4 * flatGapScore, 0, 1);

  // s_structure: format / magic / extension / ASCII ratio (reuses precomputed count)
  const asciiRatio = globalAsciiCount / Math.max(1, globalSampleSize);
  const fmtInfo = detectFileFormat(data, fileName);

  let s_structure = 0.85;
  if (asciiRatio > 0.70) {
    s_structure = 0.05;
  } else if (fmtInfo.baselineExpectedHigh) {
    s_structure = 0.25;
  } else if (fmtInfo.isKnownFormat) {
    s_structure = 0.45;
  } else if (asciiRatio < 0.45) {
    s_structure = 0.92;
  } else {
    s_structure = clip(1.0 - asciiRatio, 0, 1);
  }

  // s_coherence: cross-scale consistency among global H, 4-KiB H, and 256-B H
  const normGlobal = clip((globalEntropy - 5.5) / 2.45, 0, 1);
  const normWin = clip((meanWindowH - 5.5) / 2.45, 0, 1);
  const normBlk = clip((meanBlockH - 5.2) / 2.0, 0, 1);
  const maxNorm = Math.max(normGlobal, normWin, normBlk);
  const minNorm = Math.min(normGlobal, normWin, normBlk);
  const spread = maxNorm - minNorm;
  const s_coherence = clip((1.0 - spread) * ((normGlobal + normWin + normBlk) / 3.0), 0, 1);

  // s_partial: partial / intermittent high-entropy region detection
  const partialUnits = windowEntropies.length >= 2 ? windowEntropies : blockEntropies;
  const pHigh = partialUnits.filter((h) => h >= 7.5).length / Math.max(1, partialUnits.length);
  const pLow = partialUnits.filter((h) => h < 6.0).length / Math.max(1, partialUnits.length);
  const maxUnitH = Math.max(...partialUnits);
  const minUnitH = Math.min(...partialUnits);
  const unitSpread = maxUnitH - minUnitH;

  let s_partial = 0;
  if (partialUnits.length >= 2) {
    const intermittentMix = pHigh >= 0.12 && pLow >= 0.12 ? Math.min(1.0, (pHigh + pLow) * 0.95) : 0;
    const sharpGap =
      maxUnitH >= 7.4 && Math.abs(gapBodyHeader) >= 1.5
        ? clip((Math.abs(gapBodyHeader) - 1.0) / 3.0, 0, 1)
        : 0;
    const spreadSignal = maxUnitH >= 7.5 && unitSpread >= 1.8 ? clip((unitSpread - 1.2) / 3.5, 0, 1) : 0;
    s_partial = clip(Math.max(intermittentMix, sharpGap, spreadSignal), 0, 1);
  }

  const subScores: EldaSubScores = {
    s_entropy,
    s_windows,
    s_incompressible,
    s_block,
    s_markov,
    s_body,
    s_structure,
    s_coherence,
    s_partial,
  };

  // Weighted sum S
  const weightedSumS =
    weights.s_entropy * s_entropy +
    weights.s_windows * s_windows +
    weights.s_incompressible * s_incompressible +
    weights.s_block * s_block +
    weights.s_markov * (s_markov ?? 0) +
    weights.s_body * s_body +
    weights.s_structure * s_structure +
    weights.s_coherence * s_coherence +
    weights.s_partial * s_partial;

  // Factors
  let v_comp = n >= 256 ? clip(ratioBody / 0.95, 0.10, 1.0) : 1.0;
  const v_comp_relaxed = s_partial >= 0.45;
  if (v_comp_relaxed) {
    v_comp = Math.max(v_comp, 0.55 + 0.35 * s_partial);
  }

  let f_partial = 0;
  if (s_partial >= 0.45) {
    f_partial = 0.45 + 0.35 * s_partial;
    if (share4KiBGe75 >= 0.25 || Math.abs(gapBodyHeader) >= 2.0) {
      f_partial = Math.max(f_partial, 0.58 + 0.25 * s_partial);
    }
  }

  const p_perm = isUniquePermutation ? 0.35 : 1.0;

  let b = 0;
  if (ENCRYPTION_EXTENSIONS.has(fmtInfo.ext) && s_entropy > 0.60) {
    b += 0.08;
  } else if (
    GENERIC_BINARY_EXTENSIONS.has(fmtInfo.ext) &&
    !fmtInfo.isKnownFormat &&
    s_entropy > 0.80
  ) {
    b += 0.03;
  }

  const f_fmt = fmtInfo.baselineExpectedHigh ? 0.30 : 1.0;

  const inner = clip(p_perm * Math.max(v_comp * weightedSumS, f_partial) + b, 0, 1);
  const score = 100.0 * f_fmt * inner;

  let classification: EldaClassification;
  if (score >= 70) {
    classification = 'stark verdächtig';
  } else if (score >= 50) {
    classification = 'verdächtig';
  } else if (fmtInfo.baselineExpectedHigh && score < 50) {
    classification = 'formatbedingt unauffällig';
  } else if (score >= 35) {
    classification = 'grenzwertig';
  } else {
    classification = 'unauffällig';
  }

  return {
    score,
    classification,
    usesMarkov,
    weightedSumS,
    subScores,
    weights,
    factors: {
      v_comp,
      v_comp_relaxed,
      f_partial,
      p_perm,
      b,
      f_fmt,
      baselineExpectedHigh: fmtInfo.baselineExpectedHigh,
    },
    diagnostics: {
      globalEntropy,
      markovH1,
      ratioBody,
      share4KiBGe75,
      gapBodyHeader,
      headerEntropy,
      bodyEntropy,
      detectedFormat: fmtInfo.format,
      isUniquePermutation,
    },
  };
}

/**
 * Analyzes a single byte fragment
 */
export function analyzeFragment(
  data: Uint8Array,
  blockIndex: number = 0,
  offsetStart: number = 0,
  offsetEnd?: number
): ByteFragmentMetrics {
  const n = data.length;
  const end = offsetEnd !== undefined ? offsetEnd : offsetStart + n;

  if (n === 0) {
    return {
      blockIndex,
      offsetStart,
      offsetEnd: end,
      sizeBytes: 0,
      entropy: 0,
      chi2: 0,
      chi2PValue: 1,
      meanByte: 0,
      serialCorrelation: 0,
      stdDev: 0,
      byteStdDev: 0,
      monteCarloPi: 0,
      monteCarloError: 100,
      mcPiOverChi2: 0,
      recompressionRatio: 0,
      rqiDChi2: 0,
      rqiDPi: 0,
      rqiDRek: 0,
      rqiScore: 0,
      asciiRatio: 0,
      zeroByteRatio: 0,
      highByteRatio: 0,
      nonPrintableRatio: 0,
    };
  }

  const counts = calculateByteCounts(data);
  const entropy = calculateEntropy(data, counts);
  const { chi2, pValue } = calculateChiSquare(data, counts);
  const meanByte = calculateMean(data);
  const serialCorrelation = calculateSerialCorrelation(data, meanByte);
  const stdDev = calculateStdDev(data, counts);
  const byteStdDev = calculateByteValueStdDev(data, meanByte);
  const { pi: mcPi, errorPct: mcErr } = calculateMonteCarloPi(data);
  const mcPiOverChi2 = chi2 > 1e-6 ? mcPi / chi2 : 0;
  const recompressionRatio = calculateRecompressionRatio(data, 1);
  const { rqi, dChi2, dPi, dRek } = calculateRQI(chi2, mcErr, recompressionRatio);

  let asciiCount = 0;
  let highCount = 0;
  for (let i = 0; i < n; i++) {
    if (isAsciiPrintable(data[i])) asciiCount++;
    if (data[i] >= 128) highCount++;
  }

  const asciiRatio = asciiCount / n;
  const zeroByteRatio = counts[0] / n;
  const highByteRatio = highCount / n;
  const nonPrintableRatio = 1.0 - asciiRatio;

  return {
    blockIndex,
    offsetStart,
    offsetEnd: end,
    sizeBytes: n,
    entropy,
    chi2,
    chi2PValue: pValue,
    meanByte,
    serialCorrelation,
    stdDev,
    byteStdDev,
    monteCarloPi: mcPi,
    monteCarloError: mcErr,
    mcPiOverChi2,
    recompressionRatio,
    rqiDChi2: dChi2,
    rqiDPi: dPi,
    rqiDRek: dRek,
    rqiScore: rqi,
    asciiRatio,
    zeroByteRatio,
    highByteRatio,
    nonPrintableRatio,
  };
}

/**
 * Classifies a fragment using one of the three distinct statistical/ML methods:
 * - heuristic: strict NIST SP 800-22 threshold rules
 * - logistic_regression: calibrated multinomial softmax over standardized features
 * - random_forest: 5-tree multivariate ensemble including RQI, MC-Pi, and recompression
 */
export function classifyFragment(
  metrics: ByteFragmentMetrics,
  modelType: 'random_forest' | 'logistic_regression' | 'heuristic' = 'random_forest'
): ClassificationResult {
  const h = metrics.entropy;
  const chi2 = metrics.chi2;
  const ascii = metrics.asciiRatio;
  const mean = metrics.meanByte;
  const r1 = Math.abs(metrics.serialCorrelation);
  const recomp = metrics.recompressionRatio;
  const mcErr = metrics.monteCarloError;
  const byteStd = metrics.byteStdDev;
  const zeroRatio = metrics.zeroByteRatio;
  const rqi = metrics.rqiScore;

  let pPlain = 0;
  let pComp = 0;
  let pEnc = 0;

  if (modelType === 'heuristic') {
    // Classic NIST SP 800-22 / hard statistical threshold criteria
    if (ascii > 0.65 || h < 6.8 || chi2 > 2500 || zeroRatio > 0.15) {
      const strength = clip((0.55 + (ascii - 0.5) * 0.4 + (7.5 - h) * 0.08), 0.65, 0.99);
      pPlain = strength;
      pComp = (1 - strength) * 0.85;
      pEnc = (1 - strength) * 0.15;
    } else if (
      h >= 7.90 &&
      chi2 <= 310.46 &&
      Math.abs(mean - 127.5) < 5.0 &&
      r1 < 0.08
    ) {
      const strength = clip(0.76 + (h - 7.90) * 2.1 + ((310.46 - chi2) / 310.46) * 0.1, 0.72, 0.99);
      pEnc = strength;
      pPlain = 0.01;
      pComp = Math.max(0.01, 1 - pEnc - pPlain);
    } else {
      const strength = clip(0.66 + (h / 8.0) * 0.22, 0.62, 0.95);
      pComp = strength;
      pPlain = 0.04;
      pEnc = Math.max(0.01, 1 - pComp - pPlain);
    }
  } else if (modelType === 'logistic_regression') {
    // Multinomial softmax linear model over normalized multivariate features
    const zH = (h - 6.8) / 1.1;
    const zChi = (Math.log10(Math.max(1, chi2)) - 2.6) / 0.8;
    const zAscii = (ascii - 0.5) / 0.22;
    const zRecomp = (recomp - 0.8) / 0.25;
    const zR1 = (r1 - 0.08) / 0.12;
    const zStd = (Math.abs(byteStd - 73.9) - 10) / 12;

    const logitPlain = 2.6 * zAscii - 2.2 * zH + 1.1 * zChi - 1.4 * zRecomp + 1.2 * (zeroRatio > 0.08 ? 1 : 0) + 0.3;
    const logitComp = -1.6 * zAscii + 1.1 * zH + 0.5 * zChi + 1.2 * zRecomp + 0.45 * zR1 + 0.55 * zStd + 0.8;
    const logitEnc = -1.5 * zAscii + 2.4 * zH - 1.9 * zChi + 1.8 * zRecomp - 1.1 * zR1 - 1.0 * zStd + 0.1;

    const maxLogit = Math.max(logitPlain, logitComp, logitEnc);
    const ePlain = Math.exp(logitPlain - maxLogit);
    const eComp = Math.exp(logitComp - maxLogit);
    const eEnc = Math.exp(logitEnc - maxLogit);
    const sumExp = ePlain + eComp + eEnc;

    pPlain = ePlain / sumExp;
    pComp = eComp / sumExp;
    pEnc = eEnc / sumExp;
  } else {
    // Random Forest: 5-tree multivariate ensemble voting across orthogonal feature subspaces
    const votes: [number, number, number] = [0, 0, 0]; // [plain, comp, enc]
    const addVote = (wPlain: number, wComp: number, wEnc: number) => {
      votes[0] += wPlain;
      votes[1] += wComp;
      votes[2] += wEnc;
    };

    // Tree 1: Entropy + ASCII + Zero-Byte structure
    if (ascii > 0.62 || h < 6.65 || zeroRatio > 0.12) addVote(0.95, 0.04, 0.01);
    else if (h >= 7.88 && ascii < 0.44) addVote(0.01, 0.19, 0.80);
    else addVote(0.06, 0.84, 0.10);

    // Tree 2: Goodness-of-fit Chi² + Mean + StdDev
    if (chi2 > 1800 || Math.abs(byteStd - 73.9) > 18) addVote(0.88, 0.11, 0.01);
    else if (chi2 <= 325 && Math.abs(mean - 127.5) < 6.5 && Math.abs(byteStd - 73.9) < 4.5) addVote(0.01, 0.12, 0.87);
    else addVote(0.05, 0.80, 0.15);

    // Tree 3: Recompression + Autocorrelation
    if (recomp < 0.72) addVote(0.92, 0.07, 0.01);
    else if (recomp >= 0.96 && r1 < 0.06) addVote(0.01, 0.22, 0.77);
    else addVote(0.05, 0.82, 0.13);

    // Tree 4: RQI Composite Index
    if (rqi < 0.30) addVote(0.94, 0.05, 0.01);
    else if (rqi >= 0.76 && h >= 7.85) addVote(0.01, 0.11, 0.88);
    else addVote(0.04, 0.83, 0.13);

    // Tree 5: Monte-Carlo-π + Chi² ratio balance
    if (mcErr > 12 || h < 6.2) addVote(0.82, 0.16, 0.02);
    else if (mcErr < 4.5 && chi2 <= 330 && h >= 7.86) addVote(0.01, 0.16, 0.83);
    else addVote(0.05, 0.79, 0.16);

    const totalVotes = votes[0] + votes[1] + votes[2];
    pPlain = votes[0] / totalVotes;
    pComp = votes[1] / totalVotes;
    pEnc = votes[2] / totalVotes;
  }

  let cat: DataCategoryType;
  let catName: string;
  if (pPlain >= pComp && pPlain >= pEnc) {
    cat = 'PLAINTEXT';
    catName = 'Klartext';
  } else if (pEnc >= pComp) {
    cat = 'ENCRYPTED';
    catName = 'Verschlüsselt';
  } else {
    cat = 'COMPRESSED';
    catName = 'Komprimiert';
  }

  const modelLabels: Record<string, string> = {
    random_forest: 'Random Forest (Ensemble)',
    logistic_regression: 'Logistische Regression',
    heuristic: 'Heuristik (NIST SP 800-22)',
  };

  const isRansomware = cat === 'ENCRYPTED' && pEnc >= 0.65;

  return {
    category: cat,
    categoryName: catName,
    confidence: cat === 'PLAINTEXT' ? pPlain : cat === 'COMPRESSED' ? pComp : pEnc,
    probabilities: {
      plaintext: pPlain,
      compressed: pComp,
      encrypted: pEnc,
    },
    metrics,
    isRansomwareSuspect: isRansomware,
    modelName: modelLabels[modelType] || 'Random Forest',
  };
}

export interface AnalyzeBufferOptions {
  originalFileSize?: number;
  forceSampled?: boolean;
  estimatedFileBlocks?: number;
  maxBlocks?: number;
}

/**
 * Sliding window analysis over full byte buffer (includes file-level ELDA)
 */
export function analyzeFullBuffer(
  buffer: Uint8Array,
  fileName: string = 'sample.bin',
  blockSize: number = 2048,
  stepSize?: number,
  modelType: 'random_forest' | 'logistic_regression' | 'heuristic' = 'random_forest',
  relativePath?: string,
  options?: AnalyzeBufferOptions
): FileAnalysisSummary {
  const safeBlock = Math.max(1, Math.floor(blockSize));
  const step = Math.max(1, Math.floor(stepSize !== undefined ? stepSize : safeBlock));
  const totalBytes = buffer.length;
  const reportedFileSize =
    options?.originalFileSize !== undefined ? options.originalFileSize : totalBytes;
  const blockCap =
    options?.maxBlocks !== undefined ? Math.max(2, Math.floor(options.maxBlocks)) : MAX_ANALYZE_BLOCKS;
  const results: ClassificationResult[] = [];

  const startTime = performance.now();
  const { offsets, estimatedTotalBlocks, isSampled } = buildStratifiedOffsets(
    totalBytes,
    safeBlock,
    step,
    blockCap
  );

  let plainCount = 0;
  let compCount = 0;
  let encCount = 0;
  let sumEntropy = 0;
  let sumChi2 = 0;
  let sumAscii = 0;
  let sumRek = 0;
  let sumMcPi = 0;
  let sumByteStd = 0;
  let sumMcPiChi2 = 0;
  let sumRqi = 0;

  for (let blockIdx = 0; blockIdx < offsets.length; blockIdx++) {
    const offset = offsets[blockIdx];
    const end = Math.min(offset + safeBlock, totalBytes);
    const slice = buffer.subarray(offset, end);

    const m = analyzeFragment(slice, blockIdx, offset, end);
    const res = classifyFragment(m, modelType);
    results.push(res);

    if (res.category === 'PLAINTEXT') plainCount++;
    else if (res.category === 'COMPRESSED') compCount++;
    else encCount++;

    sumEntropy += m.entropy;
    sumChi2 += m.chi2;
    sumAscii += m.asciiRatio;
    sumRek += m.recompressionRatio;
    sumMcPi += m.monteCarloPi;
    sumByteStd += m.byteStdDev;
    sumMcPiChi2 += m.mcPiOverChi2;
    sumRqi += m.rqiScore;
  }

  const elda = calculateELDA(buffer, fileName);

  const durationMs = performance.now() - startTime;
  const totalBlocks = Math.max(1, results.length);
  const encPct = (encCount / totalBlocks) * 100;
  const throughputMbS = reportedFileSize / (1024 * 1024) / (durationMs / 1000 + 1e-6);

  let threatLevel: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';
  if (encPct > 35 || elda.score >= 70) threatLevel = 'HIGH';
  else if (encPct > 10 || elda.score >= 50) threatLevel = 'MEDIUM';

  return {
    fileName,
    relativePath,
    fileSizeBytes: reportedFileSize,
    blockSizeBytes: safeBlock,
    stepSizeBytes: step,
    modelName: modelType,
    totalBlocks: results.length,
    plaintextCount: plainCount,
    compressedCount: compCount,
    encryptedCount: encCount,
    plaintextPercentage: (plainCount / totalBlocks) * 100,
    compressedPercentage: (compCount / totalBlocks) * 100,
    encryptedPercentage: encPct,
    averageEntropy: sumEntropy / totalBlocks,
    averageChi2: sumChi2 / totalBlocks,
    averageAsciiRatio: sumAscii / totalBlocks,
    averageRecompressionRatio: sumRek / totalBlocks,
    averageMonteCarloPi: sumMcPi / totalBlocks,
    averageByteStdDev: sumByteStd / totalBlocks,
    averageMcPiOverChi2: sumMcPiChi2 / totalBlocks,
    averageRqi: sumRqi / totalBlocks,
    elda,
    durationMs,
    throughputMbS,
    threatLevel,
    isSampled: Boolean(options?.forceSampled || isSampled),
    estimatedFileBlocks:
      options?.estimatedFileBlocks !== undefined ? options.estimatedFileBlocks : estimatedTotalBlocks,
    results,
  };
}

/**
 * Generate synthetic sample data buffer (Multi-section)
 */
export function generateSyntheticBuffer(sizeKb: number = 64): { buffer: Uint8Array; fileName: string } {
  const totalBytes = sizeKb * 1024;
  const partSize = Math.floor(totalBytes / 3);
  const buffer = new Uint8Array(totalBytes);

  // 1. Plaintext section
  const textHeader =
    'HSNR CYBERSECURITY LAB - BACHELORARBEIT DATENFRAGMENT-ANALYSE\n' +
    'Hochschule Niederrhein Elektrotechnik und Informatik\n' +
    'Audit Log Stream: Status 200 OK | Process: AnomalyDetectionEngine\n';
  const encoder = new TextEncoder();
  const textBytes = encoder.encode(textHeader.repeat(25));
  for (let i = 0; i < partSize; i++) {
    buffer[i] = textBytes[i % textBytes.length];
  }

  // 2. Compressed section (Real zlib/DEFLATE stream for authentic entropy & recompression behavior)
  const rawCompSource = encoder.encode(
    ('The Hochschule Niederrhein research in network anomaly detection, entropy analysis, and digital forensics. '.repeat(80))
  );
  const compressedBytes = zlibSync(rawCompSource, { level: 9 });
  for (let i = partSize; i < partSize * 2; i++) {
    buffer[i] = compressedBytes[(i - partSize) % compressedBytes.length];
  }

  // 3. Encrypted section (Cryptographic pseudo-randomness: uniform, entropy ~ 7.95)
  for (let i = partSize * 2; i < totalBytes; i++) {
    buffer[i] = Math.floor(Math.random() * 256);
  }

  return { buffer, fileName: `hsnr_synthetic_test_${sizeKb}kb.bin` };
}
