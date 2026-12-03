import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventStatePath, eventSubmission, eventSessionExpired } from '../src/client/event-ui.ts';

test('a removed seat ends the event session while permission and network errors do not', () => {
  assert.equal(eventSessionExpired(Object.assign(new Error('Join first'), { status: 401 })), true);
  assert.equal(eventSessionExpired(Object.assign(new Error('Only the driver can save'), { status: 403 })), false);
  assert.equal(eventSessionExpired(new TypeError('Failed to fetch')), false);
});

test('selected round is used in reads and partial identify submissions', () => {
  assert.equal(eventStatePath('r3'), '/api/state?roundId=r3');
  assert.deepEqual(eventSubmission('r3', 'identify', { location: 'page', symptom: 'broken', expected: 'works', actual: 'fails' }, [{ targetId: 'button', symptom: 'fails' }], { html: '', css: '', js: '' }), { roundId: 'r3', findings: [{ targetId: 'button', symptom: 'fails' }], report: { location: 'page', symptom: 'broken', expected: 'works', actual: 'fails' } });
});

test('guided and code submissions carry all three files for their selected round', () => {
  const files = { html: '<main>app</main>', css: 'main {}', js: 'run()' };
  const report = { cause: 'cause', fix: 'fix', prevention: 'prevention' };
  for (const mode of ['guided', 'code'] as const) {
    assert.deepEqual(eventSubmission('r5', mode, report, [], files), { roundId: 'r5', files, report });
  }
});
