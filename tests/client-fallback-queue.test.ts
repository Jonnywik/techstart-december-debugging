import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFallbackQueue } from '../src/client/fallback-queue.ts';

const payload = {
  teamId: 'team-1', roundId: 'r2', requestId: 'receipt-abc', verified: true,
  receivedAt: '2026-12-04T08:00:00.000Z', reason: 'Service outage',
  report: { cause: 'Timeout', fix: 'Saved locally', prevention: 'Retry' },
  files: { html: '<main>work</main>', css: '', js: '' },
};

test('parses fallback payloads while preserving request IDs and snapshots', () => {
  assert.deepEqual(parseFallbackQueue(JSON.stringify([payload])), [payload]);
});

test('rejects invalid payload structure and excessive record counts', () => {
  assert.throws(() => parseFallbackQueue(JSON.stringify([{ ...payload, requestId: '' }])), /record 1/i);
  assert.throws(() => parseFallbackQueue(JSON.stringify(Array.from({ length: 101 }, () => payload))), /100/i);
});

test('rejects files above the import byte limit before parsing', () => {
  assert.throws(() => parseFallbackQueue(' '.repeat(1_000_001)), /1 MB/i);
});
