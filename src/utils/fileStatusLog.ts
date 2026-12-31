/**
 * Pure per-file load & analysis status diagnostics utilities.
 * Records exact outcomes (loaded, analyzed, empty, load error, analysis error, timeout)
 * so problematic files can be inspected and exported cleanly.
 */

export type FileDiagnosticStatus =
  | 'loaded'
  | 'analyzing'
  | 'analyzed'
  | 'skipped_empty'
  | 'load_error'
  | 'analysis_error'
  | 'timeout'
  | 'cancelled';

export interface FileDiagnosticEntry {
  key: string;
  fileName: string;
  relativePath: string;
  sizeBytes: number;
  extension: string;
  phase: 'load' | 'analyze';
  status: FileDiagnosticStatus;
  reason?: string;
  durationMs?: number;
  eldaScore?: number;
  isSampled?: boolean;
  updatedAt: number;
}

export interface DiagnosticsSummary {
  total: number;
  loadedPending: number;
  analyzed: number;
  skippedEmpty: number;
  loadErrors: number;
  analysisErrors: number;
  timeouts: number;
  problemCount: number;
}

export function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx <= 0 || idx === fileName.length - 1) return '(ohne)';
  return fileName.slice(idx + 1).toLowerCase();
}

export function classifyFileError(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { name?: string; message?: string };
    const name = e.name || '';
    const msg = e.message || '';
    if (name === 'AnalysisTimeoutError') return msg || 'Zeitüberschreitung bei der Analyse';
    if (name === 'NotReadableError') {
      return 'Datei nicht lesbar (gesperrt, Berechtigung fehlt oder Cloud-Platzhalter)';
    }
    if (name === 'NotFoundError') return 'Datei nicht gefunden (verschoben oder gelöscht)';
    if (name === 'SecurityError') return 'Zugriff durch Browser-Sicherheit blockiert';
    if (name === 'RangeError' || /allocation|memory|out of memory/i.test(msg)) {
      return 'Speicherlimit im Browser überschritten';
    }
    if (msg.includes('Zeitüberschreitung')) return msg;
    if (name && msg) return `${name}: ${msg}`;
    if (msg) return msg;
    if (name) return name;
  }
  return 'Unbekannter Datei- oder Analysefehler';
}

/**
 * Lightweight 64-byte readability probe used during Step 1 (Laden).
 * Verifies the OS/browser can read the file without allocating gigabytes of RAM.
 */
export async function probeFileReadable(
  blob: Blob,
  timeoutMs: number = 5000,
  label: string = 'Datei'
): Promise<void> {
  const probeSize = Math.min(64, blob.size);
  if (probeSize <= 0) return;
  const slicePromise = blob.slice(0, probeSize).arrayBuffer();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Zeitüberschreitung beim Öffnen von ${label} (> ${(timeoutMs / 1000).toFixed(0)} s)`));
    }, timeoutMs);
    slicePromise.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function summarizeDiagnostics(entries: FileDiagnosticEntry[]): DiagnosticsSummary {
  let loadedPending = 0;
  let analyzed = 0;
  let skippedEmpty = 0;
  let loadErrors = 0;
  let analysisErrors = 0;
  let timeouts = 0;

  for (const e of entries) {
    switch (e.status) {
      case 'loaded':
      case 'analyzing':
        loadedPending += 1;
        break;
      case 'analyzed':
        analyzed += 1;
        break;
      case 'skipped_empty':
        skippedEmpty += 1;
        break;
      case 'load_error':
        loadErrors += 1;
        break;
      case 'analysis_error':
        analysisErrors += 1;
        break;
      case 'timeout':
        timeouts += 1;
        break;
      case 'cancelled':
        loadedPending += 1;
        break;
    }
  }

  return {
    total: entries.length,
    loadedPending,
    analyzed,
    skippedEmpty,
    loadErrors,
    analysisErrors,
    timeouts,
    problemCount: skippedEmpty + loadErrors + analysisErrors + timeouts,
  };
}

export function upsertDiagnostics(
  existing: FileDiagnosticEntry[],
  updates: FileDiagnosticEntry[]
): FileDiagnosticEntry[] {
  if (updates.length === 0) return existing;
  const map = new Map<string, FileDiagnosticEntry>();
  for (const item of existing) map.set(item.key, item);
  for (const item of updates) map.set(item.key, item);
  return Array.from(map.values());
}

export function isProblemStatus(status: FileDiagnosticStatus): boolean {
  return (
    status === 'skipped_empty' ||
    status === 'load_error' ||
    status === 'analysis_error' ||
    status === 'timeout'
  );
}

const STATUS_LABEL_CSV: Record<FileDiagnosticStatus, string> = {
  loaded: 'geladen (wartet)',
  analyzing: 'analysiert...',
  analyzed: 'ok',
  skipped_empty: 'uebersprungen (leer)',
  load_error: 'fehler (laden)',
  analysis_error: 'fehler (analyse)',
  timeout: 'zeitueberschreitung',
  cancelled: 'abgebrochen',
};

export function formatDiagnosticsCsv(entries: FileDiagnosticEntry[]): string {
  const esc = (v: string | number | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['dateipfad', 'dateiname', 'endung', 'groesse_bytes', 'phase', 'status', 'dauer_ms', 'elda_score', 'stichprobe', 'grund'];
  const rows = entries.map((e) =>
    [
      esc(e.relativePath),
      esc(e.fileName),
      esc(e.extension),
      e.sizeBytes,
      esc(e.phase),
      esc(STATUS_LABEL_CSV[e.status]),
      e.durationMs !== undefined ? e.durationMs.toFixed(0) : '',
      e.eldaScore !== undefined ? e.eldaScore.toFixed(2) : '',
      e.isSampled ? 'JA' : 'NEIN',
      esc(e.reason ?? ''),
    ].join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}
