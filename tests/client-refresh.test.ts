import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRefreshGate } from '../src/client/refresh.ts';

test('a poll started before a mutation cannot replace the newer snapshot', () => {
  const gate = createRefreshGate();
  const finishStaleRead = gate.beginRead();
  assert.ok(finishStaleRead);
  assert.equal(gate.beginRead(), undefined);

  const finishWrite = gate.beginWrite();
  assert.ok(finishWrite);
  assert.equal(gate.beginRead(), undefined);
  assert.equal(gate.beginWrite(), undefined);
  finishWrite();

  const finishFreshRead = gate.beginRead();
  assert.ok(finishFreshRead);
  assert.equal(finishStaleRead(), false);
  assert.equal(finishFreshRead(), true);
});
