import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreRoundOne } from '../src/server/scoring.ts';

test('Round 1 uses accepted time, accuracy, and its seven-minute speed window', () => {
  const opensAt = new Date('2026-12-19T07:10:00.000Z');
  assert.deepEqual(scoreRoundOne(5, opensAt, opensAt), { accuracy: 8, speed: 2, score: 10 });
  assert.deepEqual(scoreRoundOne(1, opensAt, new Date('2026-12-19T07:13:30.000Z')), { accuracy: 1.6, speed: 0.2, score: 1.8 });
  assert.deepEqual(scoreRoundOne(5, opensAt, new Date('2026-12-19T07:17:00.000Z')), { accuracy: 8, speed: 0, score: 8 });
  assert.deepEqual(scoreRoundOne(0, opensAt, new Date('2026-12-19T07:30:00.000Z')), { accuracy: 0, speed: 0, score: 0 });
  assert.throws(() => scoreRoundOne(6, opensAt, opensAt));
  assert.throws(() => scoreRoundOne(1, opensAt, new Date('invalid')));
});
