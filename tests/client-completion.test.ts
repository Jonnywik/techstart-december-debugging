import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeCompletions } from '../src/client/completion.ts';

test('HTML completion replaces a partial tag without touching its attributes or brackets', () => {
  const code = '<buttn type="button">';
  const result = codeCompletions('html', code, 4);
  assert.equal(result?.from, 1);
  assert.equal(result?.to, 6);
  assert.equal(result?.options[0].insert, 'button');
  assert.equal(codeCompletions('html', '<p>button', 9), null);
  assert.equal(codeCompletions('html', '<div class="bu', 14), null);
  assert.ok(codeCompletions('html', '<b', 2, true)?.options.length);
  assert.equal(codeCompletions('html', '<b', 2), null);
  const attribute = codeCompletions('html', '<button aria-l', 14)?.options[0];
  assert.deepEqual(attribute, { label: 'aria-label', insert: 'aria-label=""', caret: 'aria-label="'.length });
});

test('CSS completion suggests properties and values in a rule and leaves existing punctuation alone', () => {
  assert.equal(codeCompletions('css', '.card { dis', 11)?.options[0].insert, 'display: ');
  assert.equal(codeCompletions('css', '.card { dis: grid }', 11)?.options[0].insert, 'display');
  assert.equal(codeCompletions('css', '.card { display: gr', 19)?.options[0].insert, 'grid');
  assert.equal(codeCompletions('css', '.display', 8), null);
  const longRule = `.card { ${'color: red; '.repeat(50)}dis`;
  assert.equal(codeCompletions('css', longRule, longRule.length)?.options[0].insert, 'display: ');
});

test('JavaScript call completions put the caret inside parentheses and reuse existing parentheses', () => {
  assert.deepEqual(codeCompletions('js', 'document.q', 10)?.options[0], {
    label: 'document.querySelector', insert: 'document.querySelector()', caret: 'document.querySelector('.length,
  });
  assert.equal(codeCompletions('js', 'console.lo("existing")', 10)?.options[0].insert, 'console.log');
  assert.equal(codeCompletions('js', 'console.log()', 13), null);
});
