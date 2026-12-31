import test from 'node:test';
import assert from 'node:assert/strict';
import { buildArtifactRecord } from './artifactWorkspace';
import {
  SavedWorkspaceSnapshot,
  deserializeArtifacts,
  parseSnapshotJson,
  serializeArtifacts,
  serializeSnapshotToJson,
} from './workspaceStorage';
import { analyzeFullBuffer } from './analyzer';

test('serializeArtifacts preserves small demo bytes inline and omits large buffers', () => {
  const small = buildArtifactRecord('small.bin', new Uint8Array([1, 2, 3, 255]), 'demo');
  const large = buildArtifactRecord(
    'large.aes',
    new Uint8Array(600 * 1024),
    'corpus',
    'Korpus/large.aes'
  );

  const serialized = serializeArtifacts([small, large]);
  assert.ok(serialized[0].inlineBase64);
  assert.equal(serialized[1].inlineBase64, undefined);

  const restored = deserializeArtifacts(serialized);
  assert.deepEqual(Array.from(restored[0].buffer), [1, 2, 3, 255]);
  assert.equal(restored[1].buffer.byteLength, 0);
  assert.equal(restored[1].sizeBytes, 600 * 1024);
  assert.equal(restored[1].fileRef, undefined);
});

test('serializeSnapshotToJson and parseSnapshotJson round-trip cleanly', () => {
  const art = buildArtifactRecord('note.txt', new Uint8Array(2048).fill(65), 'file');
  const summary = analyzeFullBuffer(art.buffer, art.name, 2048, 2048, 'random_forest');
  const snapshot: SavedWorkspaceSnapshot = {
    version: 1,
    id: 'snap-1',
    name: 'Testlauf A',
    scope: 'sliding_window',
    savedAt: 1700000000000,
    itemCount: 1,
    analyzedCount: 1,
    totalSizeBytes: 2048,
    blockSize: 2048,
    modelType: 'random_forest',
    artifacts: serializeArtifacts([art]),
    analyses: { [art.id]: summary },
    diagnostics: [],
  };

  const json = serializeSnapshotToJson(snapshot);
  const parsed = parseSnapshotJson(json);
  assert.equal(parsed.name, 'Testlauf A');
  assert.equal(parsed.scope, 'sliding_window');
  assert.equal(parsed.analyzedCount, 1);
  assert.equal(parsed.analyses?.[art.id]?.totalBlocks, summary.totalBlocks);
});

test('parseSnapshotJson rejects invalid JSON structures clearly', () => {
  assert.throws(() => parseSnapshotJson('{"foo":"bar"}'), /format|unterstützt/i);
  assert.throws(() => parseSnapshotJson('null'), /JSON-Objekt/i);
});
