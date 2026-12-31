import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Upload,
  FolderOpen,
  Sparkles,
  AlertTriangle,
  Download,
  Activity,
  Layers,
  BarChart3,
  Filter,
  ShieldCheck,
  ShieldAlert,
  FileStack,
  FileCode2,
  X,
  Trash2,
  SlidersHorizontal,
  GitCompareArrows,
  CheckCircle2,
  Loader2,
  Play,
  RotateCcw,
  Clock,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  ClassificationResult,
  DataCategoryType,
  EldaClassification,
  FileAnalysisSummary,
} from '../types';
import { analyzeFullBuffer, generateSyntheticBuffer } from '../utils/analyzer';
import {
  ArtifactRecord,
  ArtifactSortField,
  ClassifierModelId,
  MODEL_META,
  SortDirection,
  buildArtifactRecord,
  computeMethodComparison,
  groupArtifactsByCorpus,
  mergeArtifacts,
  removeArtifactAt,
  sortArtifactEntries,
} from '../utils/artifactWorkspace';
import {
  LoadProgressState,
  computeLoadPercent,
  createIdleProgress,
  formatByteSize,
  getAnalysisCacheKey,
  yieldToUI,
} from '../utils/loadProgress';
import { LoadProgressPanel } from './LoadProgressPanel';
import { FileDiagnosticsPanel } from './FileDiagnosticsPanel';
import { CorpusStorageBar } from './CorpusStorageBar';
import {
  SavedWorkspaceSnapshot,
  deserializeArtifacts,
  serializeArtifacts,
} from '../utils/workspaceStorage';
import { DroppedFileEntry, extractDroppedFiles } from '../utils/folderDrop';
import { readFileSample } from '../utils/fileSample';
import {
  WorkerAnalyzerClient,
  AnalysisAbortedError,
  AnalysisTimeoutError,
  DEFAULT_ANALYSIS_TIMEOUT_MS,
} from '../utils/workerAnalyzer';
import {
  FileDiagnosticEntry,
  classifyFileError,
  getFileExtension,
  isProblemStatus,
  probeFileReadable,
  upsertDiagnostics,
} from '../utils/fileStatusLog';

interface SlidingWindowViewProps {
  selectedBlockSize: number;
  selectedModel: ClassifierModelId;
}

type ChartMetricKey =
  | 'entropy'
  | 'chi2'
  | 'mean'
  | 'serial'
  | 'ascii'
  | 'recomp'
  | 'mcPi'
  | 'stdDev'
  | 'mcPiChi2'
  | 'rqi';

type OverlapMode = 'none' | 'half' | 'quarter';

const OVERLAP_OPTIONS: { id: OverlapMode; label: string; factor: number }[] = [
  { id: 'none', label: '0% Überlapp', factor: 1.0 },
  { id: 'half', label: '50% Überlapp', factor: 0.5 },
  { id: 'quarter', label: '75% Überlapp', factor: 0.25 },
];

const ALL_CLASSIFIERS: ClassifierModelId[] = [
  'random_forest',
  'logistic_regression',
  'heuristic',
];

const CATEGORY_BADGE_SHORT: Record<DataCategoryType, { text: string; cls: string }> = {
  PLAINTEXT: { text: 'K', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  COMPRESSED: { text: 'Z', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  ENCRYPTED: { text: 'V', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
};

const getEldaBadgeClass = (cls: EldaClassification): string => {
  switch (cls) {
    case 'stark verdächtig':
      return 'bg-rose-600 text-white';
    case 'verdächtig':
      return 'bg-orange-500 text-white';
    case 'grenzwertig':
      return 'bg-amber-400 text-slate-900';
    case 'formatbedingt unauffällig':
      return 'bg-[#0066B3] text-white';
    default:
      return 'bg-emerald-600 text-white';
  }
};

const getSourceLabel = (sourceType: ArtifactRecord['sourceType']): string => {
  switch (sourceType) {
    case 'corpus':
      return 'Korpus';
    case 'demo':
      return 'Demo';
    default:
      return 'Datei';
  }
};

export const SlidingWindowView: React.FC<SlidingWindowViewProps> = ({
  selectedBlockSize,
  selectedModel,
}) => {
  const [artifacts, setArtifacts] = useState<ArtifactRecord[]>(() => {
    const demo = generateSyntheticBuffer(48);
    return [buildArtifactRecord('hsnr_demo_sample.bin', demo.buffer, 'demo', 'hsnr_demo_sample.bin', 'Demo-Korpus')];
  });
  const [activeFileIndex, setActiveFileIndex] = useState<number>(0);
  const [loadMode, setLoadMode] = useState<'append' | 'replace'>('append');
  const [selectedCorpusFilter, setSelectedCorpusFilter] = useState<string>('ALL');

  // Active method combination state
  const [enabledClassifiers, setEnabledClassifiers] = useState<ClassifierModelId[]>([
    'random_forest',
    'logistic_regression',
    'heuristic',
  ]);
  const [enableElda, setEnableElda] = useState<boolean>(true);
  const [enableRqi, setEnableRqi] = useState<boolean>(true);
  const [overlapMode, setOverlapMode] = useState<OverlapMode>('none');

  const [selectedBlock, setSelectedBlock] = useState<ClassificationResult | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [activeChartMetric, setActiveChartMetric] = useState<ChartMetricKey>('entropy');
  const [loadProgress, setLoadProgress] = useState<LoadProgressState>(() => createIdleProgress());
  const [showEldaDetails, setShowEldaDetails] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [artifactSearch, setArtifactSearch] = useState<string>('');
  const [showAllArtifacts, setShowAllArtifacts] = useState<boolean>(false);
  const [sortField, setSortField] = useState<ArtifactSortField>('added');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [cacheVersion, setCacheVersion] = useState<number>(0);
  const [diagnostics, setDiagnostics] = useState<FileDiagnosticEntry[]>([]);

  const analysisCacheRef = useRef<Map<string, FileAnalysisSummary>>(new Map());
  const latestSummaryByIdRef = useRef<Map<string, FileAnalysisSummary>>(new Map());
  const cancelLoadRef = useRef<boolean>(false);
  const workerClientRef = useRef<WorkerAnalyzerClient | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const getWorkerClient = () => {
    if (!workerClientRef.current) {
      workerClientRef.current = new WorkerAnalyzerClient();
    }
    return workerClientRef.current;
  };

  useEffect(() => {
    const el = folderInputRef.current;
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
      el.setAttribute('mozdirectory', '');
    }
    return () => {
      workerClientRef.current?.dispose();
      workerClientRef.current = null;
    };
  }, []);

  const isLoadingFiles = loadProgress.phase === 'reading' || loadProgress.phase === 'analyzing';

  const stepSize = useMemo(() => {
    const opt = OVERLAP_OPTIONS.find((o) => o.id === overlapMode) || OVERLAP_OPTIONS[0];
    return Math.max(128, Math.floor(selectedBlockSize * opt.factor));
  }, [selectedBlockSize, overlapMode]);

  // Fast cache lookup without synchronously blocking on hundreds of disk files
  const analyses = useMemo(() => {
    const cache = analysisCacheRef.current;
    const latest = latestSummaryByIdRef.current;
    return artifacts.map((art) => {
      const key = getAnalysisCacheKey(art.id, selectedBlockSize, stepSize, selectedModel);
      const cached = cache.get(key);
      if (cached) return cached;
      if (!art.fileRef && art.buffer.byteLength > 0) {
        const computed = analyzeFullBuffer(
          art.buffer,
          art.name,
          selectedBlockSize,
          stepSize,
          selectedModel,
          art.relativePath
        );
        cache.set(key, computed);
        latest.set(art.id, computed);
        return computed;
      }
      return latest.get(art.id) || null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artifacts, selectedBlockSize, stepSize, selectedModel, cacheVersion]);

  const safeActiveIndex =
    artifacts.length === 0 ? 0 : Math.min(activeFileIndex, artifacts.length - 1);
  const activeArtifact = artifacts[safeActiveIndex] || null;
  const analysis = analyses[safeActiveIndex] || null;

  // Re-analyze ONLY already-analyzed disk-backed artifacts via Web Worker when block/overlap/model changes
  useEffect(() => {
    if (!activeArtifact || !activeArtifact.fileRef || isLoadingFiles) return;
    if (!latestSummaryByIdRef.current.has(activeArtifact.id)) return;
    const key = getAnalysisCacheKey(activeArtifact.id, selectedBlockSize, stepSize, selectedModel);
    if (analysisCacheRef.current.has(key)) return;

    let cancelled = false;
    const target = activeArtifact;
    const file = target.fileRef!;
    const client = getWorkerClient();
    void (async () => {
      try {
        const sample = await readFileSample(file, selectedBlockSize, stepSize, target.relativePath);
        if (cancelled) return;
        const summary = await client.analyze({
          buffer: sample.buffer,
          fileName: target.name,
          blockSize: selectedBlockSize,
          stepSize,
          modelType: selectedModel,
          relativePath: target.relativePath,
          options: {
            originalFileSize: sample.originalSize,
            forceSampled: sample.isSampled,
            estimatedFileBlocks: sample.estimatedTotalBlocks,
          },
          timeoutMs: DEFAULT_ANALYSIS_TIMEOUT_MS,
        });
        if (cancelled) return;
        analysisCacheRef.current.set(key, summary);
        latestSummaryByIdRef.current.set(target.id, summary);
        setCacheVersion((v) => v + 1);
      } catch {
        // Keep previous cached summary if background re-analysis fails or times out
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeArtifact, selectedBlockSize, stepSize, selectedModel, isLoadingFiles]);

  const corpusGroups = useMemo(
    () => groupArtifactsByCorpus(artifacts, analyses),
    [artifacts, analyses]
  );

  const diagnosticById = useMemo(() => {
    const map = new Map<string, FileDiagnosticEntry>();
    for (const d of diagnostics) map.set(d.key, d);
    return map;
  }, [diagnostics]);

  const visibleArtifactEntries = useMemo(() => {
    const q = artifactSearch.trim().toLowerCase();
    const filtered = artifacts
      .map((artifact, index) => {
        const diag = diagnosticById.get(artifact.id);
        const statusRank =
          diag && isProblemStatus(diag.status)
            ? 0
            : diag?.status === 'analyzing'
            ? 1
            : analyses[index]
            ? 3
            : 2;
        return { artifact, index, summary: analyses[index], statusRank };
      })
      .filter((entry) => {
        if (selectedCorpusFilter !== 'ALL' && entry.artifact.corpusName !== selectedCorpusFilter) {
          return false;
        }
        if (q && !entry.artifact.relativePath.toLowerCase().includes(q) && !entry.artifact.name.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      });
    return sortArtifactEntries(filtered, sortField, sortDir);
  }, [artifacts, analyses, diagnosticById, selectedCorpusFilter, artifactSearch, sortField, sortDir]);

  const methodComparison = useMemo(() => {
    if (!analysis) return null;
    return computeMethodComparison(analysis, enabledClassifiers);
  }, [analysis, enabledClassifiers]);

  const buildWorkspaceSnapshot = (name: string): SavedWorkspaceSnapshot => {
    const serialized = serializeArtifacts(artifacts);
    const savedAnalyses: Record<string, FileAnalysisSummary> = {};
    let analyzedCount = 0;
    artifacts.forEach((art, idx) => {
      const s = analyses[idx] || latestSummaryByIdRef.current.get(art.id);
      if (s) {
        savedAnalyses[art.id] = s;
        analyzedCount += 1;
      }
    });
    return {
      version: 1,
      id: `sw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      scope: 'sliding_window',
      savedAt: Date.now(),
      itemCount: artifacts.length,
      analyzedCount,
      totalSizeBytes: artifacts.reduce((sum, a) => sum + a.sizeBytes, 0),
      blockSize: selectedBlockSize,
      modelType: selectedModel,
      artifacts: serialized,
      analyses: savedAnalyses,
      diagnostics,
    };
  };

  const restoreWorkspaceSnapshot = (snap: SavedWorkspaceSnapshot) => {
    workerClientRef.current?.abortCurrent();
    const restoredArtifacts = deserializeArtifacts(snap.artifacts ?? []);
    analysisCacheRef.current.clear();
    latestSummaryByIdRef.current.clear();
    if (snap.analyses) {
      for (const [artId, summary] of Object.entries(snap.analyses)) {
        const key = getAnalysisCacheKey(artId, selectedBlockSize, stepSize, selectedModel);
        analysisCacheRef.current.set(key, summary);
        latestSummaryByIdRef.current.set(artId, summary);
      }
    }
    setArtifacts(restoredArtifacts);
    setDiagnostics(snap.diagnostics ?? []);
    setActiveFileIndex(0);
    setSelectedCorpusFilter('ALL');
    setSelectedBlock(null);
    setArtifactSearch('');
    setShowAllArtifacts(false);
    setCacheVersion((v) => v + 1);
    setLoadProgress({
      phase: 'done',
      sourceLabel: 'Sitzung',
      currentFileName: '',
      processedFiles: restoredArtifacts.length,
      totalFiles: restoredArtifacts.length,
      processedBytes: snap.totalSizeBytes,
      totalBytes: snap.totalSizeBytes,
      percent: 100,
      failedFiles: 0,
      skippedEmptyFiles: 0,
      durationMs: 0,
      message: `Gespeicherte Sitzung „${snap.name}“ wiederhergestellt (${snap.analyzedCount} analysiert).`,
    });
  };

  const pendingArtifacts = useMemo(
    () =>
      artifacts.filter(
        (a) => !!a.fileRef && !latestSummaryByIdRef.current.has(a.id)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [artifacts, cacheVersion]
  );

  const failedArtifactIds = useMemo(
    () =>
      new Set(
        diagnostics
          .filter(
            (d) =>
              d.status === 'analysis_error' ||
              d.status === 'timeout' ||
              d.status === 'cancelled'
          )
          .map((d) => d.key)
      ),
    [diagnostics]
  );

  // Step 1: Load & probe readability only (NO analysis yet, zero UI freeze)
  const loadFileEntries = async (
    rawEntries: DroppedFileEntry[],
    sourceType: 'file' | 'corpus'
  ) => {
    if (!rawEntries || rawEntries.length === 0) return;

    cancelLoadRef.current = false;
    const startTime = performance.now();
    const sourceLabel = sourceType === 'corpus' ? 'Korpus' : 'Dateien';
    const totalRaw = rawEntries.length;
    const totalBytes = rawEntries.reduce((sum, e) => sum + e.file.size, 0);
    let processedBytes = 0;
    let failedFiles = 0;
    let skippedEmptyFiles = 0;
    const loadedArtifacts: ArtifactRecord[] = [];
    const newDiagnostics: FileDiagnosticEntry[] = [];
    const stamp = Date.now();
    let lastYieldAt = performance.now();

    try {
      setLoadProgress({
        phase: 'reading',
        sourceLabel,
        currentFileName: rawEntries[0].relativePath,
        processedFiles: 0,
        totalFiles: totalRaw,
        processedBytes: 0,
        totalBytes,
        percent: 2,
        failedFiles: 0,
        skippedEmptyFiles: 0,
        durationMs: 0,
      });
      await yieldToUI();

      for (let i = 0; i < rawEntries.length; i++) {
        if (cancelLoadRef.current) {
          if (loadedArtifacts.length > 0) {
            const { list, firstAddedIndex } = mergeArtifacts(artifacts, loadedArtifacts, loadMode);
            setArtifacts(list);
            setActiveFileIndex(firstAddedIndex);
            setSelectedCorpusFilter('ALL');
            setSelectedBlock(null);
            setShowAllArtifacts(false);
            setCacheVersion((v) => v + 1);
          }
          setDiagnostics((prev) =>
            loadMode === 'replace' ? newDiagnostics : upsertDiagnostics(prev, newDiagnostics)
          );
          setLoadProgress({
            phase: 'cancelled',
            sourceLabel,
            currentFileName: '',
            processedFiles: i,
            totalFiles: totalRaw,
            processedBytes,
            totalBytes,
            percent: computeLoadPercent({
              phase: 'reading',
              processedFiles: i,
              totalFiles: totalRaw,
              processedBytes,
              totalBytes,
              includeAnalysis: false,
            }),
            failedFiles,
            skippedEmptyFiles,
            durationMs: performance.now() - startTime,
            message: `Laden nach ${i} von ${totalRaw} Dateien abgebrochen. ${loadedArtifacts.length} Dateien bereit.`,
          });
          return;
        }

        const { file, relativePath } = rawEntries[i];
        const now = performance.now();
        if (i === 0 || i === totalRaw - 1 || file.size >= 65536 || now - lastYieldAt >= 35) {
          setLoadProgress({
            phase: 'reading',
            sourceLabel,
            currentFileName: relativePath,
            processedFiles: i,
            totalFiles: totalRaw,
            processedBytes,
            totalBytes,
            percent: computeLoadPercent({
              phase: 'reading',
              processedFiles: i,
              totalFiles: totalRaw,
              processedBytes,
              totalBytes,
              includeAnalysis: false,
            }),
            failedFiles,
            skippedEmptyFiles,
            durationMs: now - startTime,
          });
          await yieldToUI();
          lastYieldAt = performance.now();
        }

        if (file.size === 0) {
          skippedEmptyFiles += 1;
          newDiagnostics.push({
            key: `empty-${stamp}-${i}-${relativePath}`,
            fileName: file.name,
            relativePath,
            sizeBytes: 0,
            extension: getFileExtension(file.name),
            phase: 'load',
            status: 'skipped_empty',
            reason: 'Datei ist leer (0 Bytes)',
            updatedAt: Date.now(),
          });
          continue;
        }

        const probeStart = performance.now();
        try {
          await probeFileReadable(file, 5000, relativePath);
          const art = buildArtifactRecord(
            file.name,
            new Uint8Array(0),
            sourceType,
            relativePath,
            undefined,
            stamp + i,
            file.size,
            file
          );
          loadedArtifacts.push(art);
          newDiagnostics.push({
            key: art.id,
            fileName: art.name,
            relativePath: art.relativePath,
            sizeBytes: art.sizeBytes,
            extension: getFileExtension(art.name),
            phase: 'load',
            status: 'loaded',
            durationMs: performance.now() - probeStart,
            updatedAt: Date.now(),
          });
        } catch (err) {
          failedFiles += 1;
          newDiagnostics.push({
            key: `err-${stamp}-${i}-${relativePath}`,
            fileName: file.name,
            relativePath,
            sizeBytes: file.size,
            extension: getFileExtension(file.name),
            phase: 'load',
            status: 'load_error',
            durationMs: performance.now() - probeStart,
            reason: classifyFileError(err),
            updatedAt: Date.now(),
          });
        }

        processedBytes += file.size;
      }

      if (loadMode === 'replace') {
        analysisCacheRef.current.clear();
        latestSummaryByIdRef.current.clear();
        setDiagnostics(newDiagnostics);
      } else {
        setDiagnostics((prev) => upsertDiagnostics(prev, newDiagnostics));
      }

      if (loadedArtifacts.length === 0) {
        setLoadProgress({
          phase: 'error',
          sourceLabel,
          currentFileName: '',
          processedFiles: totalRaw,
          totalFiles: totalRaw,
          processedBytes,
          totalBytes,
          percent: 0,
          failedFiles,
          skippedEmptyFiles,
          durationMs: performance.now() - startTime,
          message: 'Keine lesbaren Dateien gefunden. Details siehe Datei-Protokoll.',
        });
        return;
      }

      const { list, firstAddedIndex } = mergeArtifacts(artifacts, loadedArtifacts, loadMode);
      setArtifacts(list);
      setActiveFileIndex(firstAddedIndex);
      setSelectedCorpusFilter('ALL');
      setSelectedBlock(null);
      setArtifactSearch('');
      setShowAllArtifacts(false);
      setCacheVersion((v) => v + 1);

      const issues = [
        failedFiles > 0 ? `${failedFiles} Ladefehler` : null,
        skippedEmptyFiles > 0 ? `${skippedEmptyFiles} leer` : null,
      ].filter(Boolean);

      setLoadProgress({
        phase: 'done',
        sourceLabel,
        currentFileName: '',
        processedFiles: loadedArtifacts.length,
        totalFiles: totalRaw,
        processedBytes: totalBytes,
        totalBytes,
        percent: 100,
        failedFiles,
        skippedEmptyFiles,
        durationMs: performance.now() - startTime,
        message: `${loadedArtifacts.length} Dateien bereit${issues.length ? ` (${issues.join(', ')})` : ''} – klicke auf „Analyse starten“, um die Analyse im Worker auszuführen.`,
      });
    } catch (err) {
      const detail = classifyFileError(err);
      if (loadedArtifacts.length > 0) {
        const { list, firstAddedIndex } = mergeArtifacts(artifacts, loadedArtifacts, loadMode);
        setArtifacts(list);
        setActiveFileIndex(firstAddedIndex);
        setCacheVersion((v) => v + 1);
      }
      setLoadProgress({
        phase: 'error',
        sourceLabel,
        currentFileName: '',
        processedFiles: loadedArtifacts.length,
        totalFiles: totalRaw,
        processedBytes,
        totalBytes,
        percent: 0,
        failedFiles,
        skippedEmptyFiles,
        durationMs: performance.now() - startTime,
        message: `Ladevorgang unerwartet abgebrochen: ${detail}`,
      });
    }
  };

  // Step 2: Analyze loaded artifacts in a dedicated Web Worker with hard 10s timeout per file
  const runAnalysisBatch = async (
    targets: ArtifactRecord[],
    sourceLabel: string = 'Analyse'
  ) => {
    const runnable = targets.filter((t) => !!t.fileRef);
    if (runnable.length === 0) return;

    cancelLoadRef.current = false;
    const startTime = performance.now();
    const totalFiles = runnable.length;
    const totalBytes = runnable.reduce((sum, t) => sum + t.sizeBytes, 0);
    let processedBytes = 0;
    let failedFiles = 0;
    let succeededFiles = 0;
    const batchMaxBlocks = totalFiles > 50 ? 48 : totalFiles > 5 ? 128 : 512;
    const client = getWorkerClient();

    setLoadProgress({
      phase: 'analyzing',
      sourceLabel,
      currentFileName: runnable[0].relativePath,
      processedFiles: 0,
      totalFiles,
      processedBytes: 0,
      totalBytes,
      percent: 2,
      failedFiles: 0,
      skippedEmptyFiles: 0,
      durationMs: 0,
    });
    await yieldToUI();

    for (let i = 0; i < runnable.length; i++) {
      if (cancelLoadRef.current) {
        setLoadProgress({
          phase: 'cancelled',
          sourceLabel,
          currentFileName: '',
          processedFiles: i,
          totalFiles,
          processedBytes,
          totalBytes,
          percent: computeLoadPercent({
            phase: 'analyzing',
            processedFiles: i,
            totalFiles,
            processedBytes,
            totalBytes,
            includeAnalysis: false,
          }),
          failedFiles,
          skippedEmptyFiles: 0,
          durationMs: performance.now() - startTime,
          message: `Analyse nach ${i} von ${totalFiles} Dateien abgebrochen. ${succeededFiles} Ergebnisse wurden übernommen.`,
        });
        return;
      }

      const art = runnable[i];
      const file = art.fileRef!;
      setLoadProgress({
        phase: 'analyzing',
        sourceLabel,
        currentFileName: art.relativePath,
        processedFiles: i,
        totalFiles,
        processedBytes,
        totalBytes,
        percent: computeLoadPercent({
          phase: 'analyzing',
          processedFiles: i,
          totalFiles,
          processedBytes,
          totalBytes,
          includeAnalysis: false,
        }),
        failedFiles,
        skippedEmptyFiles: 0,
        durationMs: performance.now() - startTime,
      });

      const baseDiag = {
        key: art.id,
        fileName: art.name,
        relativePath: art.relativePath,
        sizeBytes: art.sizeBytes,
        extension: getFileExtension(art.name),
        phase: 'analyze' as const,
      };
      setDiagnostics((prev) =>
        upsertDiagnostics(prev, [{ ...baseDiag, status: 'analyzing', updatedAt: Date.now() }])
      );
      await yieldToUI();

      const itemStart = performance.now();
      try {
        const sample = await readFileSample(file, selectedBlockSize, stepSize, art.relativePath);
        if (cancelLoadRef.current) {
          setDiagnostics((prev) =>
            upsertDiagnostics(prev, [
              {
                ...baseDiag,
                status: 'cancelled',
                reason: 'Analyse durch Benutzer abgebrochen',
                updatedAt: Date.now(),
              },
            ])
          );
          continue;
        }
        const summary = await client.analyze({
          buffer: sample.buffer,
          fileName: art.name,
          blockSize: selectedBlockSize,
          stepSize,
          modelType: selectedModel,
          relativePath: art.relativePath,
          options: {
            originalFileSize: sample.originalSize,
            forceSampled: sample.isSampled,
            estimatedFileBlocks: sample.estimatedTotalBlocks,
            maxBlocks: batchMaxBlocks,
          },
          timeoutMs: DEFAULT_ANALYSIS_TIMEOUT_MS,
        });
        const durationMs = performance.now() - itemStart;
        const key = getAnalysisCacheKey(art.id, selectedBlockSize, stepSize, selectedModel);
        analysisCacheRef.current.set(key, summary);
        latestSummaryByIdRef.current.set(art.id, summary);
        setCacheVersion((v) => v + 1);
        setDiagnostics((prev) =>
          upsertDiagnostics(prev, [
            {
              ...baseDiag,
              status: 'analyzed',
              durationMs,
              eldaScore: summary.elda.score,
              isSampled: summary.isSampled,
              updatedAt: Date.now(),
            },
          ])
        );
        succeededFiles += 1;
      } catch (err) {
        const durationMs = performance.now() - itemStart;
        if (err instanceof AnalysisAbortedError || cancelLoadRef.current) {
          setDiagnostics((prev) =>
            upsertDiagnostics(prev, [
              {
                ...baseDiag,
                status: 'cancelled',
                durationMs,
                reason: 'Analyse durch Benutzer abgebrochen',
                updatedAt: Date.now(),
              },
            ])
          );
          setLoadProgress({
            phase: 'cancelled',
            sourceLabel,
            currentFileName: '',
            processedFiles: i,
            totalFiles,
            processedBytes,
            totalBytes,
            percent: computeLoadPercent({
              phase: 'analyzing',
              processedFiles: i,
              totalFiles,
              processedBytes,
              totalBytes,
              includeAnalysis: false,
            }),
            failedFiles,
            skippedEmptyFiles: 0,
            durationMs: performance.now() - startTime,
            message: `Analyse nach ${i} von ${totalFiles} Dateien abgebrochen. ${succeededFiles} Ergebnisse wurden übernommen.`,
          });
          return;
        }
        failedFiles += 1;
        const isTimeout = err instanceof AnalysisTimeoutError;
        setDiagnostics((prev) =>
          upsertDiagnostics(prev, [
            {
              ...baseDiag,
              status: isTimeout ? 'timeout' : 'analysis_error',
              durationMs,
              reason: classifyFileError(err),
              updatedAt: Date.now(),
            },
          ])
        );
      }

      processedBytes += art.sizeBytes;
    }

    setLoadProgress({
      phase: succeededFiles === 0 && failedFiles > 0 ? 'error' : 'done',
      sourceLabel,
      currentFileName: '',
      processedFiles: succeededFiles,
      totalFiles,
      processedBytes: totalBytes,
      totalBytes,
      percent: succeededFiles === 0 && failedFiles > 0 ? 0 : 100,
      failedFiles,
      skippedEmptyFiles: 0,
      durationMs: performance.now() - startTime,
      message:
        failedFiles > 0
          ? `${succeededFiles} analysiert, ${failedFiles} fehlgeschlagen/Timeout – Details siehe Datei-Protokoll.`
          : `${succeededFiles} ${succeededFiles === 1 ? 'Datei' : 'Dateien'} erfolgreich im Worker analysiert.`,
    });
  };

  const handleFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    sourceType: 'file' | 'corpus'
  ) => {
    const fileList = e.target.files;
    if (fileList && fileList.length > 0) {
      const entries: DroppedFileEntry[] = Array.from<File>(fileList).map((file) => ({
        file,
        relativePath:
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      }));
      void loadFileEntries(entries, sourceType);
    }
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isLoadingFiles && !isDragOver) {
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (isLoadingFiles) return;
    void (async () => {
      const { entries, sourceType } = await extractDroppedFiles(e.dataTransfer);
      if (entries.length > 0) {
        await loadFileEntries(entries, sourceType);
      }
    })();
  };

  const handleGenerateSample = (sizeKb: number) => {
    const sample = generateSyntheticBuffer(sizeKb);
    const incoming = [
      buildArtifactRecord(
        sample.fileName,
        sample.buffer,
        'demo',
        sample.fileName,
        'Demo-Korpus'
      ),
    ];
    const { list, firstAddedIndex } = mergeArtifacts(artifacts, incoming, loadMode);
    setArtifacts(list);
    setActiveFileIndex(firstAddedIndex);
    setSelectedCorpusFilter('ALL');
    setSelectedBlock(null);
  };

  const handleRemoveArtifact = (idx: number) => {
    const removed = artifacts[idx];
    const { list, activeIndex } = removeArtifactAt(artifacts, idx, safeActiveIndex);
    setArtifacts(list);
    setActiveFileIndex(activeIndex);
    setSelectedBlock(null);
    if (removed) {
      latestSummaryByIdRef.current.delete(removed.id);
      setDiagnostics((prev) => prev.filter((d) => d.key !== removed.id));
    }
    if (
      selectedCorpusFilter !== 'ALL' &&
      !list.some((a) => a.corpusName === selectedCorpusFilter)
    ) {
      setSelectedCorpusFilter('ALL');
    }
  };

  const handleClearAllArtifacts = () => {
    workerClientRef.current?.abortCurrent();
    analysisCacheRef.current.clear();
    latestSummaryByIdRef.current.clear();
    setArtifacts([]);
    setDiagnostics([]);
    setActiveFileIndex(0);
    setSelectedCorpusFilter('ALL');
    setSelectedBlock(null);
    setLoadProgress(createIdleProgress());
  };

  const toggleClassifier = (modelId: ClassifierModelId) => {
    setEnabledClassifiers((prev) => {
      if (prev.includes(modelId)) {
        if (prev.length === 1) return prev; // keep at least one active classifier
        return prev.filter((m) => m !== modelId);
      }
      return [...prev, modelId];
    });
  };

  const downloadCSV = () => {
    if (!analysis) return;
    const headers = [
      'blockIndex',
      'offsetStart',
      'offsetEnd',
      'category',
      'confidence',
      'entropy',
      'chi2',
      'meanByte',
      'serialCorrelation',
      'asciiRatio',
      'recompressionRatio',
      'monteCarloPi',
      'monteCarloErrorPct',
      'byteStdDev',
      'freqStdDev',
      'mcPiOverChi2',
      'rqiScore',
      'rqiDChi2',
      'rqiDPi',
      'rqiDRek',
      'fileEldaScore',
      'fileEldaClass',
      'isRansomwareSuspect',
    ];
    const rows = analysis.results.map((r) => [
      r.metrics.blockIndex,
      `0x${r.metrics.offsetStart.toString(16)}`,
      `0x${r.metrics.offsetEnd.toString(16)}`,
      r.categoryName,
      (r.confidence * 100).toFixed(2),
      r.metrics.entropy.toFixed(4),
      r.metrics.chi2.toFixed(2),
      r.metrics.meanByte.toFixed(2),
      r.metrics.serialCorrelation.toFixed(4),
      r.metrics.asciiRatio.toFixed(4),
      r.metrics.recompressionRatio.toFixed(4),
      r.metrics.monteCarloPi.toFixed(4),
      r.metrics.monteCarloError.toFixed(2),
      r.metrics.byteStdDev.toFixed(2),
      r.metrics.stdDev.toFixed(2),
      r.metrics.mcPiOverChi2.toFixed(6),
      r.metrics.rqiScore.toFixed(4),
      r.metrics.rqiDChi2.toFixed(4),
      r.metrics.rqiDPi.toFixed(4),
      r.metrics.rqiDRek.toFixed(4),
      analysis.elda.score.toFixed(2),
      `"${analysis.elda.classification}"`,
      r.isRansomwareSuspect ? 'YES' : 'NO',
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${analysis.fileName}_analysis.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const downloadCorpusCSV = () => {
    const headers = [
      'korpus',
      'datei',
      'pfad',
      'groesse_bytes',
      'bloecke',
      'klartext_pct',
      'komprimiert_pct',
      'verschluesselt_pct',
      'avg_entropie',
      'avg_chi2',
      'avg_ascii_anteil',
      'avg_rekompression',
      'avg_mc_pi',
      'avg_byte_stddev',
      'avg_mc_pi_durch_chi2',
      'avg_rqi',
      'elda_score',
      'elda_klasse',
      'elda_markov_aktiv',
      'bedrohung',
    ];
    const rows = analyses
      .map((a, idx) => ({ a, art: artifacts[idx] }))
      .filter((item): item is { a: FileAnalysisSummary; art: ArtifactRecord } => Boolean(item.a))
      .map(({ a, art }) => [
        `"${art?.corpusName || 'Einzeldateien'}"`,
        `"${a.fileName}"`,
        `"${a.relativePath || a.fileName}"`,
        a.fileSizeBytes,
        a.totalBlocks,
        a.plaintextPercentage.toFixed(2),
        a.compressedPercentage.toFixed(2),
        a.encryptedPercentage.toFixed(2),
        a.averageEntropy.toFixed(4),
        a.averageChi2.toFixed(2),
        a.averageAsciiRatio.toFixed(4),
        a.averageRecompressionRatio.toFixed(4),
        a.averageMonteCarloPi.toFixed(4),
        a.averageByteStdDev.toFixed(2),
        a.averageMcPiOverChi2.toFixed(6),
        a.averageRqi.toFixed(4),
        a.elda.score.toFixed(2),
        `"${a.elda.classification}"`,
        a.elda.usesMarkov ? 'JA' : 'NEIN',
        a.threatLevel,
      ]);
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', 'hsnr_korpus_auswertung.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const downloadJSON = () => {
    if (!analysis) return;
    const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(
      JSON.stringify(
        {
          artifact: activeArtifact
            ? {
                name: activeArtifact.name,
                corpusName: activeArtifact.corpusName,
                relativePath: activeArtifact.relativePath,
                sourceType: activeArtifact.sourceType,
                sizeBytes: activeArtifact.sizeBytes,
              }
            : null,
          activeMethods: {
            primaryModel: selectedModel,
            comparedClassifiers: enabledClassifiers,
            eldaEnabled: enableElda,
            rqiEnabled: enableRqi,
            blockSizeBytes: selectedBlockSize,
            stepSizeBytes: stepSize,
          },
          summary: analysis,
        },
        null,
        2
      )
    )}`;
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', jsonString);
    downloadAnchor.setAttribute('download', `${analysis.fileName}_analysis.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const chartData = analysis
    ? analysis.results.map((r) => ({
        block: r.metrics.blockIndex,
        offsetKb: (r.metrics.offsetStart / 1024).toFixed(1),
        entropy: Number(r.metrics.entropy.toFixed(4)),
        chi2: Number(r.metrics.chi2.toFixed(1)),
        meanByte: Number(r.metrics.meanByte.toFixed(2)),
        serialCorrelation: Number(r.metrics.serialCorrelation.toFixed(4)),
        asciiPct: Number((r.metrics.asciiRatio * 100).toFixed(1)),
        recomp: Number((r.metrics.recompressionRatio * 100).toFixed(1)),
        mcPi: Number(r.metrics.monteCarloPi.toFixed(4)),
        stdDev: Number(r.metrics.byteStdDev.toFixed(2)),
        mcPiChi2: Number(r.metrics.mcPiOverChi2.toFixed(5)),
        rqi: Number(r.metrics.rqiScore.toFixed(4)),
        category: r.categoryName,
        confidence: Number((r.confidence * 100).toFixed(1)),
        isSuspect: r.isRansomwareSuspect,
      }))
    : [];

  const filteredResults = analysis
    ? analysis.results.filter((r) => {
        if (filterCategory === 'ALL') return true;
        return r.category === filterCategory;
      })
    : [];

  const validAnalyses = analyses.filter((a): a is FileAnalysisSummary => Boolean(a));
  const corpusAvgElda =
    validAnalyses.length > 0
      ? validAnalyses.reduce((acc, a) => acc + a.elda.score, 0) / validAnalyses.length
      : 0;
  const corpusAvgRqi =
    validAnalyses.length > 0
      ? validAnalyses.reduce((acc, a) => acc + a.averageRqi, 0) / validAnalyses.length
      : 0;
  const corpusSuspectCount = validAnalyses.filter(
    (a) => a.elda.score >= 50 || a.threatLevel === 'HIGH'
  ).length;

  const overlapPct =
    overlapMode === 'half' ? '50%' : overlapMode === 'quarter' ? '75%' : '0%';

  return (
    <div className="space-y-6">
      {/* CSS selector 2: Upload, Artifact/Corpus Selector & Method-Combination Bar */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`bg-white rounded-xl shadow-sm border-2 p-5 space-y-4 transition ${
          isDragOver
            ? 'border-[#0066B3] bg-blue-50/40 ring-2 ring-[#3399FF]/30'
            : 'border-slate-200 border'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="block text-xs font-semibold text-slate-600 uppercase tracking-wider">
                Datei(en) oder Testdaten-Korpus laden
              </span>
              <div className="flex items-center space-x-1 bg-slate-100 p-0.5 rounded-lg text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setLoadMode('append')}
                  className={`px-2 py-0.5 rounded-md transition ${
                    loadMode === 'append'
                      ? 'bg-[#003366] text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Hinzufügen
                </button>
                <button
                  type="button"
                  onClick={() => setLoadMode('replace')}
                  className={`px-2 py-0.5 rounded-md transition ${
                    loadMode === 'replace'
                      ? 'bg-[#003366] text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ersetzen
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                disabled={isLoadingFiles}
                onClick={() => fileInputRef.current?.click()}
                className={`flex-1 flex items-center justify-center px-4 py-2.5 rounded-lg border-2 border-dashed transition text-xs font-medium ${
                  isLoadingFiles
                    ? 'bg-blue-50 border-[#0066B3] text-[#003366] cursor-wait opacity-80'
                    : 'bg-slate-50 hover:bg-blue-50/70 border-slate-300 hover:border-[#0066B3] text-slate-700 cursor-pointer'
                }`}
              >
                {isLoadingFiles ? (
                  <Loader2 className="w-4 h-4 text-[#0066B3] mr-2 shrink-0 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4 text-[#0066B3] mr-2 shrink-0" />
                )}
                <span>
                  {isLoadingFiles
                    ? `Lade … (${loadProgress.percent}%)`
                    : 'Einzelne oder mehrere Dateien auswählen'}
                </span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                disabled={isLoadingFiles}
                onChange={(e) => handleFileUpload(e, 'file')}
                className="sr-only"
                tabIndex={-1}
              />

              <button
                type="button"
                disabled={isLoadingFiles}
                onClick={() => folderInputRef.current?.click()}
                className={`flex items-center justify-center px-4 py-2.5 rounded-lg border-2 border-dashed transition text-xs font-semibold whitespace-nowrap ${
                  isLoadingFiles
                    ? 'bg-[#0066B3]/15 border-[#0066B3] text-[#003366] cursor-wait opacity-80'
                    : 'bg-[#0066B3]/10 hover:bg-[#0066B3]/20 border-[#0066B3]/50 hover:border-[#0066B3] text-[#003366] cursor-pointer'
                }`}
              >
                {isLoadingFiles ? (
                  <Loader2 className="w-4 h-4 text-[#0066B3] mr-2 shrink-0 animate-spin" />
                ) : (
                  <FolderOpen className="w-4 h-4 text-[#0066B3] mr-2 shrink-0" />
                )}
                <span>Korpus (Ordner) laden</span>
              </button>
              <input
                ref={folderInputRef}
                type="file"
                multiple
                disabled={isLoadingFiles}
                onChange={(e) => handleFileUpload(e, 'corpus')}
                className="sr-only"
                tabIndex={-1}
              />

              <button
                type="button"
                disabled={isLoadingFiles || pendingArtifacts.length === 0}
                onClick={() => void runAnalysisBatch(pendingArtifacts, 'Analyse')}
                data-testid="start-analysis-btn"
                className={`flex items-center justify-center px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                  pendingArtifacts.length > 0 && !isLoadingFiles
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer'
                    : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                }`}
              >
                {isLoadingFiles && loadProgress.phase === 'analyzing' ? (
                  <Loader2 className="w-4 h-4 mr-1.5 shrink-0 animate-spin" />
                ) : (
                  <Play className="w-4 h-4 mr-1.5 shrink-0" />
                )}
                <span>
                  {isLoadingFiles && loadProgress.phase === 'analyzing'
                    ? `Analysiere … (${loadProgress.percent}%)`
                    : pendingArtifacts.length > 0
                    ? `Analyse starten (${pendingArtifacts.length})`
                    : 'Analyse starten'}
                </span>
              </button>
            </div>
            {isDragOver && (
              <p className="text-[11px] font-medium text-[#0066B3] mt-2">
                Dateien oder ganzen Ordner hier ablegen …
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 lg:pt-0 lg:border-l lg:border-slate-200 lg:pl-5">
            <span className="text-xs text-slate-500 font-medium w-full sm:w-auto">
              Test-Datensätze:
            </span>
            <button
              type="button"
              disabled={isLoadingFiles}
              onClick={() => handleGenerateSample(32)}
              className="px-3 py-2 bg-[#003366] text-white hover:bg-[#002244] disabled:opacity-60 text-xs font-medium rounded-lg transition flex items-center space-x-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>32 KB Demo (Mix)</span>
            </button>
            <button
              type="button"
              disabled={isLoadingFiles}
              onClick={() => handleGenerateSample(96)}
              className="px-3 py-2 bg-[#0066B3] text-white hover:bg-[#004f8c] disabled:opacity-60 text-xs font-medium rounded-lg transition flex items-center space-x-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>96 KB Multi-Block</span>
            </button>
          </div>
        </div>

        {/* Live Upload & Analysis Progress Panel */}
        <LoadProgressPanel
          progress={loadProgress}
          onCancel={() => {
            cancelLoadRef.current = true;
            workerClientRef.current?.abortCurrent();
          }}
          onDismiss={() => setLoadProgress(createIdleProgress())}
        />

        {/* Per-file Load & Analysis Diagnostics */}
        <FileDiagnosticsPanel
          entries={diagnostics}
          disabled={isLoadingFiles}
          onRetryFailed={() => {
            const retryTargets = artifacts.filter((a) => failedArtifactIds.has(a.id));
            void runAnalysisBatch(retryTargets, 'Analyse (Wiederholung)');
          }}
        />

        {/* Always-visible Artifact & Corpus Selector */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[#003366] font-semibold">
              <div className="flex items-center space-x-1.5">
                <FileStack className="w-4 h-4 text-[#0066B3]" />
                <span>
                  Geladene Artefakte & Korpora: {artifacts.length}{' '}
                  {artifacts.length === 1 ? 'Datei' : 'Dateien'} ({corpusGroups.length}{' '}
                  {corpusGroups.length === 1 ? 'Korpus' : 'Korpora'})
                </span>
              </div>
              {artifacts.length > 0 && (
                <>
                  <span className="text-slate-300 hidden sm:inline">|</span>
                  <span className="text-slate-600 font-normal">
                    Ø ELDA: <strong className="text-[#003366]">{corpusAvgElda.toFixed(1)}</strong>
                  </span>
                  <span className="text-slate-600 font-normal">
                    Ø RQI: <strong className="text-[#003366]">{corpusAvgRqi.toFixed(3)}</strong>
                  </span>
                  <span className="text-slate-600 font-normal">
                    Verdächtig:{' '}
                    <strong className={corpusSuspectCount > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                      {corpusSuspectCount}
                    </strong>
                  </span>
                </>
              )}
            </div>

              <div className="flex flex-wrap items-center gap-2">
                {artifacts.length > 1 && (
                  <button
                    type="button"
                    onClick={downloadCorpusCSV}
                    className="px-2.5 py-1 bg-[#003366] hover:bg-[#002244] text-white rounded-md text-xs font-medium flex items-center space-x-1 transition"
                  >
                    <Download className="w-3 h-3" />
                    <span>Korpus-CSV</span>
                  </button>
                )}
                {artifacts.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllArtifacts}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 rounded-md text-xs font-medium flex items-center space-x-1 transition"
                    title="Alle geladenen Artefakte entfernen"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Leeren</span>
                  </button>
                )}
              </div>
          </div>

          <CorpusStorageBar
            scope="sliding_window"
            canSave={artifacts.length > 0}
            defaultSessionName={
              corpusGroups.length === 1 && corpusGroups[0].corpusName !== 'Demo-Korpus'
                ? `${corpusGroups[0].corpusName} (${artifacts.length})`
                : `Sitzung ${new Date().toLocaleDateString('de-DE')} (${artifacts.length})`
            }
            disabled={isLoadingFiles}
            onBuildSnapshot={buildWorkspaceSnapshot}
            onRestoreSnapshot={restoreWorkspaceSnapshot}
          />

          {/* Corpus filter tabs when multiple corpora exist */}
          {corpusGroups.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500 font-medium mr-1">Korpus-Filter:</span>
              <button
                type="button"
                onClick={() => setSelectedCorpusFilter('ALL')}
                className={`px-2 py-0.5 rounded-md border transition ${
                  selectedCorpusFilter === 'ALL'
                    ? 'bg-[#0066B3] text-white border-[#0066B3] font-semibold'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Alle ({artifacts.length})
              </button>
              {corpusGroups.map((group) => (
                <button
                  key={group.corpusName}
                  type="button"
                  onClick={() => setSelectedCorpusFilter(group.corpusName)}
                  className={`px-2 py-0.5 rounded-md border transition ${
                    selectedCorpusFilter === group.corpusName
                      ? 'bg-[#0066B3] text-white border-[#0066B3] font-semibold'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {group.corpusName} ({group.indices.length})
                </button>
              ))}
            </div>
          )}

          {/* Selectable Artifacts List */}
          {artifacts.length === 0 ? (
            <div className="bg-slate-50 border border-dashed border-slate-300 rounded-lg px-4 py-5 text-center text-xs text-slate-500">
              Keine Artefakte geladen. Lade einzelne Dateien, einen Korpus-Ordner oder erzeuge oben einen Demo-Datensatz.
            </div>
          ) : (
            <div className="space-y-2">
              {artifacts.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      value={artifactSearch}
                      onChange={(e) => setArtifactSearch(e.target.value)}
                      placeholder="Artefakte nach Name oder Pfad filtern …"
                      className="w-full sm:w-64 px-2.5 py-1 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-[#0066B3]"
                    />
                    {visibleArtifactEntries.length > 120 && !showAllArtifacts && (
                      <button
                        type="button"
                        onClick={() => setShowAllArtifacts(true)}
                        className="text-[11px] font-medium text-[#0066B3] hover:underline whitespace-nowrap"
                      >
                        Alle {visibleArtifactEntries.length} anzeigen
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 text-xs">
                    <label htmlFor="artifact-sort-select" className="text-slate-500 font-medium whitespace-nowrap">
                      Sortieren:
                    </label>
                    <select
                      id="artifact-sort-select"
                      data-testid="artifact-sort-select"
                      value={sortField}
                      onChange={(e) => {
                        const next = e.target.value as ArtifactSortField;
                        setSortField(next);
                        // Default descending for scores/sizes so highest risk/largest appears first
                        if (next === 'elda' || next === 'rqi' || next === 'entropy' || next === 'size') {
                          setSortDir('desc');
                        } else {
                          setSortDir('asc');
                        }
                      }}
                      className="px-2 py-1 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-[#0066B3]"
                    >
                      <option value="added">Reihenfolge</option>
                      <option value="name">Dateiname</option>
                      <option value="elda">ELDA-Score</option>
                      <option value="rqi">RQI</option>
                      <option value="entropy">Entropie (H)</option>
                      <option value="size">Dateigröße</option>
                      <option value="corpus">Korpus / Pfad</option>
                      <option value="extension">Dateityp</option>
                      <option value="status">Status</option>
                    </select>
                    <button
                      type="button"
                      data-testid="artifact-sort-dir-btn"
                      onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      title={sortDir === 'asc' ? 'Aufsteigend sortiert (umkehren)' : 'Absteigend sortiert (umkehren)'}
                      aria-label={sortDir === 'asc' ? 'Aufsteigend sortiert' : 'Absteigend sortiert'}
                      className="p-1 bg-white border border-slate-200 rounded-md text-[#003366] hover:bg-slate-50 transition"
                    >
                      {sortDir === 'asc' ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}
              <div
                className="flex flex-wrap gap-2 max-h-36 overflow-y-auto pr-1"
                data-testid="artifact-selector-list"
              >
                {(showAllArtifacts ? visibleArtifactEntries : visibleArtifactEntries.slice(0, 120)).map(
                  ({ artifact, index, summary }) => {
                    const isSelected = index === safeActiveIndex;
                    return (
                      <div
                        key={artifact.id}
                        className={`flex items-center rounded-lg border text-xs transition ${
                          isSelected
                            ? 'bg-[#003366] text-white border-[#003366] shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-[#3399FF]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveFileIndex(index);
                            setSelectedBlock(null);
                          }}
                          aria-pressed={isSelected}
                          className="flex items-center space-x-2 px-2.5 py-1.5 text-left rounded-l-lg focus:outline-none focus:ring-2 focus:ring-[#3399FF]"
                          title={`${artifact.corpusName} / ${artifact.relativePath}`}
                        >
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              isSelected
                                ? 'bg-[#0066B3] text-blue-50'
                                : 'bg-slate-200/80 text-slate-600'
                            }`}
                          >
                            {getSourceLabel(artifact.sourceType)}
                          </span>
                          <span className={`truncate max-w-[180px] ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                            {artifact.name}
                          </span>
                          <span className={`text-[10px] ${isSelected ? 'text-blue-200' : 'text-slate-400'}`}>
                            {artifact.sizeBytes >= 1024 * 1024
                              ? `${(artifact.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                              : `${(artifact.sizeBytes / 1024).toFixed(1)} KB`}
                          </span>
                          {summary && enableElda ? (
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                isSelected
                                  ? 'bg-white/15 text-white'
                                  : summary.elda.score >= 50
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              ELDA {summary.elda.score.toFixed(0)}
                            </span>
                          ) : (() => {
                            const diag = diagnosticById.get(artifact.id);
                            if (diag && isProblemStatus(diag.status)) {
                              return (
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                    isSelected
                                      ? 'bg-rose-500 text-white'
                                      : 'bg-rose-100 text-rose-700'
                                  }`}
                                >
                                  {diag.status === 'timeout' ? 'Timeout' : 'Fehler'}
                                </span>
                              );
                            }
                            if (diag?.status === 'analyzing') {
                              return (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-100 text-[#0066B3]">
                                  Läuft …
                                </span>
                              );
                            }
                            return (
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                                  isSelected
                                    ? 'bg-white/15 text-blue-100'
                                    : 'bg-blue-50 text-[#0066B3]'
                                }`}
                              >
                                Bereit
                              </span>
                            );
                          })()}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveArtifact(index)}
                          aria-label={`Artefakt ${artifact.name} entfernen`}
                          className={`px-1.5 py-1.5 rounded-r-lg transition ${
                            isSelected
                              ? 'text-blue-200 hover:text-white hover:bg-white/15'
                              : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                          }`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  }
                )}
              </div>
              {!showAllArtifacts && visibleArtifactEntries.length > 120 && (
                <p className="text-[11px] text-slate-500">
                  120 von {visibleArtifactEntries.length} Dateien angezeigt — nutze die Suche oder wähle „Alle anzeigen“.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Method Combination Controls */}
        <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center space-x-1.5 text-slate-600 font-semibold mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#0066B3]" />
              <span>Verfahren kombinieren:</span>
            </span>

            {ALL_CLASSIFIERS.map((modelId) => {
              const checked = enabledClassifiers.includes(modelId);
              return (
                <label
                  key={modelId}
                  className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-md border cursor-pointer transition select-none ${
                    checked
                      ? 'bg-[#0066B3]/10 border-[#0066B3] text-[#003366] font-semibold'
                      : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleClassifier(modelId)}
                    className="accent-[#003366] w-3.5 h-3.5"
                  />
                  <span>{MODEL_META[modelId].shortLabel}</span>
                </label>
              );
            })}

            <label
              className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-md border cursor-pointer transition select-none ${
                enableElda
                  ? 'bg-[#003366]/10 border-[#003366] text-[#003366] font-semibold'
                  : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
            >
              <input
                type="checkbox"
                checked={enableElda}
                onChange={(e) => setEnableElda(e.target.checked)}
                className="accent-[#003366] w-3.5 h-3.5"
              />
              <span>ELDA</span>
            </label>

            <label
              className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-md border cursor-pointer transition select-none ${
                enableRqi
                  ? 'bg-indigo-50 border-indigo-400 text-indigo-800 font-semibold'
                  : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
            >
              <input
                type="checkbox"
                checked={enableRqi}
                onChange={(e) => setEnableRqi(e.target.checked)}
                className="accent-indigo-600 w-3.5 h-3.5"
              />
              <span>RQI</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 font-medium">Sliding-Window:</span>
            {OVERLAP_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setOverlapMode(opt.id);
                  setSelectedBlock(null);
                }}
                className={`px-2 py-1 rounded-md border transition text-[11px] font-medium ${
                  overlapMode === opt.id
                    ? 'bg-[#003366] text-white border-[#003366]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {activeArtifact && !analysis && (() => {
        const activeDiag = diagnosticById.get(activeArtifact.id);
        const hasError = activeDiag ? isProblemStatus(activeDiag.status) : false;
        const isThisRunning = activeDiag?.status === 'analyzing';
        return (
          <div
            className={`bg-white rounded-xl border shadow-sm border-l-4 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${
              hasError ? 'border-rose-200 border-l-rose-600' : 'border-slate-200 border-l-[#0066B3]'
            }`}
            data-testid="artifact-pending-panel"
          >
            <div className="flex items-start space-x-3.5 min-w-0">
              <div
                className={`p-2.5 rounded-xl text-white shrink-0 ${
                  hasError ? 'bg-rose-600' : 'bg-[#0066B3]'
                }`}
              >
                {hasError ? (
                  <AlertTriangle className="w-5 h-5" />
                ) : isThisRunning ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Clock className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider ${
                      hasError ? 'text-rose-700' : 'text-[#0066B3]'
                    }`}
                  >
                    {hasError
                      ? activeDiag?.status === 'timeout'
                        ? 'Analyse-Timeout'
                        : 'Analyse fehlgeschlagen'
                      : isThisRunning
                      ? 'Analyse läuft im Worker …'
                      : 'Geladen – noch nicht analysiert'}
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {activeArtifact.corpusName}
                  </span>
                </div>
                <h2 className="text-base font-bold text-[#003366] truncate mt-0.5" title={activeArtifact.relativePath}>
                  {activeArtifact.name}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Pfad: <strong className="font-mono text-slate-700">{activeArtifact.relativePath}</strong> • Größe:{' '}
                  <strong className="text-slate-700">{formatByteSize(activeArtifact.sizeBytes)}</strong>
                </p>
                {hasError && activeDiag?.reason && (
                  <p className="text-xs text-rose-700 font-medium mt-1.5">{activeDiag.reason}</p>
                )}
                {!activeArtifact.fileRef && !hasError && (
                  <p className="text-xs text-amber-700 font-medium mt-1.5">
                    Aus einer gespeicherten Sitzung wiederhergestellt. Lade die Originaldatei neu, falls du eine neue Analyse starten möchtest.
                  </p>
                )}
              </div>
            </div>

            {activeArtifact.fileRef && (
              <button
                type="button"
                disabled={isLoadingFiles}
                onClick={() => void runAnalysisBatch([activeArtifact], 'Analyse (Einzeldatei)')}
                className="px-4 py-2 rounded-lg bg-[#003366] hover:bg-[#002244] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center space-x-2 shrink-0 transition"
              >
                {hasError ? <RotateCcw className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{hasError ? 'Erneut analysieren' : 'Dieses Artefakt analysieren'}</span>
              </button>
            )}
          </div>
        );
      })()}

      {analysis && activeArtifact && (
        <>
          {/* CSS selector 1: Active Artifact Panel + KPI Overview Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {/* Featured Currently Examined Artifact Card (main > div:nth-of-type(1) > div:nth-of-type(2) > div:nth-of-type(1)) */}
            <div
              className="col-span-2 sm:col-span-4 lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-[#003366] p-4 sm:p-5"
              data-testid="active-artifact-panel"
            >
              <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
                {/* Artifact Identity & Context */}
                <div className="flex items-start space-x-3.5 min-w-0">
                  <div className="p-2.5 rounded-xl bg-[#003366] text-white shrink-0">
                    <FileCode2 className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#0066B3]">
                        Aktuell untersuchtes Artefakt
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {activeArtifact.corpusName}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-[#003366]">
                        {analysis.elda.diagnostics.detectedFormat}
                      </span>
                      {analysis.isSampled && (
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200"
                          title="Bei großen Dateien wird eine geschichtete Stichprobe inklusive Header und Dateiende analysiert, damit der Browser flüssig bleibt."
                          data-testid="sampled-badge"
                        >
                          Stichprobe: {analysis.totalBlocks} von ~
                          {(analysis.estimatedFileBlocks || analysis.totalBlocks).toLocaleString('de-DE')} Blk.
                        </span>
                      )}
                    </div>
                    <h2
                      className="text-base sm:text-lg font-bold text-[#003366] truncate mt-0.5"
                      title={activeArtifact.relativePath}
                    >
                      {activeArtifact.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
                      <span>
                        Pfad: <strong className="text-slate-700 font-mono text-[11px]">{activeArtifact.relativePath}</strong>
                      </span>
                      <span>
                        Größe: <strong className="text-slate-700">{(analysis.fileSizeBytes / 1024).toFixed(1)} KB</strong> ({analysis.fileSizeBytes.toLocaleString('de-DE')} B)
                      </span>
                      <span>
                        Fenster: <strong className="text-slate-700">{selectedBlockSize} B</strong> / Schritt <strong className="text-slate-700">{stepSize} B</strong> ({overlapPct})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Combined Method Verdict & Actions */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 xl:shrink-0">
                  {methodComparison && (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 min-w-[310px]">
                      <div className="flex items-center justify-between gap-4 text-[11px] mb-1.5">
                        <span className="inline-flex items-center space-x-1 font-semibold text-[#003366] whitespace-nowrap">
                          <GitCompareArrows className="w-3.5 h-3.5 text-[#0066B3] shrink-0" />
                          <span>Methoden-Vergleich ({methodComparison.rows.length} aktiv)</span>
                        </span>
                        <span
                          className={`font-mono font-bold whitespace-nowrap ${
                            methodComparison.consensusPct >= 85
                              ? 'text-emerald-700'
                              : methodComparison.consensusPct >= 65
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {methodComparison.consensusPct.toFixed(0)}% Konsens
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {methodComparison.rows.map((row) => {
                          const isPrimary = row.modelId === selectedModel;
                          return (
                            <div key={row.modelId} className="grid grid-cols-[54px_1fr_64px] items-center gap-2.5 text-[11px]">
                              <span
                                className={`font-semibold truncate ${
                                  isPrimary ? 'text-[#003366]' : 'text-slate-600'
                                }`}
                                title={row.label}
                              >
                                {row.shortLabel}{isPrimary ? ' *' : ''}
                              </span>
                              <div className="h-2 bg-slate-200 rounded-full overflow-hidden flex">
                                <div
                                  className="bg-emerald-500 h-full"
                                  style={{ width: `${row.plaintextPct}%` }}
                                  title={`Klartext: ${row.plaintextPct.toFixed(1)}%`}
                                />
                                <div
                                  className="bg-amber-500 h-full"
                                  style={{ width: `${row.compressedPct}%` }}
                                  title={`Komprimiert: ${row.compressedPct.toFixed(1)}%`}
                                />
                                <div
                                  className="bg-rose-500 h-full"
                                  style={{ width: `${row.encryptedPct}%` }}
                                  title={`Verschlüsselt: ${row.encryptedPct.toFixed(1)}%`}
                                />
                              </div>
                              <span className="text-right font-mono text-[10px] text-slate-700 whitespace-nowrap">
                                {row.encryptedPct.toFixed(0)}% V
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-end gap-3 mt-1.5 pt-1 border-t border-slate-200/70 text-[10px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-xs bg-emerald-500" />
                          Klartext
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-xs bg-amber-500" />
                          Kompr.
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-xs bg-rose-500" />
                          Verschl.
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex sm:flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={downloadCSV}
                      className="px-3 py-1.5 bg-[#003366] hover:bg-[#002244] text-white rounded-lg text-xs font-medium flex items-center justify-center space-x-1.5 transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={downloadJSON}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium flex items-center justify-center space-x-1.5 transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>JSON</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-[#0066B3]">
              <div className="text-[10px] text-slate-500 font-medium uppercase">Blöcke</div>
              <div className="text-lg font-bold text-[#003366] mt-0.5">{analysis.totalBlocks}</div>
              <div className="text-[11px] text-slate-400">{analysis.blockSizeBytes} B / {stepSize} B</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-emerald-500">
              <div className="text-[10px] text-slate-500 font-medium uppercase">Klartext</div>
              <div className="text-lg font-bold text-emerald-600 mt-0.5">
                {analysis.plaintextPercentage.toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-400">{analysis.plaintextCount} Blk.</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-amber-500">
              <div className="text-[10px] text-slate-500 font-medium uppercase">Komprimiert</div>
              <div className="text-lg font-bold text-amber-600 mt-0.5">
                {analysis.compressedPercentage.toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-400">{analysis.compressedCount} Blk.</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-rose-500">
              <div className="text-[10px] text-slate-500 font-medium uppercase">Verschlüsselt</div>
              <div className="text-lg font-bold text-rose-600 mt-0.5">
                {analysis.encryptedPercentage.toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-400">{analysis.encryptedCount} Blk.</div>
            </div>

            <div className={`bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-indigo-500 ${enableRqi ? '' : 'opacity-45'}`}>
              <div className="text-[10px] text-slate-500 font-medium uppercase">Ø RQI</div>
              <div className="text-lg font-bold text-indigo-700 mt-0.5">
                {enableRqi ? analysis.averageRqi.toFixed(3) : '—'}
              </div>
              <div className="text-[11px] text-slate-400">{enableRqi ? '0.0 – 1.0' : 'deaktiviert'}</div>
            </div>

            <div className={`bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-[#003366] ${enableElda ? '' : 'opacity-45'}`}>
              <div className="text-[10px] text-slate-500 font-medium uppercase">ELDA Score</div>
              <div className="text-lg font-bold text-[#003366] mt-0.5">
                {enableElda ? analysis.elda.score.toFixed(1) : '—'}
              </div>
              <div className="text-[10px] font-semibold text-[#0066B3] truncate" title={analysis.elda.classification}>
                {enableElda ? analysis.elda.classification : 'deaktiviert'}
              </div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-[#3399FF]">
              <div className="text-[10px] text-slate-500 font-medium uppercase">Ø Rekompr.</div>
              <div className="text-lg font-bold text-[#0066B3] mt-0.5">
                {(analysis.averageRecompressionRatio * 100).toFixed(0)}%
              </div>
              <div className="text-[11px] text-slate-400">
                ASCII {(analysis.averageAsciiRatio * 100).toFixed(0)}%
              </div>
            </div>
          </div>

          {/* Interactive Chart Container */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-800 flex items-center space-x-2">
                  <Activity className="w-5 h-5 text-[#0066B3]" />
                  <span>Multivariater Profilverlauf über Datei-Offsets</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Sliding-Window-Trajektorie für <strong className="text-[#003366]">{activeArtifact.name}</strong> inkl. ASCII-Anteil, Rekompressionsquote, Monte-Carlo-π, Standardabweichung, MC-π/χ² und RQI
                </p>
              </div>

              {/* Metric Selector Toggle */}
              <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg text-[11px] font-medium">
                {(
                  [
                    { id: 'entropy', label: 'Entropie (H)' },
                    { id: 'chi2', label: 'Chi² (χ²)' },
                    { id: 'mean', label: 'Mittelwert (μ)' },
                    { id: 'serial', label: 'Autokorr (r1)' },
                    { id: 'ascii', label: 'ASCII-Anteil' },
                    { id: 'recomp', label: 'Rekompr.' },
                    { id: 'mcPi', label: 'MC-π' },
                    { id: 'stdDev', label: 'StdAbw (σ)' },
                    { id: 'mcPiChi2', label: 'MC-π / χ²' },
                    { id: 'rqi', label: 'RQI' },
                  ] as { id: ChartMetricKey; label: string }[]
                ).map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setActiveChartMetric(btn.id)}
                    className={`px-2 py-1 rounded-md transition whitespace-nowrap ${
                      activeChartMetric === btn.id
                        ? 'bg-[#003366] text-white shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Main Recharts Line Chart */}
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="offsetKb"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    label={{ value: 'Dateioffset (KB)', position: 'insideBottomRight', offset: -5, fontSize: 11, fill: '#64748b' }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    domain={
                      activeChartMetric === 'entropy'
                        ? [0, 8.2]
                        : activeChartMetric === 'mean'
                        ? [0, 255]
                        : activeChartMetric === 'serial'
                        ? [-0.5, 0.8]
                        : activeChartMetric === 'ascii'
                        ? [0, 100]
                        : activeChartMetric === 'rqi'
                        ? [0, 1]
                        : activeChartMetric === 'mcPi'
                        ? [2.0, 4.2]
                        : ['auto', 'auto']
                    }
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-lg shadow-xl text-xs space-y-1 border border-slate-700">
                            <div className="font-bold text-blue-300">
                              Block #{d.block} ({d.offsetKb} KB)
                            </div>
                            <div className="flex items-center space-x-2">
                              <span>Klasse:</span>
                              <span
                                className={`font-semibold px-1.5 py-0.2 rounded text-[10px] ${
                                  d.category === 'Klartext'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : d.category === 'Komprimiert'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-rose-500/20 text-rose-300'
                                }`}
                              >
                                {d.category} ({d.confidence}%)
                              </span>
                            </div>
                            <div>Entropie H: <span className="font-mono text-white">{d.entropy}</span> bit/B</div>
                            <div>Chi²: <span className="font-mono text-white">{d.chi2}</span> | MC-π/χ²: <span className="font-mono text-white">{d.mcPiChi2}</span></div>
                            <div>ASCII: <span className="font-mono text-white">{d.asciiPct}%</span> | Rekompr.: <span className="font-mono text-white">{d.recomp}%</span></div>
                            <div>MC-π: <span className="font-mono text-white">{d.mcPi}</span> | σ(Byte): <span className="font-mono text-white">{d.stdDev}</span></div>
                            <div className="text-indigo-300 font-bold">RQI: <span className="font-mono">{d.rqi}</span></div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Legend />

                  {activeChartMetric === 'entropy' && (
                    <>
                      <ReferenceLine y={7.90} stroke="#dc2626" strokeDasharray="4 4" label={{ value: 'AES Schwelle (7.90)', fill: '#dc2626', fontSize: 10 }} />
                      <Line type="monotone" dataKey="entropy" name="Shannon-Entropie (H)" stroke="#003366" strokeWidth={2.5} dot={{ r: 3, fill: '#0066B3' }} activeDot={{ r: 6 }} />
                    </>
                  )}
                  {activeChartMetric === 'chi2' && (
                    <>
                      <ReferenceLine y={310.46} stroke="#2563eb" strokeDasharray="4 4" label={{ value: 'p=0.01 (310.5)', fill: '#2563eb', fontSize: 10 }} />
                      <Line type="monotone" dataKey="chi2" name="Chi-Quadrat (χ²)" stroke="#0066B3" strokeWidth={2} dot={{ r: 2 }} />
                    </>
                  )}
                  {activeChartMetric === 'mean' && (
                    <>
                      <ReferenceLine y={127.5} stroke="#059669" strokeDasharray="4 4" label={{ value: 'Idealwert (127.5)', fill: '#059669', fontSize: 10 }} />
                      <Line type="monotone" dataKey="meanByte" name="Mittelwert (μ)" stroke="#059669" strokeWidth={2} />
                    </>
                  )}
                  {activeChartMetric === 'serial' && (
                    <>
                      <ReferenceLine y={0.0} stroke="#64748b" strokeDasharray="2 2" label={{ value: 'Unkorreliert (0.0)', fill: '#64748b', fontSize: 10 }} />
                      <Line type="monotone" dataKey="serialCorrelation" name="Serienkorrelation (r1)" stroke="#d97706" strokeWidth={2} />
                    </>
                  )}
                  {activeChartMetric === 'ascii' && (
                    <Line type="monotone" dataKey="asciiPct" name="ASCII-Anteil (%)" stroke="#059669" strokeWidth={2.2} dot={{ r: 2.5 }} />
                  )}
                  {activeChartMetric === 'recomp' && (
                    <>
                      <ReferenceLine y={95} stroke="#dc2626" strokeDasharray="4 4" label={{ value: 'ELDA Veto-Ref. (95%)', fill: '#dc2626', fontSize: 10 }} />
                      <Line type="monotone" dataKey="recomp" name="Rekompressionsquote (%)" stroke="#0066B3" strokeWidth={2.2} dot={{ r: 2.5 }} />
                    </>
                  )}
                  {activeChartMetric === 'mcPi' && (
                    <>
                      <ReferenceLine y={Math.PI} stroke="#059669" strokeDasharray="4 4" label={{ value: 'π = 3.1416', fill: '#059669', fontSize: 10 }} />
                      <Line type="monotone" dataKey="mcPi" name="Monte-Carlo-π" stroke="#7c3aed" strokeWidth={2.2} dot={{ r: 2.5 }} />
                    </>
                  )}
                  {activeChartMetric === 'stdDev' && (
                    <>
                      <ReferenceLine y={73.9} stroke="#0066B3" strokeDasharray="4 4" label={{ value: 'Gleichverteilung (73.9)', fill: '#0066B3', fontSize: 10 }} />
                      <Line type="monotone" dataKey="stdDev" name="Standardabweichung Bytewerte (σ)" stroke="#0f766e" strokeWidth={2.2} dot={{ r: 2.5 }} />
                    </>
                  )}
                  {activeChartMetric === 'mcPiChi2' && (
                    <Line type="monotone" dataKey="mcPiChi2" name="MC-π / χ²" stroke="#be123c" strokeWidth={2.2} dot={{ r: 2.5 }} />
                  )}
                  {activeChartMetric === 'rqi' && (
                    <>
                      <ReferenceLine y={0.8} stroke="#dc2626" strokeDasharray="4 4" label={{ value: 'Hoher Zufallsindex (0.80)', fill: '#dc2626', fontSize: 10 }} />
                      <Line type="monotone" dataKey="rqi" name="RQI (0.5·D_χ² + 0.3·D_π + 0.2·D_rek)" stroke="#4f46e5" strokeWidth={2.5} dot={{ r: 3 }} />
                    </>
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* ELDA File-Level Score Card */}
          {enableElda && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="flex items-start space-x-3">
                  <div className={`p-2.5 rounded-xl ${analysis.elda.score >= 50 ? 'bg-rose-100 text-rose-700' : 'bg-[#003366]/10 text-[#003366]'}`}>
                    {analysis.elda.score >= 50 ? <ShieldAlert className="w-6 h-6" /> : <ShieldCheck className="w-6 h-6" />}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-[#003366]">
                        ELDA-Gesamtbewertung: {analysis.elda.score.toFixed(1)} / 100
                      </h3>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide ${getEldaBadgeClass(analysis.elda.classification)}`}>
                        {analysis.elda.classification}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium">
                        {analysis.elda.usesMarkov ? 'mit Markov H₁ (≥ 32 KiB)' : 'ohne Markov (< 32 KiB)'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Format: <strong className="text-slate-700">{analysis.elda.diagnostics.detectedFormat}</strong> •{' '}
                      Gewichtete Summe S = <span className="font-mono font-semibold text-slate-700">{analysis.elda.weightedSumS.toFixed(4)}</span> •{' '}
                      Rumpf-Rekompr.: <span className="font-mono font-semibold text-slate-700">{(analysis.elda.diagnostics.ratioBody * 100).toFixed(1)}%</span>
                      {analysis.elda.diagnostics.markovH1 !== null && (
                        <>
                          {' '}• Markov H₁: <span className="font-mono font-semibold text-slate-700">{analysis.elda.diagnostics.markovH1.toFixed(3)} bit/B</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEldaDetails((s) => !s)}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition self-start md:self-center"
                >
                  {showEldaDetails ? 'ELDA-Details ausblenden' : 'Teil-Scores & Faktoren anzeigen'}
                </button>
              </div>

              {showEldaDetails && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-3 border-t border-slate-100 text-xs">
                  <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {[
                      { key: 's_entropy', label: 's_entropy', val: analysis.elda.subScores.s_entropy, w: analysis.elda.weights.s_entropy },
                      { key: 's_windows', label: 's_windows (4 KiB)', val: analysis.elda.subScores.s_windows, w: analysis.elda.weights.s_windows },
                      { key: 's_incompressible', label: 's_incompressible', val: analysis.elda.subScores.s_incompressible, w: analysis.elda.weights.s_incompressible },
                      { key: 's_block', label: 's_block (256 B)', val: analysis.elda.subScores.s_block, w: analysis.elda.weights.s_block },
                      { key: 's_markov', label: 's_markov (H₁)', val: analysis.elda.subScores.s_markov, w: analysis.elda.weights.s_markov },
                      { key: 's_body', label: 's_body (Gefälle)', val: analysis.elda.subScores.s_body, w: analysis.elda.weights.s_body },
                      { key: 's_structure', label: 's_structure', val: analysis.elda.subScores.s_structure, w: analysis.elda.weights.s_structure },
                      { key: 's_coherence', label: 's_coherence', val: analysis.elda.subScores.s_coherence, w: analysis.elda.weights.s_coherence },
                      { key: 's_partial', label: 's_partial', val: analysis.elda.subScores.s_partial, w: analysis.elda.weights.s_partial },
                    ].map((item) => (
                      <div key={item.key} className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                        <div className="flex justify-between text-[11px] font-semibold text-slate-700">
                          <span>{item.label}</span>
                          <span className="text-slate-400">w={item.w.toFixed(2)}</span>
                        </div>
                        <div className="font-mono text-sm font-bold text-[#003366] mt-0.5">
                          {item.val === null ? '—' : item.val.toFixed(3)}
                        </div>
                        {item.val !== null && (
                          <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden mt-1.5">
                            <div
                              className="h-full bg-[#0066B3] rounded-full"
                              style={{ width: `${Math.min(100, item.val * 100)}%` }}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                    <div className="font-bold text-[#003366] mb-1">Korrektur- & Veto-Faktoren</div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">v_comp (Kompr.-Veto):</span>
                      <span className="font-mono font-semibold">
                        {analysis.elda.factors.v_comp.toFixed(3)}{analysis.elda.factors.v_comp_relaxed ? ' (gelockert)' : ''}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">f_partial (Partial-Floor):</span>
                      <span className="font-mono font-semibold">{analysis.elda.factors.f_partial.toFixed(3)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">p_perm (Permutation):</span>
                      <span className="font-mono font-semibold">{analysis.elda.factors.p_perm.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">b (Endungs-Bonus):</span>
                      <span className="font-mono font-semibold">+{analysis.elda.factors.b.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">f_fmt (Formatkontext):</span>
                      <span className="font-mono font-semibold">{analysis.elda.factors.f_fmt.toFixed(2)}</span>
                    </div>
                    <div className="pt-2 mt-2 border-t border-slate-200 space-y-1 text-[11px] text-slate-500">
                      <div>4-KiB-Anteil ≥ 7.5: <span className="font-mono text-slate-700">{(analysis.elda.diagnostics.share4KiBGe75 * 100).toFixed(1)}%</span></div>
                      <div>|Gap_body-header|: <span className="font-mono text-slate-700">{Math.abs(analysis.elda.diagnostics.gapBodyHeader).toFixed(2)} bit/B</span></div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Ransomware Danger Alert */}
          {analysis.threatLevel === 'HIGH' && (
            <div className="bg-rose-50 border-l-4 border-rose-600 p-4 rounded-xl flex items-start space-x-3 text-rose-900 shadow-sm">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-bold text-sm">Akute Ransomware-Warnung (Bedrohungslevel: HOCH)</h4>
                <p className="text-xs text-rose-700 mt-1">
                  {analysis.encryptedPercentage.toFixed(1)}% der Datenblöcke weisen eine maximale Shannon-Entropie (H ≥ 7.90),
                  einen Chi-Quadrat-Wert im Gleichverteilungsintervall (χ² ≤ 310.5) und Autokorrelation r1 ≈ 0.0 auf.
                  {enableElda && ` ELDA-Score: ${analysis.elda.score.toFixed(1)} (${analysis.elda.classification}).`}
                </p>
              </div>
            </div>
          )}

          {/* Block Inspector & Detailed Table */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Table column */}
            <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-800">Fragment-Inspektions-Tabelle</h3>
                  <p className="text-xs text-slate-500">
                    Klicke auf eine Zeile für alle multivariaten Kennzahlen{enableRqi ? ' & RQI-Komponenten' : ''}{' '}
                    {enabledClassifiers.length > 1 && '(K = Klartext, Z = Komprimiert, V = Verschlüsselt)'}
                  </p>
                </div>

                <div className="flex items-center space-x-2">
                  <div className="flex items-center space-x-1 bg-slate-100 px-2 py-1 rounded-lg text-xs">
                    <Filter className="w-3.5 h-3.5 text-slate-500" />
                    <select
                      aria-label="Blöcke nach Klasse filtern"
                      value={filterCategory}
                      onChange={(e) => setFilterCategory(e.target.value)}
                      className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none"
                    >
                      <option value="ALL">Alle Klassen</option>
                      <option value="PLAINTEXT">Nur Klartext</option>
                      <option value="COMPRESSED">Nur Komprimiert</option>
                      <option value="ENCRYPTED">Nur Verschlüsselt</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={downloadCSV}
                    className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium flex items-center space-x-1 transition"
                    title="CSV Export"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">CSV</span>
                  </button>

                  <button
                    type="button"
                    onClick={downloadJSON}
                    className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium flex items-center space-x-1 transition"
                    title="JSON Export"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">JSON</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto max-h-80 border border-slate-100 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-semibold sticky top-0 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-2">#</th>
                      <th className="py-2.5 px-2">Offset</th>
                      <th className="py-2.5 px-2">Klasse</th>
                      {enabledClassifiers.length > 1 && (
                        <th className="py-2.5 px-2 text-center">Vergleich</th>
                      )}
                      <th className="py-2.5 px-2 text-right">H</th>
                      <th className="py-2.5 px-2 text-right">χ²</th>
                      <th className="py-2.5 px-2 text-right">ASCII</th>
                      <th className="py-2.5 px-2 text-right">Rekompr.</th>
                      <th className="py-2.5 px-2 text-right">MC-π</th>
                      {enableRqi && <th className="py-2.5 px-2 text-right">RQI</th>}
                      <th className="py-2.5 px-2 text-center">Alert</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {filteredResults.map((r) => {
                      const isSelected = selectedBlock?.metrics.blockIndex === r.metrics.blockIndex;
                      const decisions = methodComparison?.perBlockDecisions[r.metrics.blockIndex];
                      const isDivergent =
                        decisions && new Set(Object.values(decisions)).size > 1;
                      return (
                        <tr
                          key={r.metrics.blockIndex}
                          onClick={() => setSelectedBlock(r)}
                          className={`cursor-pointer transition hover:bg-blue-50/50 ${
                            isSelected ? 'bg-blue-100/70 font-semibold' : ''
                          }`}
                        >
                          <td className="py-2 px-2 text-slate-500">{r.metrics.blockIndex}</td>
                          <td className="py-2 px-2 text-slate-700 font-sans whitespace-nowrap">
                            0x{r.metrics.offsetStart.toString(16).padStart(4, '0')}
                          </td>
                          <td className="py-2 px-2 font-sans">
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                                r.category === 'PLAINTEXT'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : r.category === 'COMPRESSED'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {r.categoryName}
                            </span>
                          </td>
                          {enabledClassifiers.length > 1 && (
                            <td className="py-2 px-2 text-center font-sans whitespace-nowrap">
                              <div className="inline-flex items-center gap-0.5">
                                {enabledClassifiers.map((mId) => {
                                  const cat = decisions?.[mId] || r.category;
                                  const badge = CATEGORY_BADGE_SHORT[cat];
                                  return (
                                    <span
                                      key={mId}
                                      title={`${MODEL_META[mId].label}: ${cat}`}
                                      className={`px-1 py-0 text-[9px] font-bold rounded border ${badge.cls}`}
                                    >
                                      {badge.text}
                                    </span>
                                  );
                                })}
                                {!isDivergent && (
                                  <CheckCircle2 className="w-3 h-3 text-emerald-500 ml-0.5" aria-label="Konsens" />
                                )}
                              </div>
                            </td>
                          )}
                          <td className="py-2 px-2 text-right font-bold text-slate-900">{r.metrics.entropy.toFixed(3)}</td>
                          <td className="py-2 px-2 text-right text-slate-700">{r.metrics.chi2.toFixed(0)}</td>
                          <td className="py-2 px-2 text-right text-slate-700">{(r.metrics.asciiRatio * 100).toFixed(0)}%</td>
                          <td className="py-2 px-2 text-right text-slate-700">{(r.metrics.recompressionRatio * 100).toFixed(0)}%</td>
                          <td className="py-2 px-2 text-right text-slate-700">{r.metrics.monteCarloPi.toFixed(3)}</td>
                          {enableRqi && (
                            <td className="py-2 px-2 text-right font-bold text-indigo-700">{r.metrics.rqiScore.toFixed(3)}</td>
                          )}
                          <td className="py-2 px-2 text-center font-sans">
                            {r.isRansomwareSuspect ? (
                              <span className="px-1.5 py-0.5 bg-rose-600 text-white text-[9px] font-bold rounded">
                                ALERT
                              </span>
                            ) : (
                              <span className="text-slate-300 text-[11px]">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Single Block Deep-Dive Inspector */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-800 flex items-center space-x-2">
                <BarChart3 className="w-4 h-4 text-[#0066B3]" />
                <span>
                  {selectedBlock ? `Detail-Analyse: Block #${selectedBlock.metrics.blockIndex}` : 'Block-Detailansicht'}
                </span>
              </h3>

              {selectedBlock ? (
                <div className="space-y-3 text-xs">
                  <div className="p-3 bg-slate-50 rounded-lg space-y-1.5 border border-slate-200">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Klassifikation:</span>
                      <span className="font-bold text-slate-900">{selectedBlock.categoryName} ({(selectedBlock.confidence * 100).toFixed(1)}%)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Shannon-Entropie (H):</span>
                      <span className="font-mono font-bold">{selectedBlock.metrics.entropy.toFixed(4)} / 8.0</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Chi-Quadrat (χ²):</span>
                      <span className="font-mono">{selectedBlock.metrics.chi2.toFixed(2)} (df=255)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Mittelwert (μ):</span>
                      <span className="font-mono">{selectedBlock.metrics.meanByte.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Serienkorrelation (r1):</span>
                      <span className="font-mono">{selectedBlock.metrics.serialCorrelation.toFixed(4)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">ASCII-Anteil:</span>
                      <span className="font-mono">{(selectedBlock.metrics.asciiRatio * 100).toFixed(1)}%</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Rekompressionsquote:</span>
                      <span className="font-mono">{(selectedBlock.metrics.recompressionRatio * 100).toFixed(1)}%</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Monte-Carlo-π:</span>
                      <span className="font-mono">{selectedBlock.metrics.monteCarloPi.toFixed(4)} ({selectedBlock.metrics.monteCarloError.toFixed(2)}% Err)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Standardabweichung (σ):</span>
                      <span className="font-mono">{selectedBlock.metrics.byteStdDev.toFixed(2)} (Bytewert)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">MC-π / χ²:</span>
                      <span className="font-mono">{selectedBlock.metrics.mcPiOverChi2.toFixed(6)}</span>
                    </div>
                  </div>

                  {enableRqi && (
                    <div className="p-3 bg-indigo-50/70 rounded-lg border border-indigo-200 space-y-1.5">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-indigo-900">RQI-Score:</span>
                        <span className="font-mono font-bold text-indigo-700 text-sm">
                          {selectedBlock.metrics.rqiScore.toFixed(4)}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-indigo-800">
                        0.5·D_χ² ({selectedBlock.metrics.rqiDChi2.toFixed(3)}) + 0.3·D_π ({selectedBlock.metrics.rqiDPi.toFixed(3)}) + 0.2·D_rek ({selectedBlock.metrics.rqiDRek.toFixed(3)})
                      </div>
                    </div>
                  )}

                  <div>
                    <h4 className="font-semibold text-slate-700 mb-1.5">Klassen-Wahrscheinlichkeitsverteilung</h4>
                    <div className="space-y-1.5">
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                          <span>Klartext</span>
                          <span>{(selectedBlock.probabilities.plaintext * 100).toFixed(1)}%</span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${selectedBlock.probabilities.plaintext * 100}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                          <span>Komprimiert (DEFLATE/ZIP)</span>
                          <span>{(selectedBlock.probabilities.compressed * 100).toFixed(1)}%</span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-amber-500 rounded-full" style={{ width: `${selectedBlock.probabilities.compressed * 100}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                          <span>Verschlüsselt (AES / Random)</span>
                          <span>{(selectedBlock.probabilities.encrypted * 100).toFixed(1)}%</span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-rose-500 rounded-full" style={{ width: `${selectedBlock.probabilities.encrypted * 100}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-10 text-slate-400">
                  <Layers className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-xs">Wähle einen Block in der Tabelle aus, um alle Metriken, RQI-Komponenten und Wahrscheinlichkeiten anzuzeigen.</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
