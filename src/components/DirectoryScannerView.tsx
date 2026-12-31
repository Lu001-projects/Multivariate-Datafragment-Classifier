import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  FolderSearch,
  FolderOpen,
  Download,
  CheckCircle,
  AlertTriangle,
  FileText,
  Upload,
  Loader2,
  Play,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend } from 'recharts';
import { EldaClassification } from '../types';
import {
  LoadProgressState,
  computeLoadPercent,
  createIdleProgress,
  yieldToUI,
} from '../utils/loadProgress';
import { LoadProgressPanel } from './LoadProgressPanel';
import { FileDiagnosticsPanel } from './FileDiagnosticsPanel';
import { CorpusStorageBar } from './CorpusStorageBar';
import { SavedWorkspaceSnapshot } from '../utils/workspaceStorage';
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
  probeFileReadable,
  upsertDiagnostics,
} from '../utils/fileStatusLog';

type ScannerSortField =
  | 'fileName'
  | 'sizeKb'
  | 'avgEntropy'
  | 'avgAsciiPct'
  | 'avgRecompPct'
  | 'avgRqi'
  | 'eldaScore'
  | 'eldaClass';

const DE_COLLATOR = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

interface LoadedScanFile {
  id: string;
  file: File;
  relativePath: string;
  sizeBytes: number;
}

interface BatchItemResult {
  id?: string;
  fileName: string;
  sizeKb: number;
  totalBlocks: number;
  isSampled?: boolean;
  estimatedFileBlocks?: number;
  plainPct: number;
  compPct: number;
  encPct: number;
  avgEntropy: number;
  avgAsciiPct: number;
  avgRecompPct: number;
  avgRqi: number;
  eldaScore: number;
  eldaClass: EldaClassification;
  threatLevel: 'LOW' | 'MEDIUM' | 'HIGH';
}

export const DirectoryScannerView: React.FC<{ isActive?: boolean }> = ({ isActive = true }) => {
  const [items, setItems] = useState<BatchItemResult[]>([
    {
      fileName: 'system_auth_audit.log',
      sizeKb: 45.2,
      totalBlocks: 23,
      plainPct: 95.7,
      compPct: 4.3,
      encPct: 0.0,
      avgEntropy: 4.62,
      avgAsciiPct: 98.1,
      avgRecompPct: 24.5,
      avgRqi: 0.042,
      eldaScore: 8.4,
      eldaClass: 'unauffällig',
      threatLevel: 'LOW',
    },
    {
      fileName: 'database_backup_2026.zip',
      sizeKb: 128.0,
      totalBlocks: 64,
      plainPct: 3.1,
      compPct: 93.8,
      encPct: 3.1,
      avgEntropy: 7.41,
      avgAsciiPct: 37.4,
      avgRecompPct: 99.1,
      avgRqi: 0.584,
      eldaScore: 22.8,
      eldaClass: 'formatbedingt unauffällig',
      threatLevel: 'LOW',
    },
    {
      fileName: 'financial_records.xlsx.locked',
      sizeKb: 84.5,
      totalBlocks: 42,
      plainPct: 0.0,
      compPct: 4.8,
      encPct: 95.2,
      avgEntropy: 7.94,
      avgAsciiPct: 38.2,
      avgRecompPct: 100.2,
      avgRqi: 0.948,
      eldaScore: 91.2,
      eldaClass: 'stark verdächtig',
      threatLevel: 'HIGH',
    },
    {
      fileName: 'customer_contracts_dump.bin',
      sizeKb: 64.0,
      totalBlocks: 32,
      plainPct: 15.6,
      compPct: 9.4,
      encPct: 75.0,
      avgEntropy: 7.82,
      avgAsciiPct: 42.6,
      avgRecompPct: 97.4,
      avgRqi: 0.812,
      eldaScore: 76.5,
      eldaClass: 'stark verdächtig',
      threatLevel: 'HIGH',
    },
    {
      fileName: 'firmware_update_v4.2.img',
      sizeKb: 210.0,
      totalBlocks: 105,
      plainPct: 8.5,
      compPct: 68.6,
      encPct: 22.9,
      avgEntropy: 7.15,
      avgAsciiPct: 45.1,
      avgRecompPct: 89.2,
      avgRqi: 0.511,
      eldaScore: 54.3,
      eldaClass: 'verdächtig',
      threatLevel: 'MEDIUM',
    },
  ]);

  const [loadedFiles, setLoadedFiles] = useState<LoadedScanFile[]>([]);
  const [diagnostics, setDiagnostics] = useState<FileDiagnosticEntry[]>([]);
  const [sortField, setSortField] = useState<ScannerSortField>('eldaScore');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loadProgress, setLoadProgress] = useState<LoadProgressState>(() => createIdleProgress());
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const cancelScanRef = useRef<boolean>(false);
  const workerClientRef = useRef<WorkerAnalyzerClient | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const isScanning = loadProgress.phase === 'reading' || loadProgress.phase === 'analyzing';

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

  const analyzedIds = useMemo(
    () => new Set(items.filter((i) => i.id).map((i) => i.id as string)),
    [items]
  );

  const pendingFiles = useMemo(
    () => loadedFiles.filter((f) => !analyzedIds.has(f.id)),
    [loadedFiles, analyzedIds]
  );

  const failedFileIds = useMemo(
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

  // Step 1: Load & probe readability only (NO analysis yet)
  const loadFileEntries = async (
    rawEntries: DroppedFileEntry[],
    sourceLabel: 'Dateien' | 'Korpus'
  ) => {
    if (!rawEntries || rawEntries.length === 0) return;

    cancelScanRef.current = false;
    const startTime = performance.now();
    const totalRaw = rawEntries.length;
    const totalBytes = rawEntries.reduce((sum, e) => sum + e.file.size, 0);
    let processedBytes = 0;
    let failedFiles = 0;
    let skippedEmptyFiles = 0;
    const nextLoaded: LoadedScanFile[] = [];
    const newDiag: FileDiagnosticEntry[] = [];
    const stamp = Date.now();
    let lastYieldAt = performance.now();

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
      if (cancelScanRef.current) {
        setLoadedFiles(nextLoaded);
        setDiagnostics(newDiag);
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
          message: `Laden nach ${i} von ${totalRaw} Dateien abgebrochen. ${nextLoaded.length} Dateien bereit.`,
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

      const id = `scan-${stamp}-${i}-${relativePath}`;
      const baseDiag = {
        key: id,
        fileName: file.name,
        relativePath,
        sizeBytes: file.size,
        extension: getFileExtension(file.name),
        phase: 'load' as const,
        updatedAt: Date.now(),
      };

      if (file.size === 0) {
        skippedEmptyFiles += 1;
        newDiag.push({
          ...baseDiag,
          status: 'skipped_empty',
          reason: 'Datei ist leer (0 Bytes)',
        });
        continue;
      }

      const probeStart = performance.now();
      try {
        await probeFileReadable(file, 5000, relativePath);
        nextLoaded.push({ id, file, relativePath, sizeBytes: file.size });
        newDiag.push({
          ...baseDiag,
          status: 'loaded',
          durationMs: performance.now() - probeStart,
        });
      } catch (err) {
        failedFiles += 1;
        newDiag.push({
          ...baseDiag,
          status: 'load_error',
          durationMs: performance.now() - probeStart,
          reason: classifyFileError(err),
        });
      }

      processedBytes += file.size;
    }

    setLoadedFiles(nextLoaded);
    setDiagnostics(newDiag);

    if (nextLoaded.length === 0) {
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

    // Clear old demo items once new real files are staged so triage results stay unambiguous
    setItems([]);
    const issues = [
      failedFiles > 0 ? `${failedFiles} Ladefehler` : null,
      skippedEmptyFiles > 0 ? `${skippedEmptyFiles} leer` : null,
    ].filter(Boolean);

    setLoadProgress({
      phase: 'done',
      sourceLabel,
      currentFileName: '',
      processedFiles: nextLoaded.length,
      totalFiles: totalRaw,
      processedBytes: totalBytes,
      totalBytes,
      percent: 100,
      failedFiles,
      skippedEmptyFiles,
      durationMs: performance.now() - startTime,
      message: `${nextLoaded.length} Dateien bereit${issues.length ? ` (${issues.join(', ')})` : ''} – klicke auf „Analyse starten“, um den Worker-Scan auszuführen.`,
    });
  };

  // Step 2: Run analysis in dedicated Web Worker with hard 10s per-file timeout
  const runAnalysisBatch = async (
    targets: LoadedScanFile[],
    sourceLabel: string = 'Analyse',
    isRetry: boolean = false
  ) => {
    if (targets.length === 0) return;

    cancelScanRef.current = false;
    const startTime = performance.now();
    const totalFiles = targets.length;
    const totalBytes = targets.reduce((sum, f) => sum + f.sizeBytes, 0);
    let processedBytes = 0;
    let failedFiles = 0;
    let succeededFiles = 0;
    const batchMaxBlocks = totalFiles > 50 ? 48 : totalFiles > 5 ? 128 : 512;
    const client = getWorkerClient();

    if (!isRetry && analyzedIds.size === 0) {
      setItems([]);
    }

    setLoadProgress({
      phase: 'analyzing',
      sourceLabel,
      currentFileName: targets[0].relativePath,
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

    for (let i = 0; i < targets.length; i++) {
      if (cancelScanRef.current) {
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
          message: `Scan nach ${i} von ${totalFiles} Dateien abgebrochen. ${succeededFiles} Ergebnisse wurden übernommen.`,
        });
        return;
      }

      const target = targets[i];
      setLoadProgress({
        phase: 'analyzing',
        sourceLabel,
        currentFileName: target.relativePath,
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
        key: target.id,
        fileName: target.file.name,
        relativePath: target.relativePath,
        sizeBytes: target.sizeBytes,
        extension: getFileExtension(target.file.name),
        phase: 'analyze' as const,
      };
      setDiagnostics((prev) =>
        upsertDiagnostics(prev, [{ ...baseDiag, status: 'analyzing', updatedAt: Date.now() }])
      );
      await yieldToUI();

      const itemStart = performance.now();
      try {
        const sample = await readFileSample(target.file, 2048, 2048, target.relativePath);
        if (cancelScanRef.current) {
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
        const res = await client.analyze({
          buffer: sample.buffer,
          fileName: target.file.name,
          blockSize: 2048,
          stepSize: 2048,
          modelType: 'random_forest',
          relativePath: target.relativePath,
          options: {
            originalFileSize: sample.originalSize,
            forceSampled: sample.isSampled,
            estimatedFileBlocks: sample.estimatedTotalBlocks,
            maxBlocks: batchMaxBlocks,
          },
          timeoutMs: DEFAULT_ANALYSIS_TIMEOUT_MS,
        });

        const durationMs = performance.now() - itemStart;
        const resultItem: BatchItemResult = {
          id: target.id,
          fileName: target.relativePath,
          sizeKb: Number((res.fileSizeBytes / 1024).toFixed(1)),
          totalBlocks: res.totalBlocks,
          isSampled: res.isSampled,
          estimatedFileBlocks: res.estimatedFileBlocks,
          plainPct: Number(res.plaintextPercentage.toFixed(1)),
          compPct: Number(res.compressedPercentage.toFixed(1)),
          encPct: Number(res.encryptedPercentage.toFixed(1)),
          avgEntropy: Number(res.averageEntropy.toFixed(2)),
          avgAsciiPct: Number((res.averageAsciiRatio * 100).toFixed(1)),
          avgRecompPct: Number((res.averageRecompressionRatio * 100).toFixed(1)),
          avgRqi: Number(res.averageRqi.toFixed(3)),
          eldaScore: Number(res.elda.score.toFixed(1)),
          eldaClass: res.elda.classification,
          threatLevel: res.threatLevel,
        };
        setItems((prev) => {
          const without = prev.filter((p) => p.id !== target.id);
          return [...without, resultItem];
        });
        setDiagnostics((prev) =>
          upsertDiagnostics(prev, [
            {
              ...baseDiag,
              status: 'analyzed',
              durationMs,
              eldaScore: res.elda.score,
              isSampled: res.isSampled,
              updatedAt: Date.now(),
            },
          ])
        );
        succeededFiles += 1;
      } catch (err) {
        const durationMs = performance.now() - itemStart;
        if (err instanceof AnalysisAbortedError || cancelScanRef.current) {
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
            message: `Scan nach ${i} von ${totalFiles} Dateien abgebrochen. ${succeededFiles} Ergebnisse wurden übernommen.`,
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

      processedBytes += target.sizeBytes;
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

  const handleBatchUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    sourceLabel: 'Dateien' | 'Korpus'
  ) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const entries: DroppedFileEntry[] = Array.from<File>(files).map((file) => ({
        file,
        relativePath:
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      }));
      void loadFileEntries(entries, sourceLabel);
    }
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isScanning && !isDragOver) {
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
    if (isScanning) return;
    void (async () => {
      const { entries, sourceType } = await extractDroppedFiles(e.dataTransfer);
      if (entries.length > 0) {
        await loadFileEntries(entries, sourceType === 'corpus' ? 'Korpus' : 'Dateien');
      }
    })();
  };

  const handleSimulateSOCBatch = () => {
    setLoadProgress({
      phase: 'analyzing',
      sourceLabel: 'SOC-Szenario',
      currentFileName: 'Lade 4 Beispiel-Dateien …',
      processedFiles: 2,
      totalFiles: 4,
      processedBytes: 130000,
      totalBytes: 260000,
      percent: 60,
      failedFiles: 0,
      skippedEmptyFiles: 0,
      durationMs: 0,
    });
    setTimeout(() => {
      const demoBatch: BatchItemResult[] = [
        {
          fileName: 'corp_shares_report.pdf',
          sizeKb: 54.0,
          totalBlocks: 27,
          plainPct: 22.2,
          compPct: 77.8,
          encPct: 0.0,
          avgEntropy: 6.95,
          avgAsciiPct: 52.3,
          avgRecompPct: 91.4,
          avgRqi: 0.432,
          eldaScore: 18.6,
          eldaClass: 'formatbedingt unauffällig',
          threatLevel: 'LOW',
        },
        {
          fileName: 'user_credentials_shadow.bak.enc',
          sizeKb: 92.0,
          totalBlocks: 46,
          plainPct: 0.0,
          compPct: 0.0,
          encPct: 100.0,
          avgEntropy: 7.97,
          avgAsciiPct: 37.9,
          avgRecompPct: 100.1,
          avgRqi: 0.962,
          eldaScore: 96.4,
          eldaClass: 'stark verdächtig',
          threatLevel: 'HIGH',
        },
        {
          fileName: 'vpn_gateway_syslog.txt',
          sizeKb: 38.5,
          totalBlocks: 19,
          plainPct: 100.0,
          compPct: 0.0,
          encPct: 0.0,
          avgEntropy: 4.41,
          avgAsciiPct: 99.4,
          avgRecompPct: 18.2,
          avgRqi: 0.025,
          eldaScore: 5.2,
          eldaClass: 'unauffällig',
          threatLevel: 'LOW',
        },
        {
          fileName: 'payload_dropper_ransomware.bin',
          sizeKb: 76.0,
          totalBlocks: 38,
          plainPct: 2.6,
          compPct: 10.5,
          encPct: 86.9,
          avgEntropy: 7.89,
          avgAsciiPct: 39.0,
          avgRecompPct: 99.8,
          avgRqi: 0.894,
          eldaScore: 87.3,
          eldaClass: 'stark verdächtig',
          threatLevel: 'HIGH',
        },
      ];
      setLoadedFiles([]);
      setDiagnostics([]);
      setItems(demoBatch);
      setLoadProgress({
        phase: 'done',
        sourceLabel: 'SOC-Szenario',
        currentFileName: '',
        processedFiles: demoBatch.length,
        totalFiles: demoBatch.length,
        processedBytes: 266752,
        totalBytes: 266752,
        percent: 100,
        failedFiles: 0,
        skippedEmptyFiles: 0,
        durationMs: 400,
      });
    }, 400);
  };

  const highThreatCount = items.filter((i) => i.threatLevel === 'HIGH').length;
  const mediumThreatCount = items.filter((i) => i.threatLevel === 'MEDIUM').length;
  const lowThreatCount = items.filter((i) => i.threatLevel === 'LOW').length;

  const pieData = [
    { name: 'Kritisch / Ransomware', value: highThreatCount, color: '#dc2626' },
    { name: 'Mittleres Risiko', value: mediumThreatCount, color: '#f59e0b' },
    { name: 'Unbedenklich', value: lowThreatCount, color: '#10b981' },
  ];

  const exportSOCCSV = () => {
    const headers = [
      'Dateiname',
      'Größe_KB',
      'Blöcke',
      'Klartext_Pct',
      'Komprimiert_Pct',
      'Verschlüsselt_Pct',
      'Avg_Entropie',
      'Avg_ASCII_Pct',
      'Avg_Rekompr_Pct',
      'Avg_RQI',
      'ELDA_Score',
      'ELDA_Klasse',
      'Bedrohung',
    ];
    const rows = items.map((i) => [
      `"${i.fileName}"`,
      i.sizeKb,
      i.totalBlocks,
      i.plainPct,
      i.compPct,
      i.encPct,
      i.avgEntropy,
      i.avgAsciiPct,
      i.avgRecompPct,
      i.avgRqi,
      i.eldaScore,
      `"${i.eldaClass}"`,
      i.threatLevel,
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', 'soc_incident_batch_triage.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Top Controls */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`bg-white rounded-xl shadow-sm p-5 space-y-4 transition ${
          isDragOver
            ? 'border-2 border-[#0066B3] bg-blue-50/40 ring-2 ring-[#3399FF]/30'
            : 'border border-slate-200'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#003366] flex items-center space-x-2">
              <FolderSearch className="w-5 h-5 text-[#0066B3]" />
              <span>SOC & Incident Response Massen-Scanner</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {isDragOver
                ? 'Dateien oder Ordner hier ablegen …'
                : 'Gleichzeitige multivariate Triage mehrerer Dateien oder ganzer Ordner inkl. RQI- und ELDA-Bewertung.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isScanning}
              onClick={() => fileInputRef.current?.click()}
              className={`px-3.5 py-2 bg-[#003366] text-white text-xs font-semibold rounded-lg transition flex items-center space-x-2 ${
                isScanning ? 'opacity-70 cursor-wait' : 'hover:bg-[#002244] cursor-pointer'
              }`}
            >
              {isScanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>{isScanning ? `Scanne … (${loadProgress.percent}%)` : 'Dateien hochladen'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              disabled={isScanning}
              onChange={(e) => void handleBatchUpload(e, 'Dateien')}
              className="sr-only"
              tabIndex={-1}
            />

            <button
              type="button"
              disabled={isScanning}
              onClick={() => folderInputRef.current?.click()}
              className={`px-3.5 py-2 bg-[#0066B3] text-white text-xs font-semibold rounded-lg transition flex items-center space-x-2 ${
                isScanning ? 'opacity-70 cursor-wait' : 'hover:bg-[#004f8c] cursor-pointer'
              }`}
            >
              {isScanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
              <span>Ganzen Korpus (Ordner)</span>
            </button>
            <input
              ref={folderInputRef}
              type="file"
              multiple
              disabled={isScanning}
              onChange={(e) => void handleBatchUpload(e, 'Korpus')}
              className="sr-only"
              tabIndex={-1}
            />

            <button
              type="button"
              onClick={() => void runAnalysisBatch(pendingFiles, 'Analyse')}
              disabled={isScanning || pendingFiles.length === 0}
              data-testid="scanner-start-analysis-btn"
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition flex items-center space-x-2 ${
                pendingFiles.length > 0 && !isScanning
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer'
                  : 'bg-slate-200 text-slate-500 cursor-not-allowed'
              }`}
            >
              {isScanning && loadProgress.phase === 'analyzing' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              <span>
                {pendingFiles.length > 0
                  ? `Analyse starten (${pendingFiles.length})`
                  : 'Analyse starten'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSimulateSOCBatch}
              disabled={isScanning}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 text-xs font-semibold rounded-lg transition"
            >
              {isScanning ? 'Läuft …' : 'SOC-Szenario laden'}
            </button>
          </div>
        </div>

        <LoadProgressPanel
          progress={loadProgress}
          onCancel={() => {
            cancelScanRef.current = true;
            workerClientRef.current?.abortCurrent();
          }}
          onDismiss={() => setLoadProgress(createIdleProgress())}
        />

        <FileDiagnosticsPanel
          entries={diagnostics}
          disabled={isScanning}
          onRetryFailed={() => {
            const retryTargets = loadedFiles.filter((f) => failedFileIds.has(f.id));
            void runAnalysisBatch(retryTargets, 'Analyse (Wiederholung)', true);
          }}
        />

        <div className="pt-2 border-t border-slate-100">
          <CorpusStorageBar
            scope="batch_scanner"
            canSave={items.length > 0}
            defaultSessionName={`SOC-Scan ${new Date().toLocaleDateString('de-DE')} (${items.length})`}
            disabled={isScanning}
            onBuildSnapshot={(name): SavedWorkspaceSnapshot => ({
              version: 1,
              id: `sc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name,
              scope: 'batch_scanner',
              savedAt: Date.now(),
              itemCount: items.length,
              analyzedCount: items.length,
              totalSizeBytes: items.reduce((sum, i) => sum + Math.round(i.sizeKb * 1024), 0),
              diagnostics,
              scannerItems: items,
            })}
            onRestoreSnapshot={(snap) => {
              workerClientRef.current?.abortCurrent();
              setLoadedFiles([]);
              setItems((snap.scannerItems ?? []) as BatchItemResult[]);
              setDiagnostics(snap.diagnostics ?? []);
              setLoadProgress({
                phase: 'done',
                sourceLabel: 'Sitzung',
                currentFileName: '',
                processedFiles: snap.scannerItems?.length ?? 0,
                totalFiles: snap.scannerItems?.length ?? 0,
                processedBytes: snap.totalSizeBytes,
                totalBytes: snap.totalSizeBytes,
                percent: 100,
                failedFiles: 0,
                skippedEmptyFiles: 0,
                durationMs: 0,
                message: `Gespeicherte Scan-Sitzung „${snap.name}“ geladen.`,
              });
            }}
          />
        </div>
      </div>

      {/* Summary Cards & Pie Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-slate-800">Bedrohungs-Verteilung (Triage)</h3>

          <div className="h-52 w-full">
            {isActive && (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={75}
                    paddingAngle={4}
                    dataKey="value"
                    isAnimationActive={false}
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const data = payload[0];
                        return (
                          <div className="bg-slate-900 text-white p-2 rounded text-xs shadow-lg">
                            <span className="font-bold">{data.name}:</span> {data.value} Dateien
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 flex justify-between items-center text-xs">
            <span className="text-slate-500">Gescannte Dateien:</span>
            <span className="font-bold text-[#003366]">{items.length}</span>
          </div>
        </div>

        {/* Triage Table */}
        <div className="lg:col-span-2 bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-slate-800">Massen-Scan Übersicht</h3>
            <button
              onClick={exportSOCCSV}
              className="px-3 py-1.5 bg-[#0066B3] hover:bg-[#004f8c] text-white rounded-lg text-xs font-medium flex items-center space-x-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>SOC Triage CSV Report</span>
            </button>
          </div>

          <div className="overflow-x-auto max-h-72 border border-slate-100 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold sticky top-0 border-b border-slate-200">
                <tr>
                  {(
                    [
                      { key: 'fileName', label: 'Dateiname', align: 'left' },
                      { key: 'sizeKb', label: 'KB', align: 'right' },
                      { key: 'avgEntropy', label: 'Ø H', align: 'right' },
                      { key: 'avgAsciiPct', label: 'ASCII', align: 'right' },
                      { key: 'avgRecompPct', label: 'Rekompr.', align: 'right' },
                      { key: 'avgRqi', label: 'Ø RQI', align: 'right' },
                      { key: 'eldaScore', label: 'ELDA', align: 'right' },
                      { key: 'eldaClass', label: 'Bewertung', align: 'center' },
                    ] as const
                  ).map((col) => {
                    const active = sortField === col.key;
                    return (
                      <th
                        key={col.key}
                        className={`py-2 px-1.5 ${
                          col.align === 'right'
                            ? 'text-right'
                            : col.align === 'center'
                            ? 'text-center'
                            : 'text-left pl-2.5'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (active) {
                              setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                            } else {
                              setSortField(col.key);
                              setSortDir(col.key === 'fileName' || col.key === 'eldaClass' ? 'asc' : 'desc');
                            }
                          }}
                          className={`inline-flex items-center gap-0.5 whitespace-nowrap hover:text-[#003366] transition ${
                            active ? 'text-[#003366] font-bold' : ''
                          }`}
                        >
                          <span>{col.label}</span>
                          {active ? (
                            sortDir === 'asc' ? (
                              <ArrowUp className="w-3 h-3" />
                            ) : (
                              <ArrowDown className="w-3 h-3" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-35" />
                          )}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...items]
                  .sort((a, b) => {
                    const sign = sortDir === 'asc' ? 1 : -1;
                    if (sortField === 'fileName' || sortField === 'eldaClass') {
                      return sign * DE_COLLATOR.compare(a[sortField], b[sortField]);
                    }
                    return sign * (a[sortField] - b[sortField]);
                  })
                  .map((item, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 transition">
                    <td className="py-2.5 pl-2.5 pr-1.5 font-medium text-slate-800">
                      <div className="flex items-center space-x-1.5">
                        <FileText className="w-3.5 h-3.5 text-[#0066B3] shrink-0" />
                        <span className="truncate max-w-[130px] xl:max-w-[160px]" title={item.fileName}>
                          {item.fileName}
                        </span>
                        {item.isSampled && (
                          <span
                            className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0"
                            title={`Stichprobe: ${item.totalBlocks} von ~${item.estimatedFileBlocks ?? item.totalBlocks} Blöcken`}
                          >
                            Stichpr.
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-1.5 text-right text-slate-600 whitespace-nowrap">{item.sizeKb}</td>
                    <td className="py-2.5 px-1.5 text-right font-mono text-slate-700 whitespace-nowrap">{item.avgEntropy}</td>
                    <td className="py-2.5 px-1.5 text-right font-mono text-slate-700 whitespace-nowrap">{item.avgAsciiPct}%</td>
                    <td className="py-2.5 px-1.5 text-right font-mono text-slate-700 whitespace-nowrap">{item.avgRecompPct}%</td>
                    <td className="py-2.5 px-1.5 text-right font-mono font-semibold text-indigo-700 whitespace-nowrap">{item.avgRqi.toFixed(3)}</td>
                    <td className="py-2.5 px-1.5 text-right font-mono font-bold text-[#003366] whitespace-nowrap">{item.eldaScore.toFixed(1)}</td>
                    <td className="py-2.5 pl-1.5 pr-2.5 text-center">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                          item.eldaScore >= 70
                            ? 'bg-rose-100 text-rose-800'
                            : item.eldaScore >= 50
                            ? 'bg-orange-100 text-orange-800'
                            : item.eldaScore >= 35
                            ? 'bg-amber-100 text-amber-800'
                            : item.eldaClass === 'formatbedingt unauffällig'
                            ? 'bg-blue-100 text-[#003366]'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {item.eldaScore >= 50 && <AlertTriangle className="w-3 h-3 mr-1" />}
                        {item.eldaScore < 35 && <CheckCircle className="w-3 h-3 mr-1" />}
                        {item.eldaClass}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
