import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileWarning,
  RotateCcw,
} from 'lucide-react';
import {
  FileDiagnosticEntry,
  FileDiagnosticStatus,
  formatDiagnosticsCsv,
  isProblemStatus,
  summarizeDiagnostics,
} from '../utils/fileStatusLog';
import { formatByteSize } from '../utils/loadProgress';

interface FileDiagnosticsPanelProps {
  entries: FileDiagnosticEntry[];
  onRetryFailed?: () => void;
  disabled?: boolean;
  defaultExpanded?: boolean;
}

const STATUS_BADGE: Record<FileDiagnosticStatus, { label: string; cls: string }> = {
  loaded: { label: 'Geladen', cls: 'bg-blue-50 text-[#003366] border-blue-200' },
  analyzing: { label: 'Läuft …', cls: 'bg-sky-50 text-[#0066B3] border-sky-200' },
  analyzed: { label: 'Analysiert', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  skipped_empty: { label: 'Leer (0 B)', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  load_error: { label: 'Ladefehler', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  analysis_error: { label: 'Analysefehler', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  timeout: { label: 'Timeout', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  cancelled: { label: 'Abgebrochen', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
};

export const FileDiagnosticsPanel: React.FC<FileDiagnosticsPanelProps> = ({
  entries,
  onRetryFailed,
  disabled = false,
  defaultExpanded = false,
}) => {
  const summary = useMemo(() => summarizeDiagnostics(entries), [entries]);
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded || summary.problemCount > 0);
  const [onlyProblems, setOnlyProblems] = useState<boolean>(summary.problemCount > 0);
  const prevProblemCountRef = useRef<number>(summary.problemCount);

  useEffect(() => {
    if (prevProblemCountRef.current === 0 && summary.problemCount > 0) {
      setExpanded(true);
      setOnlyProblems(true);
    } else if (summary.problemCount === 0 && onlyProblems) {
      setOnlyProblems(false);
    }
    prevProblemCountRef.current = summary.problemCount;
  }, [summary.problemCount, onlyProblems]);

  if (entries.length === 0) return null;

  const filtered = onlyProblems
    ? entries.filter((e) => isProblemStatus(e.status))
    : entries;

  const hasRetryable = summary.analysisErrors > 0 || summary.timeouts > 0;

  const downloadReportCsv = () => {
    const csv = formatDiagnosticsCsv(entries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'datei_statusbericht.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const downloadReportJson = () => {
    const blob = new Blob([JSON.stringify({ summary, entries }, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'datei_statusbericht.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className={`rounded-lg border text-xs ${
        summary.problemCount > 0
          ? 'bg-amber-50/50 border-amber-200'
          : 'bg-slate-50 border-slate-200'
      }`}
      data-testid="file-diagnostics-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-left min-w-0"
        >
          {summary.problemCount > 0 ? (
            <FileWarning className="w-4 h-4 text-amber-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span className="font-semibold text-[#003366]">
            Datei-Protokoll ({summary.total})
          </span>
          {summary.analyzed > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
              {summary.analyzed} analysiert
            </span>
          )}
          {summary.loadedPending > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[#0066B3] font-medium">
              <Clock className="w-3 h-3" />
              {summary.loadedPending} bereit
            </span>
          )}
          {summary.loadErrors > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 font-semibold">
              <AlertTriangle className="w-3 h-3" />
              {summary.loadErrors} Ladefehler
            </span>
          )}
          {summary.analysisErrors + summary.timeouts > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 font-semibold">
              <AlertTriangle className="w-3 h-3" />
              {summary.analysisErrors + summary.timeouts} Analysefehler/Timeout
            </span>
          )}
          {summary.skippedEmpty > 0 && (
            <span className="text-[11px] text-slate-600">
              {summary.skippedEmpty} leer
            </span>
          )}
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-slate-500" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500" />
          )}
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          {summary.problemCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setExpanded(true);
                setOnlyProblems((prev) => !prev);
              }}
              className={`px-2 py-1 rounded border text-[11px] font-medium transition ${
                onlyProblems
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {onlyProblems ? `Alle zeigen (${summary.total})` : `Nur Probleme (${summary.problemCount})`}
            </button>
          )}
          {hasRetryable && onRetryFailed && (
            <button
              type="button"
              disabled={disabled}
              onClick={onRetryFailed}
              className="px-2 py-1 rounded bg-[#0066B3] hover:bg-[#004f8c] disabled:opacity-50 text-white text-[11px] font-medium inline-flex items-center gap-1 transition"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Fehler erneut</span>
            </button>
          )}
          <button
            type="button"
            onClick={downloadReportCsv}
            className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 transition"
          >
            <Download className="w-3 h-3" />
            <span>Bericht CSV</span>
          </button>
          <button
            type="button"
            onClick={downloadReportJson}
            className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 transition"
          >
            <Download className="w-3 h-3" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-slate-200/80 max-h-56 overflow-y-auto bg-white rounded-b-lg">
          {filtered.length === 0 ? (
            <div className="px-3.5 py-3 text-[11px] text-slate-500">
              Keine Einträge für diesen Filter.
            </div>
          ) : (
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 text-slate-600 sticky top-0 border-b border-slate-200">
                <tr>
                  <th className="py-1.5 px-3 font-semibold">Dateipfad</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Größe</th>
                  <th className="py-1.5 px-2 font-semibold">Typ</th>
                  <th className="py-1.5 px-2 font-semibold">Status</th>
                  <th className="py-1.5 px-2 font-semibold text-right">Dauer</th>
                  <th className="py-1.5 px-3 font-semibold">Details / Ursache</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.slice(0, 200).map((entry) => {
                  const badge = STATUS_BADGE[entry.status];
                  return (
                    <tr
                      key={entry.key}
                      className={isProblemStatus(entry.status) ? 'bg-rose-50/30' : ''}
                    >
                      <td
                        className="py-1.5 px-3 font-mono text-slate-800 truncate max-w-[260px]"
                        title={entry.relativePath}
                      >
                        {entry.relativePath}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-slate-600 whitespace-nowrap">
                        {formatByteSize(entry.sizeBytes)}
                      </td>
                      <td className="py-1.5 px-2 font-mono text-slate-500 whitespace-nowrap">
                        {entry.extension}
                      </td>
                      <td className="py-1.5 px-2 whitespace-nowrap">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-semibold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-slate-500 whitespace-nowrap">
                        {entry.durationMs !== undefined ? `${Math.round(entry.durationMs)} ms` : '—'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {entry.reason ||
                          (entry.eldaScore !== undefined
                            ? `ELDA ${entry.eldaScore.toFixed(1)}${entry.isSampled ? ' (Stichprobe)' : ''}`
                            : entry.status === 'loaded'
                            ? 'Bereit zur Analyse'
                            : '—')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {filtered.length > 200 && (
            <div className="px-3.5 py-2 text-[10px] text-slate-500 border-t border-slate-100">
              Erste 200 von {filtered.length} Einträgen angezeigt. Nutze den CSV/JSON-Bericht für die vollständige Liste.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
