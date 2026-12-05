import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createApp } from '../src/server/app.ts';
import { validateCheckResults } from '../src/server/runner/index.ts';
import { scheduleFrom } from '../src/shared/rounds.ts';

test('runner accepts one bounded verdict per check', () => {
  assert.deepEqual(validateCheckResults('["passed","incorrect","error"]', 3), ['passed', 'incorrect', 'error']);
  for (const invalid of ['3', '[]', '[true,true,true]', '["passed","unknown","error"]']) {
    assert.throws(() => validateCheckResults(invalid, 3));
  }
});

test('facilitator regrades only selected attempts for the requested tier and round', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'techstart-review-'));
  const dbPath = join(dir, 'event.sqlite');
  const submittedAt = '2026-12-19T07:11:00.000Z';
  const files = { html: 'saved submission', css: '', js: '' };
  const jobs: Array<{ resolve: (results: ('passed' | 'incorrect' | 'error')[]) => void; reject: (error: Error) => void }> = [];
  const criteria = Array.from({ length: 5 }, (_, index) => ({ id: `bug-${index + 1}`, title: `Private label ${index + 1}` }));
  const pack = { public: { mode: 'code' }, private: { criteria, gradeChecks: (snapshot: unknown) => {
    assert.deepEqual(snapshot, files);
    return new Promise((resolve, reject) => { jobs.push({ resolve, reject }); });
  } } };
  const schedule = scheduleFrom(new Date('2026-12-19T07:10:00Z'));
  const app = createApp({ dbPath, hostSecret: 'synthetic-host', event: {
    schedule, clock: () => new Date(schedule.locksAt), packs: Object.fromEntries([1, 2, 3].map(tier => [tier, Object.fromEntries(schedule.rounds.map(round => [round.id, pack]))])) as any,
  } });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    app.close();
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const db = new DatabaseSync(dbPath);
  for (const [id, tier] of [['eligible', 2], ['other-tier', 3]] as const) {
    db.prepare('INSERT INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)').run(id, id, id, tier, '');
  }
  db.prepare('INSERT INTO participants (id, team_id, name, email, session) VALUES (?, ?, ?, ?, ?)').run('participant', 'eligible', 'Participant', 'person@example.test', 'session');
  const insert = db.prepare('INSERT INTO event_submissions (id, team_id, round_id, request_id, report, snapshot, submitted_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const [id, team, round, time] of [['older', 'eligible', 'r1', schedule.rounds[0].opensAt.toISOString()], ['chosen', 'eligible', 'r1', submittedAt], ['other-round', 'eligible', 'r2', submittedAt], ['other-tier', 'other-tier', 'r1', submittedAt]]) {
    insert.run(id, team, round, id, '{}', JSON.stringify(files), time, 'graded');
  }
  db.close();

  const regrade = (authenticated: boolean) => fetch(`${base}/api/host/regrade`, {
    method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', ...(authenticated ? { Authorization: 'Bearer synthetic-host' } : {}) },
    body: JSON.stringify({ tier: 2, roundId: 'r1' }),
  });
  assert.equal((await regrade(false)).status, 401);
  const response = await regrade(true);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { queued: 1 });
  assert.deepEqual(await (await regrade(true)).json(), { queued: 0 });
  assert.equal(jobs.length, 1);
  jobs[0].resolve(['passed', 'incorrect', 'incorrect', 'incorrect', 'incorrect']);

  const headers = { Authorization: 'Bearer synthetic-host' };
  const host = await (await fetch(`${base}/api/host`, { headers })).json();
  const round = host.teams.find((team: any) => team.id === 'eligible').rounds[0];
  assert.equal(round.selected.id, 'chosen');
  assert.equal(round.selected.status, 'graded');
  assert.equal(round.selected.submittedAt, submittedAt);
  assert.equal(round.checks[0].status, 'passed');
  assert.equal(round.checks[0].label, 'Private label 1');
  assert.equal(round.checks[1].status, 'incorrect');
  const projection = await (await fetch(`${base}/api/host/projection`, { headers })).text();
  assert.doesNotMatch(projection, /checks|bug-1|Private label/);
  const participantState = await (await fetch(`${base}/api/state`, { headers: { Cookie: 'dd_session=session' } })).text();
  assert.doesNotMatch(participantState, /checks|bug-1|Private label/);

  assert.equal((await regrade(true)).status, 200);
  jobs[1].resolve(['passed', 'error', 'incorrect', 'incorrect', 'incorrect']);
  const failed = (await (await fetch(`${base}/api/host`, { headers })).json()).teams.find((team: any) => team.id === 'eligible').rounds[0];
  assert.equal(failed.selected.status, 'failed');
  assert.equal(failed.selected.score, undefined);
  assert.equal(failed.checks[1].status, 'error');
  const retry = await fetch(`${base}/api/host/retry`, { method: 'POST', headers: { ...headers, Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ submissionId: 'chosen' }) });
  assert.equal(retry.status, 200);
  jobs[2].reject(new Error('worker failed'));
  const retried = (await (await fetch(`${base}/api/host`, { headers })).json()).teams.find((team: any) => team.id === 'eligible').rounds[0];
  assert.equal(retried.selected.status, 'failed');
  assert.equal(retried.selected.submittedAt, submittedAt);
  assert.equal(retried.checks, undefined);
  const auditDb = new DatabaseSync(dbPath);
  const audits = auditDb.prepare("SELECT action, target, result FROM host_audit WHERE action = 'regrade'").all();
  assert.equal(audits.length, 3);
  assert.equal(audits[0].target, 'tier 2, round r1');
  auditDb.close();
});
