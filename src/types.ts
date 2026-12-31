/**
 * @license
 * Hochschule Niederrhein (HSNR)
 * Bachelorarbeit: Multivariate Datenfragment-Klassifikation
 */

export type DataCategoryType = 'PLAINTEXT' | 'COMPRESSED' | 'ENCRYPTED';

export type EldaClassification =
  | 'stark verdächtig'
  | 'verdächtig'
  | 'grenzwertig'
  | 'formatbedingt unauffällig'
  | 'unauffällig';

export interface EldaSubScores {
  s_entropy: number;
  s_windows: number;
  s_incompressible: number;
  s_block: number;
  s_markov: number | null; // null if file < 32 KiB
  s_body: number;
  s_structure: number;
  s_coherence: number;
  s_partial: number;
}

export interface EldaWeights {
  s_entropy: number;
  s_windows: number;
  s_incompressible: number;
  s_block: number;
  s_markov: number;
  s_body: number;
  s_structure: number;
  s_coherence: number;
  s_partial: number;
}

export interface EldaResult {
  score: number;                   // 0..100
  classification: EldaClassification;
  usesMarkov: boolean;             // true if n >= 32 KiB
  weightedSumS: number;            // S = sum(w_i * s_i)
  subScores: EldaSubScores;
  weights: EldaWeights;
  factors: {
    v_comp: number;                // Kompressions-Veto
    v_comp_relaxed: boolean;       // Gelockert bei s_partial >= 0.45
    f_partial: number;             // Partial-Floor
    p_perm: number;                // Permutations-Dämpfung
    b: number;                     // Bonus (Endung / unbekanntes Format)
    f_fmt: number;                 // Formatkontext (0.30 oder 1.0)
    baselineExpectedHigh: boolean; // Format erklärt hohe Entropie plausibel
  };
  diagnostics: {
    globalEntropy: number;
    markovH1: number | null;
    ratioBody: number;
    share4KiBGe75: number;
    gapBodyHeader: number;
    headerEntropy: number;
    bodyEntropy: number;
    detectedFormat: string;
    isUniquePermutation: boolean;
  };
}

export interface ByteFragmentMetrics {
  blockIndex: number;
  offsetStart: number;
  offsetEnd: number;
  sizeBytes: number;
  entropy: number;            // Shannon Entropy [0.0, 8.0]
  chi2: number;               // Chi-Square Goodness-of-Fit vs Uniform (df=255)
  chi2PValue: number;         // Approximated p-value
  meanByte: number;           // Mean byte value (theoretical target: 127.5)
  serialCorrelation: number;  // Lag-1 autocorrelation r1 [-1.0, 1.0]
  stdDev: number;             // Standard deviation of byte frequencies
  byteStdDev: number;         // Standard deviation of raw byte values [0..255]
  monteCarloPi: number;       // Monte Carlo estimated Pi
  monteCarloError: number;    // % error vs Math.PI
  mcPiOverChi2: number;       // MC-π / χ² ratio
  recompressionRatio: number; // zlib compressed size / original size
  rqiDChi2: number;           // Normalized Chi² distance sub-score D_χ² ∈ [0,1]
  rqiDPi: number;             // Normalized Monte-Carlo-π sub-score D_π ∈ [0,1]
  rqiDRek: number;            // Normalized recompression sub-score D_rek ∈ [0,1]
  rqiScore: number;           // RQI = 0.5·D_χ² + 0.3·D_π + 0.2·D_rek
  asciiRatio: number;         // Printable ASCII ratio
  zeroByteRatio: number;      // Ratio of 0x00 bytes
  highByteRatio: number;      // Ratio of bytes >= 128
  nonPrintableRatio: number;
}

export interface ClassificationResult {
  category: DataCategoryType;
  categoryName: string;
  confidence: number;
  probabilities: {
    plaintext: number;
    compressed: number;
    encrypted: number;
  };
  metrics: ByteFragmentMetrics;
  isRansomwareSuspect: boolean;
  modelName: string;
}

export interface FileAnalysisSummary {
  fileName: string;
  relativePath?: string;
  fileSizeBytes: number;
  blockSizeBytes: number;
  stepSizeBytes: number;
  modelName: string;
  totalBlocks: number;
  plaintextCount: number;
  compressedCount: number;
  encryptedCount: number;
  plaintextPercentage: number;
  compressedPercentage: number;
  encryptedPercentage: number;
  averageEntropy: number;
  averageChi2: number;
  averageAsciiRatio: number;
  averageRecompressionRatio: number;
  averageMonteCarloPi: number;
  averageByteStdDev: number;
  averageMcPiOverChi2: number;
  averageRqi: number;
  elda: EldaResult;
  durationMs: number;
  throughputMbS: number;
  threatLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  isSampled?: boolean;
  estimatedFileBlocks?: number;
  results: ClassificationResult[];
}

export interface ModelTrainingMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  confusionMatrix: number[][];
  samplesTotal: number;
  testSamples: number;
  featureImportances: { name: string; importance: number }[];
}
