import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeFullBuffer,
  buildStratifiedOffsets,
  calculateELDA,
} from './analyzer';

/** Deterministic PRNG (Mulberry32) to simulate high-entropy encrypted bytes without flakiness. */
function makePseudoRandomBytes(length: number, seed = 0x12345678): Uint8Array {
  const buf = new Uint8Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    buf[i] = ((t ^ (t >>> 14)) >>> 0) & 0xff;
  }
  return buf;
}

test('buildStratifiedOffsets returns exact offsets for small buffers', () => {
  const res = buildStratifiedOffsets(10240, 2048, 2048, 512);
  assert.deepEqual(res.offsets, [0, 2048, 4096, 6144, 8192]);
  assert.equal(res.isSampled, false);
  assert.equal(res.estimatedTotalBlocks, 5);

  const single = buildStratifiedOffsets(12, 2048, 2048, 512);
  assert.deepEqual(single.offsets, [0]);
  assert.equal(single.isSampled, false);

  const empty = buildStratifiedOffsets(0, 2048, 2048, 512);
  assert.deepEqual(empty.offsets, []);
  assert.equal(empty.isSampled, false);
});

test('buildStratifiedOffsets caps large buffers while preserving header and tail', () => {
  const totalBytes = 6 * 1024 * 1024; // 6 MiB -> 3072 full 2 KiB blocks
  const blockSize = 2048;
  const stepSize = 2048;
  const maxBlocks = 512;

  const res = buildStratifiedOffsets(totalBytes, blockSize, stepSize, maxBlocks);
  assert.equal(res.isSampled, true);
  assert.equal(res.estimatedTotalBlocks, 3072);
  assert.equal(res.offsets.length, maxBlocks);
  assert.equal(res.offsets[0], 0);
  const lastStart = totalBytes - blockSize;
  assert.equal(res.offsets[res.offsets.length - 1], lastStart);

  // Strictly increasing offsets
  for (let i = 1; i < res.offsets.length; i++) {
    assert.ok(res.offsets[i] > res.offsets[i - 1]);
  }
});

test('analyzeFullBuffer handles tiny and HTML inputs cleanly with zero NaN values', () => {
  const tiny1 = analyzeFullBuffer(new Uint8Array([0x41]), 'one_byte.bin', 2048, 2048);
  assert.equal(tiny1.totalBlocks, 1);
  assert.equal(tiny1.isSampled, false);
  assert.ok(Number.isFinite(tiny1.averageEntropy));
  assert.ok(Number.isFinite(tiny1.elda.score));
  assert.ok(!Number.isNaN(tiny1.averageChi2));

  const tiny10 = analyzeFullBuffer(
    new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
    'ten_bytes.dat',
    2048,
    2048
  );
  assert.equal(tiny10.totalBlocks, 1);
  assert.ok(Number.isFinite(tiny10.averageRqi));
  assert.ok(Number.isFinite(tiny10.elda.score));

  const html =
    '<!doctype html><html><head><title>INDEX_SPLITS</title></head><body>' +
    '<table><tr><td>plain</td><td>compressed</td><td>encrypted</td></tr></table>'.repeat(80) +
    '</body></html>';
  const htmlBytes = new TextEncoder().encode(html);
  const htmlResult = analyzeFullBuffer(htmlBytes, 'INDEX_SPLITS.html', 2048, 2048);
  assert.ok(htmlResult.totalBlocks >= 1);
  assert.equal(htmlResult.isSampled, false);
  assert.ok(htmlResult.averageEntropy < 6.0);
  assert.ok(Number.isFinite(htmlResult.elda.score));
  assert.equal(htmlResult.plaintextPercentage, 100);
});

test('analyzeFullBuffer samples 5 MB random buffer rapidly without NaN', () => {
  const size = 5 * 1024 * 1024;
  const buf = makePseudoRandomBytes(size);
  const start = Date.now();
  const res = analyzeFullBuffer(buf, 'large_random.aes', 2048, 2048, 'random_forest');
  const elapsedMs = Date.now() - start;

  assert.equal(res.isSampled, true);
  assert.equal(res.totalBlocks, 512);
  assert.ok(res.estimatedFileBlocks && res.estimatedFileBlocks > 512);
  assert.ok(elapsedMs < 15000, `Expected <15s, took ${elapsedMs}ms`);
  assert.ok(Number.isFinite(res.averageEntropy) && res.averageEntropy > 7.5);
  assert.ok(Number.isFinite(res.averageChi2));
  assert.ok(Number.isFinite(res.averageRqi));
  assert.ok(Number.isFinite(res.elda.score) && res.elda.score >= 0 && res.elda.score <= 100);
});

test('calculateELDA on 5 MB random buffer returns finite 0..100 score quickly', () => {
  const buf = makePseudoRandomBytes(5 * 1024 * 1024, 0xabcdef01);
  const start = Date.now();
  const elda = calculateELDA(buf, 'encrypted_dump.enc');
  const elapsedMs = Date.now() - start;

  assert.ok(elapsedMs < 10000, `Expected <10s, took ${elapsedMs}ms`);
  assert.ok(Number.isFinite(elda.score) && elda.score >= 0 && elda.score <= 100);
  assert.ok(Number.isFinite(elda.diagnostics.globalEntropy));
  assert.ok(Number.isFinite(elda.diagnostics.markovH1));
  assert.ok(Number.isFinite(elda.diagnostics.ratioBody));
  assert.ok(Number.isFinite(elda.diagnostics.share4KiBGe75));
});
