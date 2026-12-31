import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArtifactRecord,
  computeMethodComparison,
  groupArtifactsByCorpus,
  inferCorpusName,
  mergeArtifacts,
  removeArtifactAt,
  sortArtifactEntries,
} from './artifactWorkspace';
import { analyzeFullBuffer, generateSyntheticBuffer } from './analyzer';

test('inferCorpusName derives folder name for corpora and defaults for single files', () => {
  assert.equal(inferCorpusName('ransom_set/sample1.bin', 'corpus'), 'ransom_set');
  assert.equal(inferCorpusName('single.log', 'file'), 'Einzeldateien');
  assert.equal(inferCorpusName('demo.bin', 'demo'), 'Demo-Korpus');
});

test('mergeArtifacts appends distinct artifacts without losing earlier entries and focuses first added', () => {
  const a1 = buildArtifactRecord('first.bin', new Uint8Array([1, 2, 3]), 'demo');
  const a2 = buildArtifactRecord('second.txt', new Uint8Array([65, 66, 67, 68]), 'file');
  const a3 = buildArtifactRecord('third.bin', new Uint8Array([9, 9]), 'corpus', 'corp_a/third.bin');

  const merged1 = mergeArtifacts([a1], [a2], 'append');
  assert.equal(merged1.list.length, 2);
  assert.equal(merged1.firstAddedIndex, 1);

  const merged2 = mergeArtifacts(merged1.list, [a3], 'append');
  assert.equal(merged2.list.length, 3);
  assert.equal(merged2.firstAddedIndex, 2);
  assert.equal(merged2.list[2].corpusName, 'corp_a');
});

test('mergeArtifacts deduplicates matching id in place and supports replace mode', () => {
  const a1 = buildArtifactRecord('first.bin', new Uint8Array([1, 2, 3]), 'file');
  const a1Updated = buildArtifactRecord('first.bin', new Uint8Array([4, 5, 6]), 'file');
  const a2 = buildArtifactRecord('second.bin', new Uint8Array([7, 8]), 'file');

  const deduped = mergeArtifacts([a1, a2], [a1Updated], 'append');
  assert.equal(deduped.list.length, 2);
  assert.deepEqual(Array.from(deduped.list[0].buffer), [4, 5, 6]);
  assert.equal(deduped.firstAddedIndex, 0);

  const replaced = mergeArtifacts([a1, a2], [a2], 'replace');
  assert.equal(replaced.list.length, 1);
  assert.equal(replaced.list[0].name, 'second.bin');
});

test('removeArtifactAt adjusts active index cleanly', () => {
  const a1 = buildArtifactRecord('a.bin', new Uint8Array([1]), 'demo');
  const a2 = buildArtifactRecord('b.bin', new Uint8Array([2]), 'demo');
  const a3 = buildArtifactRecord('c.bin', new Uint8Array([3]), 'demo');

  const removedBefore = removeArtifactAt([a1, a2, a3], 0, 2);
  assert.equal(removedBefore.list.length, 2);
  assert.equal(removedBefore.activeIndex, 1);

  const removedLast = removeArtifactAt([a1], 0, 0);
  assert.equal(removedLast.list.length, 0);
  assert.equal(removedLast.activeIndex, 0);
});

test('groupArtifactsByCorpus aggregates counts, sizes, and suspect flags per corpus', () => {
  const demo = generateSyntheticBuffer(12);
  const a1 = buildArtifactRecord('d1.bin', demo.buffer, 'demo');
  const a2 = buildArtifactRecord('f1.txt', new Uint8Array(2048).fill(65), 'corpus', 'logs/f1.txt');
  const s1 = analyzeFullBuffer(a1.buffer, a1.name, 2048, 2048, 'random_forest');
  const s2 = analyzeFullBuffer(a2.buffer, a2.name, 2048, 2048, 'random_forest');

  const groups = groupArtifactsByCorpus([a1, a2], [s1, s2]);
  assert.equal(groups.length, 2);
  const demoGroup = groups.find((g) => g.corpusName === 'Demo-Korpus');
  const logsGroup = groups.find((g) => g.corpusName === 'logs');
  assert.ok(demoGroup && logsGroup);
  assert.equal(demoGroup.totalSizeBytes, demo.buffer.byteLength);
  assert.equal(logsGroup.totalSizeBytes, 2048);
  assert.equal(logsGroup.suspectCount, 0);
});

test('computeMethodComparison compares multiple classifiers on the same artifact', () => {
  const demo = generateSyntheticBuffer(48);
  const summary = analyzeFullBuffer(demo.buffer, demo.fileName, 2048, 2048, 'random_forest');
  const comp = computeMethodComparison(summary, ['random_forest', 'logistic_regression', 'heuristic']);

  assert.equal(comp.rows.length, 3);
  assert.equal(comp.totalBlocks, summary.totalBlocks);
  assert.ok(comp.consensusPct >= 0 && comp.consensusPct <= 100);
  for (const row of comp.rows) {
    assert.equal(row.plaintextCount + row.compressedCount + row.encryptedCount, comp.totalBlocks);
  }
});

test('overlapping sliding window produces more blocks than non-overlapping window', () => {
  const demo = generateSyntheticBuffer(16);
  const noOverlap = analyzeFullBuffer(demo.buffer, demo.fileName, 2048, 2048, 'random_forest');
  const halfOverlap = analyzeFullBuffer(demo.buffer, demo.fileName, 2048, 1024, 'random_forest');
  assert.ok(halfOverlap.totalBlocks > noOverlap.totalBlocks);
});

test('sortArtifactEntries sorts by name, size, extension, and pushes missing ELDA scores last', () => {
  const a1 = buildArtifactRecord('file10.txt', new Uint8Array(100), 'file', 'file10.txt', 'C1', 1);
  const a2 = buildArtifactRecord('file2.aes', new Uint8Array(5000), 'file', 'file2.aes', 'C1', 2);
  const a3 = buildArtifactRecord('alpha.bin', new Uint8Array(500), 'file', 'alpha.bin', 'C2', 3);

  const sLow = analyzeFullBuffer(new Uint8Array(2048).fill(65), 'file10.txt', 2048, 2048, 'random_forest');
  const demo = generateSyntheticBuffer(24);
  const sHigh = analyzeFullBuffer(demo.buffer, 'file2.aes', 2048, 2048, 'random_forest');

  const entries = [
    { artifact: a1, index: 0, summary: sLow },
    { artifact: a2, index: 1, summary: sHigh },
    { artifact: a3, index: 2, summary: null },
  ];

  // Natural numeric German sort: alpha, file2, file10
  assert.deepEqual(
    sortArtifactEntries(entries, 'name', 'asc').map((e) => e.artifact.name),
    ['alpha.bin', 'file2.aes', 'file10.txt']
  );

  assert.deepEqual(
    sortArtifactEntries(entries, 'size', 'desc').map((e) => e.artifact.name),
    ['file2.aes', 'alpha.bin', 'file10.txt']
  );

  // Missing summary stays at the end for both desc and asc ELDA sorts
  const byEldaDesc = sortArtifactEntries(entries, 'elda', 'desc').map((e) => e.artifact.name);
  assert.equal(byEldaDesc[0], 'file2.aes');
  assert.equal(byEldaDesc[2], 'alpha.bin');

  const byEldaAsc = sortArtifactEntries(entries, 'elda', 'asc').map((e) => e.artifact.name);
  assert.equal(byEldaAsc[0], 'file10.txt');
  assert.equal(byEldaAsc[2], 'alpha.bin');

  assert.deepEqual(
    sortArtifactEntries(entries, 'extension', 'asc').map((e) => e.artifact.name),
    ['file2.aes', 'alpha.bin', 'file10.txt']
  );
});
