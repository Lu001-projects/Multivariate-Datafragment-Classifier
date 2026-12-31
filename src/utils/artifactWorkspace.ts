/**
 * Pure workspace helpers for managing multiple loaded forensic artifacts/corpora
 * and comparing combinations of the existing classification & scoring methods.
 */

import { DataCategoryType, FileAnalysisSummary } from '../types';
import { classifyFragment } from './analyzer';

export type ClassifierModelId = 'random_forest' | 'logistic_regression' | 'heuristic';

export type ArtifactSourceType = 'file' | 'corpus' | 'demo';

export interface ArtifactRecord {
  id: string;
  name: string;
  relativePath: string;
  corpusName: string;
  sourceType: ArtifactSourceType;
  sizeBytes: number;
  addedAt: number;
  buffer: Uint8Array;
  fileRef?: File;
}

export interface MethodComparisonRow {
  modelId: ClassifierModelId;
  label: string;
  shortLabel: string;
  plaintextCount: number;
  compressedCount: number;
  encryptedCount: number;
  plaintextPct: number;
  compressedPct: number;
  encryptedPct: number;
  dominantCategory: DataCategoryType;
  dominantLabel: string;
}

export interface MethodComparisonSummary {
  rows: MethodComparisonRow[];
  consensusBlocks: number;
  totalBlocks: number;
  consensusPct: number;
  divergentBlocks: number;
  majorityEncryptedPct: number;
  perBlockDecisions: Record<number, Record<ClassifierModelId, DataCategoryType>>;
}

export interface CorpusGroup {
  corpusName: string;
  indices: number[];
  totalSizeBytes: number;
  suspectCount: number;
}

export const MODEL_META: Record<ClassifierModelId, { label: string; shortLabel: string }> = {
  random_forest: { label: 'Random Forest (Ensemble)', shortLabel: 'RF' },
  logistic_regression: { label: 'Logistische Regression', shortLabel: 'LogReg' },
  heuristic: { label: 'Heuristik (NIST SP 800-22)', shortLabel: 'NIST' },
};

const CATEGORY_LABELS: Record<DataCategoryType, string> = {
  PLAINTEXT: 'Klartext',
  COMPRESSED: 'Komprimiert',
  ENCRYPTED: 'Verschlüsselt',
};

export function inferCorpusName(relativePath: string, sourceType: ArtifactSourceType, fallback = 'Einzeldateien'): string {
  if (sourceType === 'demo') return 'Demo-Korpus';
  const normalized = relativePath.replace(/\\/g, '/').trim();
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length > 1) {
    return parts[0];
  }
  return fallback;
}

export function buildArtifactRecord(
  name: string,
  buffer: Uint8Array,
  sourceType: ArtifactSourceType,
  relativePath?: string,
  corpusName?: string,
  addedAt: number = Date.now(),
  actualSizeBytes?: number,
  fileRef?: File
): ArtifactRecord {
  const rel = relativePath || name;
  const resolvedCorpus = corpusName || inferCorpusName(rel, sourceType);
  const resolvedSize = actualSizeBytes !== undefined ? actualSizeBytes : buffer.byteLength;
  const id = `${resolvedCorpus}::${rel}::${resolvedSize}`;
  return {
    id,
    name,
    relativePath: rel,
    corpusName: resolvedCorpus,
    sourceType,
    sizeBytes: resolvedSize,
    addedAt,
    buffer,
    fileRef,
  };
}

/**
 * Merges incoming artifacts into the existing workspace list.
 * When `mode === 'append'`, existing artifacts remain selectable and matching IDs are updated in place.
 * When `mode === 'replace'`, the list is replaced by `incoming`.
 */
export function mergeArtifacts(
  existing: ArtifactRecord[],
  incoming: ArtifactRecord[],
  mode: 'append' | 'replace' = 'append'
): { list: ArtifactRecord[]; firstAddedIndex: number } {
  if (incoming.length === 0) {
    return { list: existing, firstAddedIndex: 0 };
  }
  if (mode === 'replace') {
    return { list: [...incoming], firstAddedIndex: 0 };
  }

  const next = [...existing];
  const indexById = new Map<string, number>();
  next.forEach((item, idx) => indexById.set(item.id, idx));

  let firstAddedIndex = -1;
  for (const art of incoming) {
    const existingIdx = indexById.get(art.id);
    if (existingIdx !== undefined) {
      next[existingIdx] = art;
      if (firstAddedIndex === -1) firstAddedIndex = existingIdx;
    } else {
      if (firstAddedIndex === -1) firstAddedIndex = next.length;
      indexById.set(art.id, next.length);
      next.push(art);
    }
  }

  return { list: next, firstAddedIndex: firstAddedIndex === -1 ? 0 : firstAddedIndex };
}

/**
 * Removes an artifact by index and computes the next valid active index.
 */
export function removeArtifactAt(
  existing: ArtifactRecord[],
  removeIndex: number,
  currentActiveIndex: number
): { list: ArtifactRecord[]; activeIndex: number } {
  if (removeIndex < 0 || removeIndex >= existing.length) {
    return { list: existing, activeIndex: currentActiveIndex };
  }
  const list = existing.filter((_, idx) => idx !== removeIndex);
  if (list.length === 0) {
    return { list, activeIndex: 0 };
  }
  if (removeIndex < currentActiveIndex) {
    return { list, activeIndex: currentActiveIndex - 1 };
  }
  return { list, activeIndex: Math.min(currentActiveIndex, list.length - 1) };
}

/**
 * Groups artifacts and their corresponding analyses by corpus name.
 */
export function groupArtifactsByCorpus(
  artifacts: ArtifactRecord[],
  analyses: Array<FileAnalysisSummary | null | undefined>
): CorpusGroup[] {
  const map = new Map<string, CorpusGroup>();
  artifacts.forEach((art, idx) => {
    const analysis = analyses[idx];
    const isSuspect = Boolean(analysis && (analysis.elda.score >= 50 || analysis.threatLevel === 'HIGH'));
    const current = map.get(art.corpusName);
    if (current) {
      current.indices.push(idx);
      current.totalSizeBytes += art.sizeBytes;
      if (isSuspect) current.suspectCount += 1;
    } else {
      map.set(art.corpusName, {
        corpusName: art.corpusName,
        indices: [idx],
        totalSizeBytes: art.sizeBytes,
        suspectCount: isSuspect ? 1 : 0,
      });
    }
  });
  return Array.from(map.values());
}

/**
 * Evaluates a chosen combination of existing classifiers across all blocks of an analysis summary
 * without re-computing byte-level entropy/chi2/recompression metrics.
 */
export function computeMethodComparison(
  analysis: FileAnalysisSummary,
  activeModels: ClassifierModelId[]
): MethodComparisonSummary {
  const models: ClassifierModelId[] =
    activeModels.length > 0 ? activeModels : ['random_forest'];

  const totalBlocks = analysis.results.length;
  const perBlockDecisions: Record<number, Record<ClassifierModelId, DataCategoryType>> = {};

  const countsByModel: Record<ClassifierModelId, { plain: number; comp: number; enc: number }> = {
    random_forest: { plain: 0, comp: 0, enc: 0 },
    logistic_regression: { plain: 0, comp: 0, enc: 0 },
    heuristic: { plain: 0, comp: 0, enc: 0 },
  };

  let consensusBlocks = 0;
  let majorityEncryptedBlocks = 0;

  for (const blockResult of analysis.results) {
    const idx = blockResult.metrics.blockIndex;
    const decisions = {} as Record<ClassifierModelId, DataCategoryType>;
    const catTallies: Record<DataCategoryType, number> = {
      PLAINTEXT: 0,
      COMPRESSED: 0,
      ENCRYPTED: 0,
    };

    for (const modelId of models) {
      const classified = classifyFragment(blockResult.metrics, modelId);
      decisions[modelId] = classified.category;
      catTallies[classified.category] += 1;
      if (classified.category === 'PLAINTEXT') countsByModel[modelId].plain += 1;
      else if (classified.category === 'COMPRESSED') countsByModel[modelId].comp += 1;
      else countsByModel[modelId].enc += 1;
    }

    perBlockDecisions[idx] = decisions;

    const distinctCats = Object.values(catTallies).filter((c) => c > 0).length;
    if (distinctCats === 1) consensusBlocks += 1;
    if (catTallies.ENCRYPTED > models.length / 2) majorityEncryptedBlocks += 1;
  }

  const denom = Math.max(1, totalBlocks);
  const rows: MethodComparisonRow[] = models.map((modelId) => {
    const c = countsByModel[modelId];
    let dominantCategory: DataCategoryType = 'PLAINTEXT';
    if (c.enc >= c.plain && c.enc >= c.comp) dominantCategory = 'ENCRYPTED';
    else if (c.comp >= c.plain) dominantCategory = 'COMPRESSED';

    return {
      modelId,
      label: MODEL_META[modelId].label,
      shortLabel: MODEL_META[modelId].shortLabel,
      plaintextCount: c.plain,
      compressedCount: c.comp,
      encryptedCount: c.enc,
      plaintextPct: (c.plain / denom) * 100,
      compressedPct: (c.comp / denom) * 100,
      encryptedPct: (c.enc / denom) * 100,
      dominantCategory,
      dominantLabel: CATEGORY_LABELS[dominantCategory],
    };
  });

  return {
    rows,
    consensusBlocks,
    totalBlocks,
    consensusPct: totalBlocks > 0 ? (consensusBlocks / totalBlocks) * 100 : 100,
    divergentBlocks: totalBlocks - consensusBlocks,
    majorityEncryptedPct: (majorityEncryptedBlocks / denom) * 100,
    perBlockDecisions,
  };
}

export type ArtifactSortField =
  | 'added'
  | 'name'
  | 'corpus'
  | 'extension'
  | 'size'
  | 'elda'
  | 'rqi'
  | 'entropy'
  | 'status';

export type SortDirection = 'asc' | 'desc';

export interface SortableArtifactEntry {
  artifact: ArtifactRecord;
  index: number;
  summary: FileAnalysisSummary | null | undefined;
  statusRank?: number;
}

const DE_COLLATOR = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

function getExtForSort(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}

function compareOptionalNumber(
  a: number | undefined | null,
  b: number | undefined | null,
  direction: SortDirection
): number {
  const aValid = typeof a === 'number' && Number.isFinite(a);
  const bValid = typeof b === 'number' && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  // Always push missing/unanalyzed values to the bottom
  if (!aValid) return 1;
  if (!bValid) return -1;
  return direction === 'asc' ? a - b : b - a;
}

/**
 * Deterministically sorts artifact entries without mutating the source array.
 * Unanalyzed items are placed after scored items when sorting by numeric analysis metrics.
 */
export function sortArtifactEntries<T extends SortableArtifactEntry>(
  entries: T[],
  field: ArtifactSortField,
  direction: SortDirection
): T[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...entries].sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'name':
        cmp = sign * DE_COLLATOR.compare(a.artifact.name, b.artifact.name);
        break;
      case 'corpus':
        cmp = sign * DE_COLLATOR.compare(a.artifact.corpusName, b.artifact.corpusName);
        if (cmp === 0) cmp = DE_COLLATOR.compare(a.artifact.relativePath, b.artifact.relativePath);
        break;
      case 'extension':
        cmp = sign * DE_COLLATOR.compare(getExtForSort(a.artifact.name), getExtForSort(b.artifact.name));
        break;
      case 'size':
        cmp = sign * (a.artifact.sizeBytes - b.artifact.sizeBytes);
        break;
      case 'elda':
        cmp = compareOptionalNumber(a.summary?.elda.score, b.summary?.elda.score, direction);
        break;
      case 'rqi':
        cmp = compareOptionalNumber(a.summary?.averageRqi, b.summary?.averageRqi, direction);
        break;
      case 'entropy':
        cmp = compareOptionalNumber(a.summary?.averageEntropy, b.summary?.averageEntropy, direction);
        break;
      case 'status':
        cmp = compareOptionalNumber(a.statusRank ?? (a.summary ? 1 : 2), b.statusRank ?? (b.summary ? 1 : 2), direction);
        break;
      case 'added':
      default:
        cmp = sign * (a.artifact.addedAt - b.artifact.addedAt);
        if (cmp === 0) cmp = sign * (a.index - b.index);
        break;
    }
    if (cmp !== 0) return cmp;
    return a.index - b.index;
  });
}

