import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHostDraftStore, createLatestRead } from '../src/client/host-drafts.ts';
import { clearConnectionError } from '../src/client/event-ui.ts';

test('fallback drafts and retry identities stay isolated until cleared', () => {
  const store = createHostDraftStore<{ text: string; request: string }>();
  store.set('team-a', 'r1', { text: 'unfinished', request: 'retry-key' });
  store.set('team-a', 'r2', { text: 'other', request: 'other-key' });
  assert.equal(store.get('team-a', 'r1')?.request, 'retry-key');
  assert.equal(store.get('team-b', 'r1'), undefined);
  store.delete('team-a', 'r1');
  assert.equal(store.get('team-a', 'r2')?.text, 'other');
  store.clear();
  assert.equal(store.get('team-a', 'r2'), undefined);
});

test('older requests cannot replace the latest round or request', () => {
  const read = createLatestRead();
  const first = read();
  const second = read();
  assert.equal(first(), false);
  assert.equal(second(), true);
  read();
  assert.equal(second(), false);
});

test('successful refresh only clears connection errors', () => {
  assert.equal(clearConnectionError('Connection issue: offline'), '');
  assert.equal(clearConnectionError('Save rejected'), 'Save rejected');
});
