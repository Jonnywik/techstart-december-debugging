import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../src/server/app.ts';
import { loadRound } from '../src/server/runner/index.ts';
import { ROUNDS, scheduleFrom } from '../src/shared/rounds.ts';

const smoke = process.argv.includes('--smoke');
assert.ok(process.argv.slice(2).every(arg => arg === '--smoke'), 'Only --smoke is supported');
const count = smoke ? 12 : 250;
const teamCount = smoke ? 3 : Math.ceil(count / 7);
const dir = await mkdtemp(join(tmpdir(), 'techstart-rehearsal-'));
const secret = randomBytes(32).toString('hex');
const profile = process.env.PILOT_SECCOMP_PROFILE || join(tmpdir(), 'techstart-playwright-v1.64.1-seccomp.json');
const schedule = scheduleFrom(new Date('2026-12-19T07:10:00Z'));
let now = new Date(schedule.rounds[0].opensAt.getTime() - 1000);
let app, server, base;
const metrics = { mode: smoke ? 'smoke' : 'full', sessions: count, teams: teamCount, joinBatches: [], stages: {}, expectedRejections: 0, errors: 0, peakPendingSampled: 0, failed: 0, missing: 0, duplicate: 0, simulation: 'API cookie sessions and controlled event clock; real loopback HTTP, authored packs, SQLite, and Docker grading; no browser or staging network', provisionalTargets: { p95Ms: 1000, gradeExportMs: 900000, lostOrDuplicate: 0 }, stagingCriteria: 'Not agreed by Tech-Ed' };
const samples = {};
const start = async config => {
  app = createApp(config);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  base = `http://127.0.0.1:${server.address().port}`;
};
const stop = async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  app.close(); server = undefined;
};
const call = async (stage, path, body, cookie, expected = 200) => {
  const begin = performance.now();
  try {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json', origin: base }), ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    if (response.status !== expected) { metrics.errors++; throw new Error(`${stage}: HTTP ${response.status}, expected ${expected}`); }
    if (expected !== 200) metrics.expectedRejections++;
    return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  } catch (error) { if (!String(error.message).includes(': HTTP ')) metrics.errors++; throw error; }
  finally { (samples[stage] ??= []).push(performance.now() - begin); }
};
const bodyFor = (team, requestId, roundId = 'r1') => team.tier === 1
  ? { roundId, requestId, report: { location: 'sample', symptom: 'sample', expected: 'sample', actual: 'sample' }, findings: [] }
  : { roundId, requestId, report: { cause: 'sample', fix: 'sample', prevention: 'sample' }, files: team.files };
try {
  const packs = Object.fromEntries(await Promise.all([1, 2, 3].map(async tier => [tier, Object.fromEntries(await Promise.all(ROUNDS.map(async round => [round.id, await loadRound(tier, round.id, profile)])))])));
  const config = { dbPath: join(dir, 'rehearsal.sqlite'), hostSecret: secret, event: { schedule, packs, clock: () => now } };
  await start(config);
  const host = (await call('hostLogin', '/api/host/login', { secret })).cookie;
  assert.ok(host);
  const teams = [];
  for (let i = 0; i < teamCount; i++) {
    const tier = i % 3 + 1;
    const created = await call('teamSetup', '/api/host/teams', { label: `Rehearsal ${i + 1}`, tier }, host);
    teams.push({ ...created.data, tier, members: [] });
  }
  const joining = Array.from({ length: count }, (_, i) => ({ team: teams[i % teamCount], index: i }));
  for (let offset = 0; offset < count; offset += 55) {
    if (offset) await delay(61000);
    const batchStart = performance.now();
    const batch = joining.slice(offset, offset + 55);
    const joined = await Promise.all(batch.map(({ team, index }) => call('join', '/api/join', { code: team.code, name: `Member ${index}`, email: `member${index}@example.invalid` })));
    joined.forEach((result, i) => { assert.ok(result.cookie); batch[i].team.members.push(result); });
    metrics.joinBatches.push({ count: batch.length, elapsedMs: Math.round(performance.now() - batchStart), sinceStartMs: Math.round(batchStart - (metrics.joinStart ??= batchStart)) });
  }
  delete metrics.joinStart;
  assert.equal(new Set(teams.flatMap(t => t.members.map(m => m.cookie))).size, count);
  await Promise.all(teams.flatMap(t => t.members.slice(0, 3).map(m => call('ready', '/api/ready', { ready: true }, m.cookie))));
  await Promise.all(teams.map(t => call('start', '/api/host/start', { teamId: t.id }, host)));
  await call('earlySubmit', '/api/submit', bodyFor(teams[0], 'early'), teams[0].members[0].cookie, 409);
  now = new Date(schedule.rounds[0].opensAt.getTime() + 1000);
  const burst = await Promise.all(teams.flatMap(t => t.members.map(m => call('readBurst', '/api/state?roundId=r1', undefined, m.cookie))));
  assert.equal(burst.length, count);
  for (const team of teams) {
    const state = await call('driverState', '/api/state?roundId=r1', undefined, team.members[0].cookie);
    assert.equal(state.data.driverId, team.members[0].data.me.id);
    team.files = state.data.draft.files;
  }
  await Promise.all(teams.map(t => call('save', '/api/draft', { roundId: 'r1', expectedVersion: 0, files: t.files }, t.members[0].cookie)));
  await call('staleSave', '/api/draft', { roundId: 'r1', expectedVersion: 0, files: teams[0].files }, teams[0].members[0].cookie, 409);
  await Promise.all(teams.map(async t => { const state = await call('reconnect', '/api/state?roundId=r1', undefined, t.members[0].cookie); assert.equal(state.data.draft.version, 1); }));
  const gradeStart = performance.now();
  const results = await Promise.all(teams.map(t => call('submit', '/api/submit', bodyFor(t, 'final'), t.members[0].cookie)));
  results.forEach((result, i) => { teams[i].submission = result.data; });
  await Promise.all(teams.map(async t => { const retry = await call('duplicateRetry', '/api/submit', bodyFor(t, 'final'), t.members[0].cookie); assert.equal(retry.data.id, t.submission.id); assert.equal(retry.data.submittedAt, t.submission.submittedAt); }));
  await call('hostView', '/api/host', undefined, host);
  const projection = await call('projection', '/api/host/projection', undefined, host);
  const projected = JSON.stringify(projection.data);
  assert.ok(teams.every(t => !projected.includes(t.code) && !projected.includes(t.id)));
  assert.ok(!projected.includes('@example.invalid') && !projected.includes('Member '));
  now = new Date(schedule.locksAt);
  await call('lateSubmit', '/api/submit', bodyFor(teams[0], 'late'), teams[0].members[0].cookie, 409);
  const fallbackTeam = teams.find(t => t.tier === 1);
  const fallback = await call('fallback', '/api/host/fallback', { ...bodyFor(fallbackTeam, 'fallback', 'r2'), teamId: fallbackTeam.id, verified: false, eligible: true, reason: 'Rehearsal without verified receipt' }, host);
  let exported;
  do {
    exported = (await call('export', '/api/host/export', undefined, host)).data;
    const attempts = exported.teams.flatMap(t => t.attempts);
    const pending = attempts.filter(a => a.status === 'pending').length;
    metrics.peakPendingSampled = Math.max(metrics.peakPendingSampled, pending);
    metrics.failed = attempts.filter(a => a.status === 'failed').length;
    if (!pending || performance.now() - gradeStart > 900000) break;
    await delay(1000);
  } while (true);
  metrics.gradeExportMs = Math.round(performance.now() - gradeStart);
  const attempts = exported.teams.flatMap(t => t.attempts);
  metrics.missing = teams.filter(t => !attempts.some(a => a.id === t.submission.id)).length + Number(!attempts.some(a => a.id === fallback.data.id));
  metrics.duplicate = teams.reduce((n, t) => n + Math.max(0, attempts.filter(a => a.id === t.submission.id || (a.round_id === 'r1' && a.request_id === 'final' && exported.teams.find(x => x.id === t.id)?.attempts.includes(a))).length - 1), 0);
  assert.equal(metrics.missing, 0); assert.equal(metrics.duplicate, 0); assert.equal(metrics.failed, 0);
  assert.ok(attempts.every(a => a.status === 'graded'), 'Grading did not finish');
  const selected = exported.teams.find(t => t.id === fallbackTeam.id).rounds.find(r => r.id === 'r2').selected;
  assert.equal(selected.id, fallback.data.id); assert.equal(selected.speed, 0);
  await stop();
  await start(config);
  const after = (await call('reopenExport', '/api/host/export', undefined, host)).data;
  const afterIds = after.teams.flatMap(t => t.attempts.map(a => a.id)).sort();
  assert.deepEqual(afterIds, attempts.map(a => a.id).sort());
  const reconnected = await call('reopenSession', '/api/state?roundId=r1', undefined, teams[0].members[0].cookie);
  assert.equal(reconnected.data.draft.version, 1);
  metrics.persistence = 'verified';
} catch (error) {
  metrics.failure = error instanceof assert.AssertionError ? `Assertion failed: ${error.message.split('\n')[0]}` : `Rehearsal failed: ${error.message}`;
  process.exitCode = 1;
} finally {
  try { await stop(); } catch { metrics.cleanup = 'server close failed'; process.exitCode = 1; }
  try { await rm(dir, { recursive: true, force: true }); } catch { metrics.cleanup = 'scratch directory removal failed'; process.exitCode = 1; }
  for (const [stage, values] of Object.entries(samples)) {
    values.sort((a, b) => a - b);
    const percentile = p => Math.round(values[Math.ceil(values.length * p) - 1]);
    metrics.stages[stage] = { count: values.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
  }
  metrics.provisionalPass = !metrics.failure && Object.values(metrics.stages).every(s => s.p95Ms <= 1000) && metrics.gradeExportMs <= 900000 && metrics.missing === 0 && metrics.duplicate === 0;
  console.log(JSON.stringify(metrics, null, 2));
}
