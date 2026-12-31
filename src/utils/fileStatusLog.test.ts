import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFileError,
  formatDiagnosticsCsv,
  getFileExtension,
  probeFileReadable,
  summarizeDiagnostics,
  upsertDiagnostics,
  type FileDiagnosticEntry,
} from './fileStatusLog';

test('getFileExtension extracts lowercase extensions and handles extensionless names', () => {
  assert.equal(getFileExtension('INDEX_SPLITS.HTML'), 'html');
  assert.equal(getFileExtension('archive.tar.gz'), 'gz');
  assert.equal(getFileExtension('Makefile'), '(ohne)');
  assert.equal(getFileExtension('.hidden'), '(ohne)');
});

test('classifyFileError produces clear German diagnostics for known DOM errors', () => {
  assert.match(
    classifyFileError({ name: 'NotReadableError', message: 'could not read' }),
    /nicht lesbar/i
  );
  assert.match(
    classifyFileError({ name: 'NotFoundError', message: 'missing' }),
    /nicht gefunden/i
  );
  assert.match(
    classifyFileError({ name: 'AnalysisTimeoutError', message: 'Zeitüberschreitung (> 10 s)' }),
    /Zeitüberschreitung/i
  );
});

test('probeFileReadable succeeds on readable blobs and skips empty blobs', async () => {
  await probeFileReadable(new Blob([new Uint8Array([1, 2, 3])]), 1000, 'ok.bin');
  await probeFileReadable(new Blob([]), 1000, 'empty.bin');
});

test('summarizeDiagnostics, upsertDiagnostics, and formatDiagnosticsCsv track failures accurately', () => {
  const initial: FileDiagnosticEntry[] = [
    {
      key: 'a',
      fileName: 'a.txt',
      relativePath: 'corpus/a.txt',
      sizeBytes: 120,
      extension: 'txt',
      phase: 'load',
      status: 'loaded',
      updatedAt: 1,
    },
    {
      key: 'b',
      fileName: 'b.enc',
      relativePath: 'corpus/b.enc',
      sizeBytes: 4096,
      extension: 'enc',
      phase: 'load',
      status: 'load_error',
      reason: 'Datei nicht lesbar',
      updatedAt: 1,
    },
    {
      key: 'c',
      fileName: 'c.bin',
      relativePath: 'corpus/c.bin',
      sizeBytes: 8192,
      extension: 'bin',
      phase: 'analyze',
      status: 'timeout',
      reason: 'Zeitüberschreitung (> 10 s)',
      updatedAt: 1,
    },
  ];

  const updated = upsertDiagnostics(initial, [
    { ...initial[0], phase: 'analyze', status: 'analyzed', eldaScore: 12.4, durationMs: 42 },
  ]);

  const summary = summarizeDiagnostics(updated);
  assert.equal(summary.total, 3);
  assert.equal(summary.analyzed, 1);
  assert.equal(summary.loadErrors, 1);
  assert.equal(summary.timeouts, 1);
  assert.equal(summary.problemCount, 2);

  const csv = formatDiagnosticsCsv(updated);
  assert.ok(csv.includes('corpus/a.txt'));
  assert.ok(csv.includes('Datei nicht lesbar'));
  assert.ok(csv.includes('zeitueberschreitung'));
});
