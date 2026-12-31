import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSample, MAX_DIRECT_READ_BYTES } from './fileSample';

test('readFileSample reads small blobs completely without sampling', async () => {
  const payload = new Uint8Array(4096);
  payload.fill(0x41);
  const blob = new Blob([payload]);
  const res = await readFileSample(blob, 2048, 2048, 'small.txt');

  assert.equal(res.isSampled, false);
  assert.equal(res.originalSize, 4096);
  assert.equal(res.buffer.byteLength, 4096);
  assert.equal(res.estimatedTotalBlocks, 2);
  assert.equal(res.buffer[0], 0x41);
});

test('readFileSample slices large blobs into stratified header/interior/tail chunks', async () => {
  const totalSize = MAX_DIRECT_READ_BYTES + 2 * 1024 * 1024; // 6 MiB
  const big = new Uint8Array(totalSize);
  big[0] = 0x50; // Header marker
  big[totalSize - 1] = 0x99; // Tail marker
  const blob = new Blob([big]);

  const res = await readFileSample(blob, 2048, 2048, 'huge.bin');

  assert.equal(res.isSampled, true);
  assert.equal(res.originalSize, totalSize);
  assert.ok(res.buffer.byteLength < totalSize, 'Sample should be much smaller than full 6 MiB blob');
  assert.ok(res.buffer.byteLength > 512 * 1024, 'Sample should include header, interior, and tail');
  assert.equal(res.buffer[0], 0x50, 'Header byte must be preserved');
  assert.equal(res.buffer[res.buffer.byteLength - 1], 0x99, 'Tail byte must be preserved');
  assert.equal(res.estimatedTotalBlocks, Math.ceil(totalSize / 2048));
});
