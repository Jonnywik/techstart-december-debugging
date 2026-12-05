import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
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

test('preview size reports are validated and clamped', () => {
  const frame = {} as Window;
  const read = (height: unknown, source = frame, origin = 'null') => preview.readPreviewMessage({ data: { type: 'preview-size', height }, source, origin }, frame);

  assert.deepEqual(read(1400), { type: 'preview-size', height: 1400 });
  assert.deepEqual(read(1), { type: 'preview-size', height: 200 });
  assert.deepEqual(read(1e9), { type: 'preview-size', height: 4000 });
  for (const height of [Number.NaN, Number.POSITIVE_INFINITY, '900', undefined]) assert.equal(read(height), null);
  assert.equal(read(900, {} as Window), null);
  assert.equal(read(900, frame, 'https://example.com'), null);
});

test('auto-fit keeps the entire preview visible without upscaling', () => {
  assert.equal(preview.previewScale(2000, 1000, 768), 1);
  assert.equal(preview.previewScale(512, 1000, 768), 0.5);
  assert.equal(preview.previewScale(1024, 576, 1152), 0.5);
  assert.equal(preview.previewScale(1024, 310, 4000), 0.0775);
  assert.equal(preview.previewScale(256, 600, 768), 0.25);
});

test('zoom buttons jump to the next preset from a preset, custom value, or Fit', () => {
  assert.equal(preview.stepPreviewZoom(100, 'in'), 125);
  assert.equal(preview.stepPreviewZoom(100, 'out'), 75);
  assert.equal(preview.stepPreviewZoom(83.5, 'in'), 100);
  assert.equal(preview.stepPreviewZoom(83.5, 'out'), 75);
  assert.equal(preview.stepPreviewZoom(24, 'in'), 25);
  assert.equal(preview.stepPreviewZoom(25, 'out'), undefined);
  assert.equal(preview.stepPreviewZoom(200, 'in'), undefined);
});

test('custom preview zoom preserves valid percentages and clamps to the zoom range', () => {
  assert.equal(preview.parsePreviewZoom('83.5'), 83.5);
  assert.equal(preview.parsePreviewZoom('4'), 25);
  assert.equal(preview.parsePreviewZoom('240'), 200);
  for (const value of ['', ' ', 'invalid', 'Infinity']) assert.equal(preview.parsePreviewZoom(value), undefined);
});

test('vh units stay pinned to the 768px viewport', () => {
  const result = previewDocument({ html: '<link rel="stylesheet" href="style.css">', css: 'body { min-height: 100vh; margin-top: -5dvh; height: calc(50svh - 2px) }', js: '' });
  assert.match(result, /body \{ min-height: 768px; margin-top: -38.4px; height: calc\(384px - 2px\) \}/);
});

test('viewport pinning preserves CSS text, asset names, and identifiers', () => {
  const css = '/* 10vh */ .case-10vh { --gap-10vh: 5lvh; content: "100vh"; background: url("a)10vh.png"), url(asset-10vh.png); height: 100vh; }';
  const result = previewDocument({ html: '<link rel="stylesheet" href="style.css">', css, js: '' });
  assert.ok(result.includes('/* 10vh */ .case-10vh { --gap-10vh: 38.4px; content: "100vh"; background: url("a)10vh.png"), url(asset-10vh.png); height: 768px; }'));
});

test('inlining preserves dollar characters in submitted CSS and JavaScript', () => {
  const css = 'body::after { content: "$&"; }';
  const js = 'console.log("$$")';
  const result = previewDocument({ html: '<link rel="stylesheet" href="style.css"><script src="script.js"></script>', css, js });
  assert.ok(result.includes(css));
  assert.ok(result.includes(js));
});

test('resizing the frame never produces another size report, so the height cannot grow by itself', () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(previewDocument({ html: '', css: '', js: '' }))![1];
  const listeners: Record<string, (() => void)[]> = {};
  const sent: number[] = [];
  let viewport = 768;
  let extra = 100;
  let observed = () => {};
  let queued: (() => void) | undefined;
  // Worst case: content that is always taller than the viewport it is given.
  const child = { getClientRects: () => [1], getBoundingClientRect: () => ({ bottom: viewport + extra }) };
  runInNewContext(script, {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    parent: { postMessage: (message: { height: number }) => sent.push(message.height) },
    addEventListener: (type: string, listener: () => void) => {
      listeners[type] ??= [];
      listeners[type].push(listener);
    },
    document: { body: { children: [child] } },
    getComputedStyle: () => ({}),
    scrollY: 0,
    requestAnimationFrame: (run: () => void) => { queued = run; return 1; },
    cancelAnimationFrame: () => { queued = undefined; },
    ResizeObserver: class { constructor(run: () => void) { observed = run; } observe() {} },
  });
  const flush = () => { const run = queued; queued = undefined; run?.(); };
  const emit = (type: string) => { for (const listener of listeners[type] ?? []) listener(); flush(); };

  emit('load');
  assert.deepEqual(sent, [868]);
  for (let round = 0; round < 20; round++) {
    viewport = sent.at(-1)!;
    emit('resize');
    observed();
    flush();
  }
  assert.deepEqual(sent, [868]);
  extra = 150;
  observed();
  flush();
  assert.deepEqual(sent, [868, 1018]);
});
