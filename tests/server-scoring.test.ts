import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreRound, scoreRoundOne } from '../src/server/scoring.ts';
import { ROUNDS, scheduleFrom } from '../src/shared/rounds.ts';

test('catalog and schedule use the approved event rules', () => {
  assert.deepEqual(ROUNDS.map(r => r.weight), [10, 15, 20, 25, 30]);
  assert.deepEqual(ROUNDS.map(r => r.bugCount), [5, 4, 4, 3, 3]);
  assert.deepEqual(ROUNDS.map(r => r.speedMinutes), [7, 9, 11, 12, 12]);
  const schedule = scheduleFrom(new Date('2026-12-19T07:10:00Z'));
  assert.deepEqual(schedule.rounds.map(r => r.opensAt.toISOString()), ['2026-12-19T07:10:00.000Z', '2026-12-19T07:17:00.000Z', '2026-12-19T07:26:00.000Z', '2026-12-19T07:37:00.000Z', '2026-12-19T07:49:00.000Z']);
  assert.equal(schedule.locksAt.toISOString(), '2026-12-19T08:05:00.000Z');
});

test('generic score handles partial accuracy, speed eligibility and penalties', () => {
  const open = new Date('2026-12-19T07:17:00Z');
  const half = new Date(open.getTime() + 270000);
  assert.deepEqual(scoreRound('r2', 3, open, half), { accuracy: 9, speed: 1.125, score: 10.125 });
  assert.equal(scoreRound('r2', 4, open, new Date(open.getTime() + 600000)).score, 12);
  assert.equal(scoreRound('r2', 0, open, half).score, 0);
  assert.equal(scoreRound('r2', 3, open, half, 20).score, 0);
  assert.deepEqual(scoreRound('r2', 3, open, half, 0, false), { accuracy: 9, speed: 0, score: 9 });
  assert.throws(() => scoreRound('r2', 5, open, half));
  assert.throws(() => scoreRound('r2', 3, open, half, -1));
});

test('Round 1 uses accepted time, accuracy, and its seven-minute speed window', () => {
  const opensAt = new Date('2026-12-19T07:10:00.000Z');
  assert.deepEqual(scoreRoundOne(5, opensAt, opensAt), { accuracy: 8, speed: 2, score: 10 });
  assert.deepEqual(scoreRoundOne(1, opensAt, new Date('2026-12-19T07:13:30.000Z')), { accuracy: 1.6, speed: 0.2, score: 1.8 });
  assert.deepEqual(scoreRoundOne(5, opensAt, new Date('2026-12-19T07:17:00.000Z')), { accuracy: 8, speed: 0, score: 8 });
  assert.deepEqual(scoreRoundOne(0, opensAt, new Date('2026-12-19T07:30:00.000Z')), { accuracy: 0, speed: 0, score: 0 });
  assert.throws(() => scoreRoundOne(6, opensAt, opensAt));
  assert.throws(() => scoreRoundOne(1, opensAt, new Date('invalid')));
});
