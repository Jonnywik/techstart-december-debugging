import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewDocument } from '../src/client/preview.ts';

test('preview includes the three starter files with network blocked', () => {
  const result = previewDocument({ html: '<link rel="stylesheet" href="style.css"><script src="script.js"></script>', css: 'body { color: red }', js: 'console.log("ready")' });
  assert.match(result, /connect-src 'none'/);
  assert.match(result, /body \{ color: red \}/);
  assert.match(result, /console.log\("ready"\)/);
  assert.doesNotMatch(result, /src="script.js"|href="style.css"/);
});
