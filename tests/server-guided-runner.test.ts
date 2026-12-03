import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { grade, loadRound } from '../src/server/runner/index.ts';
import type { CodeFiles } from '../src/shared/event.ts';

test('guided authored fixes pass their own behavior checks', { skip: process.env.TRUSTED_RUNNER_TEST !== '1', timeout: 600000 }, async () => {
  const profile = join(tmpdir(), 'techstart-playwright-v1.64.1-seccomp.json');
  for (const [round, folder] of [['r4', 'r4-iskolib'], ['r5', 'r5-hatipay']] as const) {
    const pack = await loadRound(1, round, profile);
    const key = JSON.parse(await readFile(join('private', 'tier1', folder, 'key.json'), 'utf8'));
    const apply = (bugs: typeof key.bugs): CodeFiles => {
      const files = { ...pack.public.starter };
      for (const { fix } of bugs) {
        const name = ({ 'index.html': 'html', 'style.css': 'css', 'script.js': 'js' } as Record<string, keyof CodeFiles>)[fix.file];
        assert.ok(name && files[name].split(fix.find).length === 2);
        files[name] = files[name].replace(fix.find, fix.replace);
      }
      return files;
    };
    assert.equal(await pack.private.grade(pack.public.starter), 0);
    assert.equal(await pack.private.grade(apply(key.bugs)), 3);
    const checks = JSON.parse(await readFile(join('private', 'tier1', folder, 'guided-checks.json'), 'utf8'));
    for (const bug of key.bugs) {
      const files = apply([bug]);
      assert.equal(await pack.private.grade(files), 1);
      assert.equal(await grade(files, Array(3).fill(checks[bug.id]), profile), 3);
    }
  }
});
