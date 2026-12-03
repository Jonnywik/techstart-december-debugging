import { test } from 'node:test';
import assert from 'node:assert/strict';
import { highlight, type TokenKind } from '../src/client/highlight.ts';

type File = Parameters<typeof highlight>[0];
const join = (file: File, source: string) => highlight(file, source).map(token => token.text).join('');
const has = (file: File, source: string, kind: TokenKind, text: string) =>
  assert.ok(highlight(file, source).some(token => token.kind === kind && token.text === text), `${kind} ${text} in ${source}`);

const samples: Record<File, string[]> = {
  html: [
    '<!DOCTYPE html>\n<html lang="en">\n<head><style>.card { color: #fff; }</style></head>\n<body>\n  <!-- note -->\n  <input type=text disabled />\n  <p>1 < 2 &amp; "quoted"</p>\n  <script>const a = "</p>";</script>\n</body>\n</html>\n',
    '<div class="a', "<div title='x", '<!-- open', '<script>let x = `open', '<style>a { b: "', '<', '</', '<div <span>', '<a b= >', 'text\r\n<p\r\n  id="x">\r\n</p>\r\n',
  ],
  css: [
    '@media (max-width: 600px) {\n  .card > a:hover, #main { margin: -.5rem 0 10%; font-family: "Segoe UI", sans-serif; }\n}\n/* end */\n:root { --gap: 4px }\n',
    '/* open', '.a { content: "open', "a { b: 'x", '@', '\\', '}}{', '.a {\r\n  color: red;\r\n}\r\n',
  ],
  js: [
    'const total = items.reduce((sum, item) => sum + item.price * 1.5, 0); // total\n/* block */\nconst label = `Total: ${total}`;\nif (/https:\\/\\//.test(url)) { console.log("ok\\"", 0xff, 10n, café / 2); }\n',
    '/* open', "'open", '"open\\', '`open\nstill', '#!x @ \\ 😀', 'const a = 1;\r\n// b\r\nlet c = "d";\r\n',
  ],
};

for (const file of ['html', 'css', 'js'] as const) {
  test(`${file.toUpperCase()} tokens join back to the exact source`, () => {
    for (const source of ['', '\n', ...samples[file]]) assert.equal(join(file, source), source);
  });
}

test('HTML marks tag names, attribute names and quoted values', () => {
  has('html', '<div class="a">', 'tag', 'div');
  has('html', '<div class="a">', 'attr', 'class');
  has('html', '<div class="a">', 'string', '"a"');
  has('html', '<!-- <p> -->', 'comment', '<!-- <p> -->');
});

test('HTML colours style and script bodies as CSS and JavaScript', () => {
  const source = '<style>p { color: red; }</style><SCRIPT type="module">const a = 1;</SCRIPT><p>const</p>';
  has('html', source, 'property', 'color');
  has('html', source, 'keyword', 'const');
  assert.equal(highlight('html', source).filter(token => token.kind === 'keyword').length, 1);
});

test('CSS separates selectors, properties, values and at-rules', () => {
  has('css', 'color: red;', 'property', 'color');
  has('css', 'a:hover { margin: 1.5rem }', 'tag', 'a');
  has('css', 'a:hover { margin: 1.5rem }', 'property', 'margin');
  has('css', 'a:hover { margin: 1.5rem }', 'number', '1.5rem');
  has('css', '@media (max-width: 600px) { p { top: 0 } }', 'keyword', '@media');
  has('css', '@media (max-width: 600px) { p { top: 0 } }', 'property', 'max-width');
  has('css', '@media (max-width: 600px) { p { top: 0 } }', 'tag', 'p');
});

test('JavaScript marks keywords, strings, comments and numbers', () => {
  const source = "const x = 'y'; // z";
  has('js', source, 'keyword', 'const');
  has('js', source, 'string', "'y'");
  has('js', source, 'comment', '// z');
  has('js', 'x = 42;', 'number', '42');
  has('js', 'x = /\'\\//g; let y', 'keyword', 'let');
  has('js', 'a / b / c; // d', 'comment', '// d');
});
