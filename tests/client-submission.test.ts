import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestForPayload, submissionSnapshot } from '../src/client/submission.ts';
import type { TeamState } from '../src/shared/event.ts';

test('navigator submits the saved files and driver submits local edits', () => {
  const saved = { html: 'saved', css: 'saved css', js: 'saved js' };
  const local = { code: '', files: { ...saved, html: 'local' }, baseVersion: 1, dirty: true };
  const state = { driverId: 'other', me: { id: 'me' }, draft: { code: '', files: saved, version: 1 } } as TeamState;
  assert.deepEqual(submissionSnapshot(state, local), { files: saved });
  assert.deepEqual(submissionSnapshot({ ...state, driverId: 'me' }, local), { files: local.files });
});

test('retry reuses request ID until the submission changes', () => {
  const first = requestForPayload(null, 'same', () => 'first');
  assert.equal(requestForPayload(first, 'same', () => 'new').key, 'first');
  assert.equal(requestForPayload(first, 'changed', () => 'new').key, 'new');
});
