import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadRound } from '../src/server/runner/index.ts';
import type { CodeFiles } from '../src/shared/event.ts';

const directory = join('private', 'tier3', 'r2-techstart-todo');
const profile = process.env.PILOT_SECCOMP_PROFILE || join(tmpdir(), 'techstart-playwright-v1.64.1-seccomp.json');
const trusted = process.env.TRUSTED_RUNNER_TEST === '1';
const fileNames = { 'index.html': 'html', 'style.css': 'css', 'script.js': 'js' } as const;
type Patch = { file: keyof typeof fileNames; find: string; replace: string };
type Variant = { bug: number; patches: Patch[] };

function apply(starter: CodeFiles, patches: Patch[], label: string): CodeFiles {
  const files = { ...starter };
  for (const patch of patches) {
    const name = fileNames[patch.file];
    assert.ok(name && files[name].split(patch.find).length === 2, `${label}: patch must match once`);
    files[name] = files[name].replace(patch.find, () => patch.replace);
  }
  return files;
}

async function load() {
  const pack = await loadRound(3, 'r2', profile);
  const gradeChecks = pack.private.gradeChecks;
  assert.ok(gradeChecks, 'To-Do requires behavior checks');
  const key = JSON.parse(await readFile(join(directory, 'key.json'), 'utf8')) as { bugs: { fix: Patch }[] };
  return { starter: pack.public.starter, bugs: key.bugs, gradeChecks };
}

function expectedVerdicts(count: number, passingBug = 0) {
  return Array.from({ length: count }, (_, index) => index + 1 === passingBug ? 'passed' : 'incorrect');
}

test('To-Do starter, single reference fixes, and all reference fixes grade independently', { skip: !trusted, timeout: 300000 }, async t => {
  const { starter, bugs, gradeChecks } = await load();
  assert.deepEqual(await gradeChecks(starter), expectedVerdicts(bugs.length), 'starter');
  for (const [index, bug] of bugs.entries()) {
    const label = `reference fix ${index + 1}`;
    await t.test(label, async () => {
      const files = apply(starter, [bug.fix], label);
      assert.deepEqual(await gradeChecks(files), expectedVerdicts(bugs.length, index + 1), label);
    });
  }
  const all = apply(starter, bugs.map(bug => bug.fix), 'all reference fixes');
  assert.deepEqual(await gradeChecks(all), bugs.map(() => 'passed'), 'all reference fixes');
});

test('To-Do alternate and incomplete fixes receive the expected verdicts', { skip: !trusted, timeout: 300000 }, async t => {
  const { starter, bugs, gradeChecks } = await load();
  const fixtures = JSON.parse(await readFile(join(directory, 'grading-fixtures.json'), 'utf8')) as {
    alternates: Variant[];
    incomplete: Variant[];
  };
  for (const kind of ['alternates', 'incomplete'] as const) {
    const variants = fixtures[kind];
    assert.deepEqual(variants.map(variant => variant.bug), bugs.map((_, index) => index + 1), kind);
    for (const variant of variants) {
      const label = `${kind} fix ${variant.bug}`;
      await t.test(label, async () => {
        const files = apply(starter, variant.patches, label);
        const passingBug = kind === 'alternates' ? variant.bug : 0;
        assert.deepEqual(await gradeChecks(files), expectedVerdicts(bugs.length, passingBug), label);
      });
    }
  }
});
