import React from 'react';
import { Loader2, CheckCircle2, AlertTriangle, X, StopCircle } from 'lucide-react';
import { LoadProgressState, formatByteSize } from '../utils/loadProgress';

interface LoadProgressPanelProps {
  progress: LoadProgressState;
  onCancel?: () => void;
  onDismiss?: () => void;
}

export const LoadProgressPanel: React.FC<LoadProgressPanelProps> = ({
  progress,
  onCancel,
  onDismiss,
}) => {
  if (progress.phase === 'idle') return null;

  const isRunning = progress.phase === 'reading' || progress.phase === 'analyzing';
  const isDone = progress.phase === 'done';
  const isCancelled = progress.phase === 'cancelled';
  const isError = progress.phase === 'error';

  const containerClass = isError
    ? 'bg-rose-50 border-rose-200 text-rose-900'
    : isCancelled
    ? 'bg-amber-50 border-amber-200 text-amber-900'
    : isDone
    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
    : 'bg-blue-50/70 border-[#0066B3]/30 text-[#003366]';

  const barColorClass = isError
    ? 'bg-rose-600'
    : isCancelled
    ? 'bg-amber-500'
    : isDone
    ? 'bg-emerald-600'
    : 'bg-gradient-to-r from-[#003366] via-[#0066B3] to-[#3399FF]';

  const isAnalyzeRun = progress.sourceLabel.startsWith('Analyse');

  const headline = (() => {
    switch (progress.phase) {
      case 'reading':
        return `${progress.sourceLabel} werden geladen …`;
      case 'analyzing':
        return isAnalyzeRun
          ? `${progress.sourceLabel} läuft (Worker) …`
          : `${progress.sourceLabel} werden analysiert …`;
      case 'done':
        return isAnalyzeRun
          ? `${progress.sourceLabel} abgeschlossen`
          : `${progress.sourceLabel} geladen`;
      case 'cancelled':
        return isAnalyzeRun ? 'Analyse abgebrochen' : 'Ladevorgang abgebrochen';
      case 'error':
        return isAnalyzeRun
          ? `Fehler bei der Analyse (${progress.sourceLabel})`
          : `Fehler beim Laden (${progress.sourceLabel})`;
      default:
        return '';
    }
  })();

  const clampedPercent = Math.max(0, Math.min(100, progress.percent));

  return (
    <div
      className={`rounded-lg border px-3.5 py-3 text-xs space-y-2 transition-colors ${containerClass}`}
      aria-live="polite"
      data-testid="load-progress-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-2 min-w-0">
          {isRunning && <Loader2 className="w-4 h-4 animate-spin text-[#0066B3] shrink-0" />}
          {isDone && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
          {(isCancelled || isError) && (
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${isError ? 'text-rose-600' : 'text-amber-600'}`}
            />
          )}
          <span className="font-semibold truncate">{headline}</span>
          {progress.totalFiles > 0 && (
            <span className="font-mono text-[11px] opacity-80 whitespace-nowrap">
              {progress.processedFiles} / {progress.totalFiles}{' '}
              {progress.totalFiles === 1 ? 'Datei' : 'Dateien'}
            </span>
          )}
          {progress.totalBytes > 0 && (
            <span className="font-mono text-[11px] opacity-75 whitespace-nowrap hidden sm:inline">
              ({formatByteSize(progress.processedBytes)} / {formatByteSize(progress.totalBytes)})
            </span>
          )}
        </div>

        <div className="flex items-center space-x-2">
          <span className="font-mono font-bold text-xs tabular-nums">{clampedPercent}%</span>
          {isRunning && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-white/80 hover:bg-white border border-[#0066B3]/30 text-[#003366] text-[11px] font-medium transition"
            >
              <StopCircle className="w-3 h-3" />
              <span>Abbrechen</span>
            </button>
          )}
          {!isRunning && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Statusmeldung schließen"
              className="p-0.5 rounded hover:bg-black/10 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div
        className="w-full h-2.5 bg-white/80 rounded-full overflow-hidden border border-slate-200/70"
        role="progressbar"
        aria-label={headline}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clampedPercent}
      >
        <div
          className={`h-full rounded-full transition-all duration-150 ${barColorClass} ${
            isRunning && clampedPercent < 100 ? 'animate-pulse' : ''
          }`}
          style={{ width: `${Math.max(isRunning ? 4 : 0, clampedPercent)}%` }}
        />
      </div>

      {/* Secondary detail row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-85">
        <span className="truncate font-mono max-w-full sm:max-w-[70%]" title={progress.currentFileName}>
          {progress.message
            ? progress.message
            : isRunning && progress.currentFileName
            ? progress.currentFileName
            : isDone
            ? `${progress.processedFiles} ${progress.processedFiles === 1 ? 'Datei' : 'Dateien'} in ${(progress.durationMs / 1000).toFixed(2)} s verarbeitet${
                progress.skippedEmptyFiles > 0 ? ` • ${progress.skippedEmptyFiles} leer übersprungen` : ''
              }${progress.failedFiles > 0 ? ` • ${progress.failedFiles} fehlgeschlagen` : ''}`
            : ''}
        </span>
        {isRunning && (
          <span className="text-[10px] font-medium uppercase tracking-wide whitespace-nowrap">
            {progress.phase === 'reading' ? 'Phase 1/2: Einlesen' : 'Phase 2/2: Analyse'}
          </span>
        )}
      </div>
    </div>
  );
};
