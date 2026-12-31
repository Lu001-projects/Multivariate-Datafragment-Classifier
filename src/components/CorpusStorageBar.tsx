import React, { useState, useEffect, useRef } from 'react';
import {
  Save,
  FolderArchive,
  Download,
  Upload,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  X,
  Clock,
} from 'lucide-react';
import {
  SavedSnapshotMeta,
  SavedWorkspaceSnapshot,
  WorkspaceScope,
  deleteWorkspaceSnapshot,
  listWorkspaceSnapshots,
  loadWorkspaceSnapshot,
  parseSnapshotJson,
  saveWorkspaceSnapshot,
  serializeSnapshotToJson,
} from '../utils/workspaceStorage';
import { formatByteSize } from '../utils/loadProgress';

interface CorpusStorageBarProps {
  scope: WorkspaceScope;
  canSave: boolean;
  defaultSessionName: string;
  disabled?: boolean;
  onBuildSnapshot: (name: string) => SavedWorkspaceSnapshot;
  onRestoreSnapshot: (snapshot: SavedWorkspaceSnapshot) => void;
}

export const CorpusStorageBar: React.FC<CorpusStorageBarProps> = ({
  scope,
  canSave,
  defaultSessionName,
  disabled = false,
  onBuildSnapshot,
  onRestoreSnapshot,
}) => {
  const [openPanel, setOpenPanel] = useState<'none' | 'save' | 'load'>('none');
  const [sessionName, setSessionName] = useState<string>(defaultSessionName);
  const [savedList, setSavedList] = useState<SavedSnapshotMeta[]>([]);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const refreshList = async () => {
    try {
      const list = await listWorkspaceSnapshots(scope);
      setSavedList(list);
    } catch {
      // Ignore quietly if IndexedDB is restricted in a sandboxed context
    }
  };

  useEffect(() => {
    void refreshList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 4500);
    return () => clearTimeout(t);
  }, [feedback]);

  const handleSaveToDb = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sessionName.trim() || defaultSessionName;
    setBusy(true);
    try {
      const snapshot = onBuildSnapshot(cleanName);
      await saveWorkspaceSnapshot(snapshot);
      await refreshList();
      setOpenPanel('none');
      setFeedback({
        kind: 'ok',
        text: `Sitzung „${cleanName}“ lokal im Browser gespeichert (${snapshot.itemCount} Dateien).`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLoadFromDb = async (id: string) => {
    setBusy(true);
    try {
      const snap = await loadWorkspaceSnapshot(id);
      if (!snap) {
        setFeedback({ kind: 'err', text: 'Gespeicherte Sitzung nicht gefunden.' });
        return;
      }
      onRestoreSnapshot(snap);
      setOpenPanel('none');
      setFeedback({
        kind: 'ok',
        text: `Sitzung „${snap.name}“ geladen (${snap.itemCount} Dateien, ${snap.analyzedCount} analysiert).`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Laden fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFromDb = async (id: string, name: string) => {
    setBusy(true);
    try {
      await deleteWorkspaceSnapshot(id);
      await refreshList();
      setFeedback({ kind: 'ok', text: `Sitzung „${name}“ gelöscht.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Löschen fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = () => {
    if (!canSave) return;
    try {
      const cleanName = sessionName.trim() || defaultSessionName;
      const snapshot = onBuildSnapshot(cleanName);
      const json = serializeSnapshotToJson(snapshot);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const safeFile = cleanName.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_|_$/g, '') || 'korpus_sitzung';
      const link = document.createElement('a');
      link.href = url;
      link.download = `${safeFile}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setFeedback({ kind: 'ok', text: `Sitzung als „${safeFile}.json“ exportiert.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Export fehlgeschlagen.',
      });
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const snap = parseSnapshotJson(text);
      if (snap.scope !== scope) {
        setFeedback({
          kind: 'err',
          text:
            snap.scope === 'batch_scanner'
              ? 'Diese Datei gehört zum SOC Verzeichnis-Scanner.'
              : 'Diese Datei gehört zur Sliding-Window-Analyse.',
        });
        return;
      }
      onRestoreSnapshot(snap);
      setOpenPanel('none');
      setFeedback({
        kind: 'ok',
        text: `Sitzung „${snap.name}“ importiert (${snap.itemCount} Dateien).`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Import fehlgeschlagen.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2" data-testid={`storage-bar-${scope}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || busy || !canSave}
          onClick={() => {
            setSessionName(defaultSessionName);
            setOpenPanel((p) => (p === 'save' ? 'none' : 'save'));
          }}
          data-testid={`save-session-toggle-${scope}`}
          className="px-2.5 py-1 bg-[#0066B3] hover:bg-[#004f8c] disabled:opacity-50 text-white rounded-md text-xs font-medium inline-flex items-center space-x-1 transition"
        >
          <Save className="w-3 h-3" />
          <span>Speichern</span>
        </button>

        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => {
            void refreshList();
            setOpenPanel((p) => (p === 'load' ? 'none' : 'load'));
          }}
          data-testid={`load-session-toggle-${scope}`}
          className={`px-2.5 py-1 rounded-md border text-xs font-medium inline-flex items-center space-x-1 transition ${
            openPanel === 'load'
              ? 'bg-[#003366] text-white border-[#003366]'
              : 'bg-white hover:bg-slate-50 text-[#003366] border-slate-200'
          }`}
        >
          <FolderArchive className="w-3 h-3" />
          <span>Sitzungen ({savedList.length})</span>
        </button>

        <button
          type="button"
          disabled={disabled || busy || !canSave}
          onClick={handleExportJson}
          title="Aktuelle Sitzung als JSON-Datei exportieren"
          className="px-2 py-1 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-200 rounded-md text-xs font-medium inline-flex items-center space-x-1 transition"
        >
          <Download className="w-3 h-3" />
          <span className="hidden sm:inline">JSON</span>
        </button>

        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => importInputRef.current?.click()}
          title="Gespeicherte JSON-Sitzung importieren"
          className="px-2 py-1 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-200 rounded-md text-xs font-medium inline-flex items-center space-x-1 transition"
        >
          <Upload className="w-3 h-3" />
          <span className="hidden sm:inline">Import</span>
        </button>
        <input
          ref={importInputRef}
          type="file"
          accept=".json,application/json"
          onChange={(e) => void handleImportJson(e)}
          className="sr-only"
          tabIndex={-1}
        />
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-md border text-[11px] font-medium ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {feedback.kind === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {openPanel === 'save' && (
        <form
          onSubmit={(e) => void handleSaveToDb(e)}
          className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs"
          data-testid={`save-session-form-${scope}`}
        >
          <label className="text-slate-600 font-medium whitespace-nowrap">Name der Sitzung:</label>
          <input
            type="text"
            value={sessionName}
            onChange={(e) => setSessionName(e.target.value)}
            placeholder="z. B. Korpus Testlauf 1"
            className="flex-1 min-w-[180px] px-2.5 py-1 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0066B3]"
            autoFocus
          />
          <button
            type="submit"
            disabled={busy}
            data-testid={`save-session-confirm-${scope}`}
            className="px-3 py-1 bg-[#003366] hover:bg-[#002244] disabled:opacity-50 text-white rounded-md font-semibold transition"
          >
            Lokal speichern
          </button>
          <button
            type="button"
            onClick={() => setOpenPanel('none')}
            className="px-2 py-1 text-slate-500 hover:text-slate-800"
          >
            Abbrechen
          </button>
        </form>
      )}

      {openPanel === 'load' && (
        <div
          className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2 text-xs"
          data-testid={`saved-sessions-panel-${scope}`}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#003366]">
              Gespeicherte Sitzungen ({savedList.length})
            </span>
            <button
              type="button"
              onClick={() => setOpenPanel('none')}
              className="text-slate-400 hover:text-slate-700"
              aria-label="Panel schließen"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {savedList.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              Noch keine lokal gespeicherten Sitzungen vorhanden. Nutze „Speichern“ oder „JSON“.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-md max-h-48 overflow-y-auto">
              {savedList.map((meta) => (
                <div
                  key={meta.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#003366] truncate">{meta.name}</div>
                    <div className="text-[10px] text-slate-500 flex flex-wrap items-center gap-x-2">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5" />
                        {new Date(meta.savedAt).toLocaleString('de-DE')}
                      </span>
                      <span>
                        {meta.itemCount} {meta.itemCount === 1 ? 'Datei' : 'Dateien'} ({meta.analyzedCount} analysiert)
                      </span>
                      {meta.totalSizeBytes > 0 && <span>{formatByteSize(meta.totalSizeBytes)}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleLoadFromDb(meta.id)}
                      className="px-2.5 py-1 bg-[#0066B3] hover:bg-[#004f8c] text-white rounded text-[11px] font-medium transition"
                    >
                      Laden
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteFromDb(meta.id, meta.name)}
                      aria-label={`Sitzung ${meta.name} löschen`}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
