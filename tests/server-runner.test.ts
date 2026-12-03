import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grade, loadPilot, loadRound, validateJob, validateResult } from '../src/server/runner/index.ts';
import { ROUNDS, type Tier } from '../src/shared/rounds.ts';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

test('all authored packs expose only public metadata and load protected grading', { skip: process.env.TRUSTED_RUNNER_TEST !== '1' }, async () => {
  for (const tier of [1, 2, 3] as Tier[]) for (const round of ROUNDS) {
    const pack = await loadRound(tier, round.id, 'missing');
    assert.equal(pack.public.id, `t${tier}-${round.id}`);
    assert.equal(pack.public.tier, tier);
    assert.equal(pack.public.round, Number(round.id[1]));
    assert.equal(pack.public.bugCount, round.bugCount);
    assert.equal(pack.public.mode, tier === 1 ? (round.id === 'r4' || round.id === 'r5' ? 'guided' : 'identify') : 'code');
    assert.deepEqual(Object.keys(pack.public).sort(), (tier === 1 ? ['id', 'tier', 'round', 'app', 'mode', 'bugCount', 'brief', 'starter', 'targets', 'symptoms'] : ['id', 'tier', 'round', 'app', 'mode', 'bugCount', 'brief', 'starter']).sort());
    assert.deepEqual(Object.keys(pack.public.starter).sort(), ['css', 'html', 'js']);
    for (const target of pack.public.targets ?? []) assert.deepEqual(Object.keys(target).sort(), ['id', 'label', 'selector']);
    assert.equal(pack.private.criteria.length, round.bugCount);
    if (tier === 1) {
      for (const criterion of pack.private.criteria) {
        assert.equal(pack.private.match(criterion.targetId as string, criterion.symptom as string)?.id, criterion.id);
        for (const clue of criterion.clue ?? []) assert.equal(JSON.stringify(pack.public).includes(clue), false);
      }
      assert.equal(pack.private.match('not-a-target', 'not-a-symptom'), undefined);
      if (pack.public.mode === 'identify') await assert.rejects(pack.private.grade(pack.public.starter));
    }
  }
});

test('runner accepts three and four checks and bounds results to job size', () => {
  const files = { html: '', css: '', js: '' };
  for (const count of [3, 4]) {
    assert.doesNotThrow(() => validateJob(files, Array(count).fill('return true;')));
    assert.equal(validateResult(String(count), count), count);
    assert.throws(() => validateResult(String(count + 1), count));
  }
});

test('runner rejects malformed and oversized jobs and results', () => {
  const files = { html: '<p>ok</p>', css: '', js: '' };
  assert.doesNotThrow(() => validateJob(files, Array(5).fill('return true;')));
  assert.throws(() => validateJob({ ...files, js: 'x'.repeat(100001) }, Array(5).fill('return true;')));
  assert.throws(() => validateJob(files, ['return true;']));
  assert.throws(() => validateJob(files, Array(5).fill('')));
  assert.equal(validateResult('3\n'), 3);
  for (const result of ['-1', '6', '1.5', '1 extra', '', 'NaN']) assert.throws(() => validateResult(result));
});

test('runner rejects invalid schedule and profile', async () => {
  await assert.rejects(loadPilot('invalid', 'invalid', 'missing'));
  await assert.rejects(grade({ html: '', css: '', js: '' }, Array(5).fill('return true;'), 'missing'));
});

test('authored fixes score independently', { skip: process.env.TRUSTED_RUNNER_TEST !== '1' }, async () => {
  const pilot = await loadPilot('2026-12-19T07:10:00Z', '2026-12-19T08:05:00Z', join(tmpdir(), 'techstart-playwright-v1.64.1-seccomp.json'));
  const key = JSON.parse(await readFile('private/tier2/r1-kapestart-pos/key.json', 'utf8'));
  const apply = (bugs: any[]) => {
    const files = { ...pilot.starter };
    for (const { fix } of bugs) {
      const name = ({ 'index.html': 'html', 'style.css': 'css', 'script.js': 'js' } as const)[fix.file as 'index.html' | 'style.css' | 'script.js'];
      assert.ok(name && files[name].split(fix.find).length === 2);
      files[name] = files[name].replace(fix.find, fix.replace);
    }
    return files;
  };
  assert.equal(await pilot.grade(pilot.starter), 0);
  assert.equal(await pilot.grade(apply(key.bugs)), 5);
  assert.equal(await pilot.grade(apply([key.bugs[0]])), 1);
});

test('pilot process grades a real HTTP submission', { skip: process.env.TRUSTED_RUNNER_TEST !== '1', timeout: 60000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'techstart-http-'));
  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = (probe.address() as import('node:net').AddressInfo).port;
  await new Promise<void>(resolve => probe.close(() => resolve()));
  const base = `http://127.0.0.1:${port}`;
  const configuredHostSecret = 'test-secret';
  const child = spawn(process.execPath, ['src/server/main.ts', '--pilot'], { env: { ...process.env, PORT: String(port), DEBUG_DB_PATH: join(dir, 'pilot.sqlite'), DEBUG_HOST_SECRET: configuredHostSecret, PILOT_OPENS_AT: '2020-01-01T00:00:00Z', PILOT_LOCKS_AT: '2099-01-01T00:00:00Z' }, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  let startupLog = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => { startupLog += chunk; });
  const call = async (path: string, body?: unknown, cookie?: string) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json', origin: base }), ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    assert.equal(response.status, 200);
    return { data: await response.json() as any, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  try {
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) { try { await fetch(base + '/api/state'); ready = true; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    assert.ok(ready, 'pilot did not start');
    for (const route of ['/', '/host', '/projection']) {
      const page = await fetch(base + route);
      assert.equal(page.status, 200, route);
      assert.match(await page.text(), /Debug Detectives/);
    }
    const host = await call('/api/host/login', { secret: configuredHostSecret });
    let member: Awaited<ReturnType<typeof call>> | undefined;
    for (let i = 0; i < 3; i++) {
      const person = await call('/api/join', { code: 'TECHSTART-DEMO', name: `Member ${i}`, email: `member${i}@example.com` });
      await call('/api/ready', { ready: true }, person.cookie);
      member ??= person;
    }
    await call('/api/host/start', {}, host.cookie);
    const state = await call('/api/state', undefined, member?.cookie);
    await call('/api/submit', { requestId: 'smoke', roundId: 'r1', report: { cause: 'c', fix: 'f', prevention: 'p' }, files: state.data.round.starter }, member?.cookie);
    let submission: { status: string; correct?: number } = { status: 'pending' };
    for (let i = 0; i < 100; i++) {
      submission = (await call('/api/host', undefined, host.cookie)).data.teams[0].latestSubmission;
      if (submission.status !== 'pending') break;
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    assert.equal(submission.status, 'graded');
    assert.equal(submission.correct, 0);
    assert.match(startupLog, /Facilitator:/);
    assert.equal(startupLog.includes(configuredHostSecret), false);
  } finally {
    if (child.exitCode === null) { child.kill(); await new Promise(resolve => child.once('exit', resolve)); }
    await rm(dir, { recursive: true, force: true });
  }
});
