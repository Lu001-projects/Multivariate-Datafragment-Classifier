/**
 * Local persistent storage (IndexedDB + JSON export/import) for saved corpus & scanner sessions.
 * Keeps all forensic metadata and analysis summaries strictly local in the user's browser.
 */

import type { FileAnalysisSummary } from '../types';
import type { ArtifactRecord, ArtifactSourceType, ClassifierModelId } from './artifactWorkspace';
import type { FileDiagnosticEntry } from './fileStatusLog';

export type WorkspaceScope = 'sliding_window' | 'batch_scanner';

export interface SerializedArtifact {
  id: string;
  name: string;
  relativePath: string;
  corpusName: string;
  sourceType: ArtifactSourceType;
  sizeBytes: number;
  addedAt: number;
  /** Inline base64 bytes kept only for small demo/in-memory artifacts (<= 512 KiB). */
  inlineBase64?: string;
}

export interface SavedScannerItem {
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
  eldaClass: FileAnalysisSummary['elda']['classification'];
  threatLevel: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface SavedWorkspaceSnapshot {
  version: 1;
  id: string;
  name: string;
  scope: WorkspaceScope;
  savedAt: number;
  itemCount: number;
  analyzedCount: number;
  totalSizeBytes: number;
  blockSize?: number;
  modelType?: ClassifierModelId;
  artifacts?: SerializedArtifact[];
  analyses?: Record<string, FileAnalysisSummary>;
  diagnostics: FileDiagnosticEntry[];
  scannerItems?: SavedScannerItem[];
}

export interface SavedSnapshotMeta {
  id: string;
  name: string;
  scope: WorkspaceScope;
  savedAt: number;
  itemCount: number;
  analyzedCount: number;
  totalSizeBytes: number;
}

const DB_NAME = 'emarc_workspace_db';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const MAX_INLINE_BUFFER_BYTES = 512 * 1024;

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function serializeArtifacts(artifacts: ArtifactRecord[]): SerializedArtifact[] {
  return artifacts.map((art) => {
    const base: SerializedArtifact = {
      id: art.id,
      name: art.name,
      relativePath: art.relativePath,
      corpusName: art.corpusName,
      sourceType: art.sourceType,
      sizeBytes: art.sizeBytes,
      addedAt: art.addedAt,
    };
    if (art.buffer.byteLength > 0 && art.buffer.byteLength <= MAX_INLINE_BUFFER_BYTES) {
      base.inlineBase64 = uint8ToBase64(art.buffer);
    }
    return base;
  });
}

export function deserializeArtifacts(serialized: SerializedArtifact[]): ArtifactRecord[] {
  return serialized.map((s) => ({
    id: s.id,
    name: s.name,
    relativePath: s.relativePath,
    corpusName: s.corpusName,
    sourceType: s.sourceType,
    sizeBytes: s.sizeBytes,
    addedAt: s.addedAt,
    buffer: s.inlineBase64 ? base64ToUint8(s.inlineBase64) : new Uint8Array(0),
    // Disk File handles cannot be reliably serialized across browser sessions
    fileRef: undefined,
  }));
}

export function serializeSnapshotToJson(snapshot: SavedWorkspaceSnapshot): string {
  return JSON.stringify(snapshot, null, 2);
}

export function parseSnapshotJson(raw: string): SavedWorkspaceSnapshot {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Ungültige Sitzungsdatei: JSON-Objekt erwartet.');
  }
  const obj = parsed as Partial<SavedWorkspaceSnapshot>;
  if (obj.version !== 1 || !obj.name || (obj.scope !== 'sliding_window' && obj.scope !== 'batch_scanner')) {
    throw new Error('Nicht unterstütztes oder beschädigtes Sitzungsformat.');
  }
  return {
    version: 1,
    id: typeof obj.id === 'string' && obj.id ? obj.id : `imp-${Date.now()}`,
    name: String(obj.name),
    scope: obj.scope,
    savedAt: typeof obj.savedAt === 'number' ? obj.savedAt : Date.now(),
    itemCount: typeof obj.itemCount === 'number' ? obj.itemCount : (obj.artifacts?.length ?? obj.scannerItems?.length ?? 0),
    analyzedCount:
      typeof obj.analyzedCount === 'number'
        ? obj.analyzedCount
        : obj.scope === 'batch_scanner'
        ? (obj.scannerItems?.length ?? 0)
        : Object.keys(obj.analyses ?? {}).length,
    totalSizeBytes: typeof obj.totalSizeBytes === 'number' ? obj.totalSizeBytes : 0,
    blockSize: obj.blockSize,
    modelType: obj.modelType,
    artifacts: Array.isArray(obj.artifacts) ? obj.artifacts : [],
    analyses: obj.analyses && typeof obj.analyses === 'object' ? obj.analyses : {},
    diagnostics: Array.isArray(obj.diagnostics) ? obj.diagnostics : [],
    scannerItems: Array.isArray(obj.scannerItems) ? obj.scannerItems : [],
  };
}

function openWorkspaceDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB ist in diesem Browser nicht verfügbar.'));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB konnte nicht geöffnet werden.'));
  });
}

export async function saveWorkspaceSnapshot(snapshot: SavedWorkspaceSnapshot): Promise<void> {
  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Speichern in IndexedDB fehlgeschlagen.'));
      tx.onabort = () => reject(tx.error || new Error('Speichervorgang abgebrochen.'));
    });
  } finally {
    db.close();
  }
}

export async function listWorkspaceSnapshots(scope: WorkspaceScope): Promise<SavedSnapshotMeta[]> {
  const db = await openWorkspaceDb();
  try {
    const all = await new Promise<SavedWorkspaceSnapshot[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as SavedWorkspaceSnapshot[]) || []);
      req.onerror = () => reject(req.error || new Error('Lesen aus IndexedDB fehlgeschlagen.'));
    });
    return all
      .filter((s) => s.scope === scope)
      .sort((a, b) => b.savedAt - a.savedAt)
      .map(({ id, name, scope: s, savedAt, itemCount, analyzedCount, totalSizeBytes }) => ({
        id,
        name,
        scope: s,
        savedAt,
        itemCount,
        analyzedCount,
        totalSizeBytes,
      }));
  } finally {
    db.close();
  }
}

export async function loadWorkspaceSnapshot(id: string): Promise<SavedWorkspaceSnapshot | null> {
  const db = await openWorkspaceDb();
  try {
    return await new Promise<SavedWorkspaceSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as SavedWorkspaceSnapshot) || null);
      req.onerror = () => reject(req.error || new Error('Laden aus IndexedDB fehlgeschlagen.'));
    });
  } finally {
    db.close();
  }
}

export async function deleteWorkspaceSnapshot(id: string): Promise<void> {
  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Löschen aus IndexedDB fehlgeschlagen.'));
    });
  } finally {
    db.close();
  }
}
