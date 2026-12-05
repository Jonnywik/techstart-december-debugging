import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { grade, loadRound, preflightGrader } from '../src/server/runner/index.ts';

test('guided rounds require a valid checks sidecar', async () => {
  const original = process.cwd();
  const dir = await mkdtemp(join(tmpdir(), 'guided-fixture-'));
  try {
    process.chdir(dir);
    const folder = 'tier1/r4-iskolib';
    await mkdir(join('content', folder), { recursive: true });
    await mkdir(join('private', folder), { recursive: true });
    const symptoms = ['overlap', 'clipped', 'wrong-color'];
    const bugs = symptoms.map((symptom, index) => ({ id: `b${index + 1}`, targetId: 'target', symptom, clue: ['clue'] }));
    await writeFile(join('content', folder, 'round.json'), JSON.stringify({ id: 't1-r4', tier: 1, round: 4, mode: 'guided', bugCount: 3, app: 'test', brief: 'test', targets: [{ id: 'target', label: 'test', selector: 'p' }], symptoms }));
    await writeFile(join('private', folder, 'key.json'), JSON.stringify({ id: 't1-r4', bugs }));
    for (const file of ['index.html', 'style.css', 'script.js']) await writeFile(join('content', folder, file), '');
    await assert.rejects(loadRound(1, 'r4', 'unused'), /guided checks.*tier1\/r4-iskolib/i);
    await writeFile(join('private', folder, 'guided-checks.json'), '{');
    await assert.rejects(loadRound(1, 'r4', 'unused'), /guided checks.*tier1\/r4-iskolib/i);
  } finally {
    process.chdir(original);
    await rm(dir, { recursive: true, force: true });
  }
});

test('a check exception is incorrect and later checks run', { skip: process.env.SYNTHETIC_DOCKER_TEST !== '1', timeout: 60000 }, async () => {
  const profile = process.env.PILOT_SECCOMP_PROFILE || join(tmpdir(), 'techstart-playwright-v1.64.1-seccomp.json');
  await preflightGrader(profile);
  assert.equal(await grade({ html: '<p>synthetic</p>', css: '', js: '' }, ['throw new Error("synthetic")', 'return true;', 'return true;'], profile), 2);
});
