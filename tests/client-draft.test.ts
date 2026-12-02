import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileDraft } from '../src/client/draft.ts';

test('polling preserves local edits and detects a changed server version', () => {
  assert.deepEqual(reconcileDraft({ code: 'local', baseVersion: 1, dirty: true }, { code: 'remote', version: 2 }), { code: 'local', baseVersion: 1, dirty: true, conflict: true });
  assert.deepEqual(reconcileDraft({ code: 'old', baseVersion: 1, dirty: false }, { code: 'remote', version: 2 }), { code: 'remote', baseVersion: 2, dirty: false, conflict: false });
});

test('polling keeps all dirty pilot files and flags a conflict', () => {
  const files = { html: 'local html', css: 'local css', js: 'local js' };
  const local = { code: '', files, baseVersion: 1, dirty: true };
  const remote = { code: '', files: { html: 'remote', css: '', js: '' }, version: 2 };
  assert.deepEqual(reconcileDraft(local, remote), { ...local, conflict: true });
  assert.deepEqual(reconcileDraft({ ...local, dirty: false }, remote).files, remote.files);
});
