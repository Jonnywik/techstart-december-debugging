import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as preview from '../src/client/preview.ts';
const { previewDocument } = preview;

test('preview includes the three starter files with network blocked', () => {
  const result = previewDocument({ html: '<link rel="stylesheet" href="style.css"><script src="script.js"></script>', css: 'body { color: red }', js: 'console.log("ready")' });
  assert.match(result, /connect-src 'none'/);
  assert.match(result, /body \{ color: red \}/);
  assert.match(result, /console.log\("ready"\)/);
  assert.doesNotMatch(result, /src="script.js"|href="style.css"/);
});

test('only the active sandboxed preview can report logs and inspected elements', () => {
  const frame = {} as Window;
  const message = (data: unknown, source: Window | null = frame, origin = 'null') => ({ data, source, origin });
  assert.equal(typeof preview.readPreviewMessage, 'function');
  const read = (event: ReturnType<typeof message>) => preview.readPreviewMessage(event, frame);

  assert.deepEqual(read(message({ type: 'preview-log', level: 'error', text: 'a'.repeat(510) })), { type: 'preview-log', level: 'error', text: 'a'.repeat(500) });
  assert.deepEqual(read(message({ type: 'preview-element', html: '<button id="run">', styles: 'display: flex;\ncolor: blue;' })), {
    type: 'preview-element', html: '<button id="run">', styles: 'display: flex;\ncolor: blue;',
  });
  assert.equal(read(message({ type: 'preview-element', html: '<div>', styles: [] })), null);
  assert.equal(read(message({ type: 'preview-log', level: 'other', text: 'test' })), null);
  assert.equal(read(message({ type: 'preview-log', level: 'log', text: 'test' }, {} as Window)), null);
  assert.equal(read(message({ type: 'preview-log', level: 'log', text: 'test' }, frame, 'https://example.com')), null);
  assert.equal(preview.readPreviewMessage(message({ type: 'preview-log', level: 'log', text: 'test' }, null), null), null);
});
