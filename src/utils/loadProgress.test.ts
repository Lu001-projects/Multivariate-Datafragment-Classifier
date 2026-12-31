import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLoadPercent,
  createIdleProgress,
  formatByteSize,
  getAnalysisCacheKey,
} from './loadProgress';

test('formatByteSize formats bytes, kilobytes, and megabytes cleanly', () => {
  assert.equal(formatByteSize(0), '0 B');
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(2048), '2.0 KB');
  assert.equal(formatByteSize(1024 * 1024 * 2.5), '2.50 MB');
  assert.equal(formatByteSize(-10), '0 B');
});

test('computeLoadPercent maps reading to 0..45, analyzing to 45..100, and done to 100', () => {
  assert.equal(
    computeLoadPercent({
      phase: 'idle',
      processedFiles: 0,
      totalFiles: 5,
      processedBytes: 0,
      totalBytes: 1000,
    }),
    0
  );

  const midRead = computeLoadPercent({
    phase: 'reading',
    processedFiles: 2,
    totalFiles: 4,
    processedBytes: 500,
    totalBytes: 1000,
    includeAnalysis: true,
  });
  assert.equal(midRead, 23);

  const midAnalyze = computeLoadPercent({
    phase: 'analyzing',
    processedFiles: 2,
    totalFiles: 4,
    processedBytes: 500,
    totalBytes: 1000,
    includeAnalysis: true,
  });
  assert.equal(midAnalyze, 73);

  assert.equal(
    computeLoadPercent({
      phase: 'done',
      processedFiles: 4,
      totalFiles: 4,
      processedBytes: 1000,
      totalBytes: 1000,
    }),
    100
  );
});

test('computeLoadPercent clamps invalid ratios and handles zero total bytes', () => {
  assert.equal(
    computeLoadPercent({
      phase: 'analyzing',
      processedFiles: 99,
      totalFiles: 2,
      processedBytes: 5000,
      totalBytes: 100,
    }),
    100
  );

  const zeroBytes = computeLoadPercent({
    phase: 'reading',
    processedFiles: 1,
    totalFiles: 2,
    processedBytes: 0,
    totalBytes: 0,
    includeAnalysis: false,
  });
  assert.equal(zeroBytes, 50);
});

test('createIdleProgress and getAnalysisCacheKey produce deterministic values', () => {
  const idle = createIdleProgress();
  assert.equal(idle.phase, 'idle');
  assert.equal(idle.percent, 0);

  const key1 = getAnalysisCacheKey('art1', 2048, 2048, 'random_forest');
  const key2 = getAnalysisCacheKey('art1', 2048, 1024, 'random_forest');
  assert.notEqual(key1, key2);
  assert.equal(key1, 'art1::2048::2048::random_forest');
});
