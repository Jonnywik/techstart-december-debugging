import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHostDraftStore } from '../src/client/host-drafts.ts';

test('fallback drafts stay isolated when a round changes effective tier', () => {
  const drafts = createHostDraftStore<string>();
  drafts.set('team-a', 'r1', 'tier one work', 1);
  drafts.set('team-a', 'r1', 'tier two work', 2);
  assert.equal(drafts.get('team-a', 'r1', 1), 'tier one work');
  assert.equal(drafts.get('team-a', 'r1', 2), 'tier two work');
});
