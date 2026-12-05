import assert from 'node:assert/strict';
import test from 'node:test';
import { createSymptomMatcher } from '../src/server/runner/symptom-matches.ts';

const targets = [{ id: 'heading' }, { id: 'badge' }];
const symptoms = ['overlap', 'clipped', 'hidden'];
const bug = { id: 'bug-one', targetId: 'heading', symptom: 'overlap', clue: ['Inspect the heading.'] };

test('symptom aliases return the canonical criterion and clue', () => {
  const criterion = { ...bug, aliases: [{ targetId: 'badge', symptom: 'clipped' }] };
  const match = createSymptomMatcher([criterion], targets, symptoms);

  assert.equal(match('heading', 'overlap'), criterion);
  assert.equal(match('badge', 'clipped'), criterion);
  assert.equal(match('badge', 'overlap'), undefined);
  assert.equal(match('heading', 'Overlap'), undefined);
});

test('symptom aliases must use offered pairs and unambiguous criteria', () => {
  const conflictingPair = { targetId: 'badge', symptom: 'hidden' };
  const otherBug = { ...conflictingPair, id: 'bug-two' };

  for (const aliases of [null, {}, [null], [{ targetId: 'missing', symptom: 'clipped' }], [{ targetId: 'badge', symptom: 'missing' }]]) {
    assert.throws(() => createSymptomMatcher([{ ...bug, aliases }], targets, symptoms), /Invalid round criteria/);
  }

  assert.throws(() => createSymptomMatcher([{ ...bug, aliases: [conflictingPair] }, otherBug], targets, symptoms), /Ambiguous round criteria/);
  assert.equal(createSymptomMatcher([bug, otherBug], targets, symptoms)('badge', 'hidden'), otherBug);
});
