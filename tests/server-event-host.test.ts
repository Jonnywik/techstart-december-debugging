import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server/app.ts';
import { ROUNDS, scheduleFrom } from '../src/shared/rounds.ts';

test('event host protects export and records audited fallback', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'host-'));
  const files = { html: 'test', css: '', js: '' };
  const packs = Object.fromEntries([1, 2, 3].map(tier => [tier, Object.fromEntries(ROUNDS.map(round => [round.id, { public: { mode: tier === 1 ? 'identify' : 'code', bugCount: round.bugCount, app: round.id, starter: files }, private: { criteria: [], match: () => undefined, grade: async () => 1 } }]))]));
  const app = createApp({ dbPath: join(dir, 'event.sqlite'), hostSecret: 'secret', event: { schedule: scheduleFrom(new Date('2026-12-19T07:10:00Z')), packs, clock: () => new Date('2026-12-19T08:06:00Z') } } as any);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  const call = async (path: string, body?: unknown, auth = true, cookie?: string) => { const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { ...(auth ? { authorization: 'Bearer secret' } : {}), ...(body ? { 'content-type': 'application/json', origin: base } : {}), ...(cookie ? { cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: response.status, data: await response.json() as any, cookie: response.headers.get('set-cookie')?.split(';')[0] }; };
  try {
    const setup = new DatabaseSync(join(dir, 'event.sqlite'));
    setup.prepare('INSERT INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)').run('event-team', 'EVENT-TEAM', 'Event team', 2, '');
    setup.close();
    assert.equal((await call('/api/host/export', undefined, false)).status, 401);
    const fallback = { teamId: 'event-team', roundId: 'r1', requestId: 'receipt-1', report: { cause: 'cause', fix: 'fix', prevention: 'prevention' }, files, verified: true, receivedAt: '2026-12-19T07:11:00.000Z', reason: 'receipt verified' };
    assert.equal((await call('/api/host/fallback', { ...fallback, teamId: undefined })).status, 400);
    assert.equal((await call('/api/host/penalty', { roundId: 'r1', amount: 1, reason: 'staff assessment' })).status, 400);
    const accepted = await call('/api/host/fallback', fallback);
    assert.equal(accepted.status, 200);
    const largeFiles = { html: '界'.repeat(99999), css: '\u0000'.repeat(99999), js: 'é'.repeat(99999) };
    const large = await call('/api/host/fallback', { ...fallback, requestId: 'large', receivedAt: '2026-12-19T07:10:00.000Z', files: largeFiles });
    assert.equal(large.status, 200);
    assert.deepEqual((await call(`/api/host/submission?id=${large.data.id}`)).data.snapshot, largeFiles);
    assert.equal((await call('/api/host/fallback', fallback)).data.id, accepted.data.id);
    assert.equal((await call('/api/host/fallback', { ...fallback, requestId: 'late', receivedAt: '2026-12-19T08:05:00.000Z' })).status, 409);
    assert.equal((await call('/api/host/fallback', { ...fallback, requestId: 'missing', verified: false })).status, 400);
    const untimed = await call('/api/host/fallback', { ...fallback, requestId: 'untimed', verified: false, eligible: true });
    assert.equal(untimed.data.selectedId, accepted.data.id);
    const newer = await call('/api/host/fallback', { ...fallback, requestId: 'newer', receivedAt: '2026-12-19T07:12:00Z' });
    assert.equal(newer.data.selectedId, newer.data.id);
    assert.equal((await call('/api/host/penalty', { teamId: 'event-team', roundId: 'r1', amount: 1.5, reason: 'staff assessment' })).status, 400);
    assert.equal((await call('/api/host/penalty', { teamId: 'event-team', roundId: 'r1', amount: 10, reason: 'staff assessment' })).status, 200);
    await new Promise(resolve => setImmediate(resolve));
    const exported = await call('/api/host/export');
    const team = exported.data.teams.find((t: any) => t.id === 'event-team');
    assert.equal(team.rounds[0].selected.id, newer.data.id);
    assert.equal(team.rounds[0].selected.score, 0);
    assert.equal(team.rounds[0].penalty, 10);
    assert.equal(team.completed, 1);
    assert.equal(team.attempts.find((a: any) => a.id === untimed.data.id).verified, 0);
    const db = new DatabaseSync(join(dir, 'event.sqlite'));
    db.prepare('INSERT INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)').run('tie', 'PRIVATE-CODE', 'Tie team', 2, '');
    db.prepare('INSERT INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)').run('t3a', 'THREE-A', 'Three A', 3, '');
    db.prepare('INSERT INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)').run('t3b', 'THREE-B', 'Three B', 3, '');
    const insert = db.prepare('INSERT INTO event_submissions (id, team_id, round_id, request_id, report, snapshot, submitted_at, status, correct, accuracy, speed, score) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    insert.run('normal', 'event-team', 'r1', 'normal', '{}', '{}', '2026-12-19T07:13:00.000Z', 'graded', 1, 2, 1, 3);
    insert.run('t3a-r1', 't3a', 'r1', 'r1', '{}', '{}', '2026-12-19T07:13:00.000Z', 'graded', 1, 0.1, 0, 0.1);
    insert.run('t3a-r2', 't3a', 'r2', 'r2', '{}', '{}', '2026-12-19T07:18:00.000Z', 'graded', 1, 0.2, 0, 0.2);
    insert.run('t3b-r1', 't3b', 'r1', 'r1', '{}', '{}', '2026-12-19T07:13:00.000Z', 'graded', 1, 0.3, 0, 0.3);
    for (const round of ['r2', 'r3', 'r4']) insert.run(`pending-${round}`, 'event-team', round, round, '{}', '{}', '2026-12-19T07:40:00.000Z', 'pending', null, null, null, null);
    insert.run('pending-r5', 'event-team', 'r5', 'r5', '{}', '{}', '2026-12-19T07:50:00.000Z', 'pending', null, null, null, null);
    db.close();
    const older = await call('/api/host/fallback', { ...fallback, requestId: 'older', receivedAt: '2026-12-19T07:12:30Z' });
    assert.equal(older.data.selectedId, 'normal');
    const unverifiedOnly = await call('/api/host/fallback', { ...fallback, teamId: 'tie', requestId: 'only', verified: false, eligible: true });
    assert.match(unverifiedOnly.data.selectionReason, /without verified time/);
    await new Promise(resolve => setImmediate(resolve));
    const after = (await call('/api/host/export')).data.teams;
    assert.equal(after.find((t: any) => t.id === 'event-team').completed, 4);
    assert.equal(after.find((t: any) => t.id === 'event-team').rounds[0].selected.score, 0);
    assert.equal(after.find((t: any) => t.id === 'tie').rounds[0].selected.id, unverifiedOnly.data.id);
    assert.equal(after.find((t: any) => t.id === 'tie').rounds[0].selected.speed, 0);
    assert.deepEqual((await call('/api/host')).data.completion, { teams: 4, completed: 1 });
    const projection = await call('/api/host/projection');
    assert.equal(projection.data.teams.find((entry: { label: string }) => entry.label === 'Event team').completed, 5);
    assert.equal(JSON.stringify(projection.data).includes('PRIVATE-CODE'), false);
    assert.equal(JSON.stringify(projection.data).includes('event-team'), false);
    assert.equal(projection.data.teams.find((t: any) => t.label === 'Three A').rank, 1);
    assert.equal(projection.data.teams.find((t: any) => t.label === 'Three B').rank, 1);
    assert.equal(projection.data.teams.find((t: any) => t.label === 'Three A').score, 0.3);
    assert.equal((await call('/api/leaderboard', undefined, false)).status, 401);
    const participant = await call('/api/join', { code: 'THREE-A', name: 'Participant', email: 'entrant@example.test' }, false);
    assert.ok(participant.cookie);
    assert.equal((await call('/api/leaderboard', undefined, false, participant.cookie)).status, 409);
    assert.equal((await call('/api/lobby/profile', { avatar: 'architect', nickname: 'Private nickname' }, false, participant.cookie)).status, 200);
    const participantDb = new DatabaseSync(join(dir, 'event.sqlite'));
    participantDb.prepare('UPDATE teams SET started = 1 WHERE id = ?').run('t3a');
    participantDb.close();
    const leaderboard = await call('/api/leaderboard?tier=2', undefined, false, participant.cookie);
    assert.equal(leaderboard.status, 200);
    assert.deepEqual(leaderboard.data.teams, projection.data.teams
      .filter((entry: { tier: number }) => entry.tier === 3)
      .map((entry: { label: string }) => ({ ...entry, score: 0, driverAvatar: entry.label === 'Three A' ? 'architect' : 'debugger' })));
    assert.equal((await call('/api/host/projection', undefined, false, participant.cookie)).status, 401);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('event host exposes status and applies exact bulk targets with audited atomic retries', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'host-bulk-'));
  const files = { html: 'test', css: '', js: '' };
  const packs = Object.fromEntries([1, 2, 3].map(tier => [tier, Object.fromEntries(ROUNDS.map(round => [round.id, { public: { mode: tier === 1 ? 'identify' : 'code', bugCount: round.bugCount, app: round.id, starter: files }, private: { criteria: [], match: () => undefined, grade: async () => 1 } }]))]));
  const app = createApp({ dbPath: join(dir, 'event.sqlite'), hostSecret: 'secret', event: { schedule: scheduleFrom(new Date('2026-12-19T07:10:00Z')), packs, clock: () => new Date('2026-12-19T08:06:00Z') } } as any);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  const call = async (path: string, body?: unknown, auth = true, cookie?: string) => { const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(auth ? { authorization: 'Bearer secret' } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json', origin: base }), ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); return { status: response.status, data: await response.json() as any, cookie: response.headers.get('set-cookie')?.split(';')[0] }; };
  try {
    const db = new DatabaseSync(join(dir, 'event.sqlite'));
    const addTeam = db.prepare('INSERT INTO teams (id, code, label, tier, draft, started) VALUES (?, ?, ?, ?, ?, ?)');
    addTeam.run('ready', 'READY', 'Ready', 2, '', 0);
    addTeam.run('unready', 'UNREADY', 'Unready', 2, '', 0);
    addTeam.run('demo', 'DEMO', 'Demo', 2, '', 0);
    const addParticipant = db.prepare('INSERT INTO participants (id, team_id, name, email, ready, session) VALUES (?, ?, ?, ?, ?, ?)');
    for (let i = 0; i < 3; i++) addParticipant.run(`ready-${i}`, 'ready', `Ready ${i}`, `ready${i}@example.test`, 1, `ready-session-${i}`);
    addParticipant.run('unready-1', 'unready', 'Unready 1', 'unready1@example.test', 1, 'unready-session-1');
    addParticipant.run('unready-2', 'unready', 'Unready 2', 'unready2@example.test', 1, 'unready-session-2');
    for (const [id, roundId, status, submittedAt] of [
      ['old-failed', 'r1', 'failed', '2026-12-19T07:11:00.000Z'],
      ['r1-current', 'r1', 'graded', '2026-12-19T07:12:00.000Z'],
      ['pending-current', 'r2', 'pending', '2026-12-19T07:20:00.000Z'],
      ['selected-failed', 'r3', 'failed', '2026-12-19T07:30:00.000Z'],
    ] as const) db.prepare('INSERT INTO event_submissions (id, team_id, round_id, request_id, report, snapshot, submitted_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, 'ready', roundId, id, '{}', '{}', submittedAt, status);
    db.close();
    const login = await call('/api/host/login', { secret: 'secret' }, false);
    if (!login.cookie) throw new Error('Host login did not set a cookie');
    const hostCookie = login.cookie;
    const host = await call('/api/host', undefined, false, hostCookie);
    assert.equal(host.status, 200);
    assert.equal(host.data.event.serverTime, '2026-12-19T08:06:00.000Z');
    assert.equal(host.data.event.grading.pending, 1);
    assert.equal(host.data.event.grading.failed, 1);
    assert.equal(host.data.event.grading.oldestPendingAt, '2026-12-19T07:20:00.000Z');
    assert.equal(host.data.teams.find((team: any) => team.id === 'ready').rounds[0].mode, 'code');
    assert.deepEqual(host.data.standings, (await call('/api/host/projection', undefined, false, hostCookie)).data.teams);
    assert.equal((await call('/api/host/bulk', { action: 'start', ids: ['ready'] }, false)).status, 401);
    const participant = await call('/api/join', { code: 'READY', name: 'Participant', email: 'participant@example.test' }, false);
    assert.equal((await call('/api/host/bulk', { action: 'start', ids: ['ready'] }, false, participant.cookie)).status, 401);
    const started = await call('/api/host/bulk', { action: 'start', ids: ['ready', 'unready', 'missing', 'demo', 'ready'] }, false, hostCookie);
    assert.deepEqual(started.data.results.map((r: any) => [r.id, r.status]), [['ready', 'success'], ['unready', 'skipped'], ['missing', 'failed'], ['demo', 'skipped']]);
    assert.equal((await call('/api/host/start', { teamId: 'demo' }, false, hostCookie)).status, 400);
    const before = new DatabaseSync(join(dir, 'event.sqlite'));
    const acceptedAt = (before.prepare('SELECT submitted_at FROM event_submissions WHERE id = ?').get('selected-failed') as any).submitted_at;
    before.close();
    const retries = await Promise.all([
      call('/api/host/bulk', { action: 'retry', ids: ['selected-failed', 'pending-current', 'old-failed', 'selected-failed'] }, false, hostCookie),
      call('/api/host/bulk', { action: 'retry', ids: ['selected-failed'] }, false, hostCookie),
    ]);
    assert.equal(retries.flatMap((r: any) => r.data.results).filter((r: any) => r.id === 'selected-failed' && r.status === 'success').length, 1);
    assert.equal(retries.flatMap((r: any) => r.data.results).some((r: any) => r.id === 'old-failed' && r.status === 'skipped'), true);
    const after = new DatabaseSync(join(dir, 'event.sqlite'));
    assert.equal((after.prepare('SELECT submitted_at FROM event_submissions WHERE id = ?').get('selected-failed') as any).submitted_at, acceptedAt);
    const audit = after.prepare('SELECT * FROM host_audit').all() as any[];
    assert.ok(audit.length >= 5);
    assert.equal(JSON.stringify(audit).includes(decodeURIComponent(hostCookie.slice('dd_host='.length))), false);
    after.close();
    assert.equal((await call('/api/host/retry', { submissionId: 'old-failed' }, false, hostCookie)).status, 200);
    const directAudit = new DatabaseSync(join(dir, 'event.sqlite'));
    const directRetry = directAudit.prepare("SELECT result FROM host_audit WHERE action = 'retry' AND target = 'old-failed' ORDER BY rowid DESC LIMIT 1").get() as any;
    directAudit.prepare("UPDATE teams SET started = 0 WHERE id = 'ready'").run();
    assert.equal((await call('/api/host/start', { teamId: 'ready' }, false, hostCookie)).status, 200);
    const directStart = directAudit.prepare("SELECT result FROM host_audit WHERE action = 'start' AND target = 'ready' ORDER BY rowid DESC LIMIT 1").get() as any;
    directAudit.close();
    assert.equal(JSON.parse(directRetry.result).status, 'success');
    assert.equal(JSON.parse(directStart.result).status, 'success');
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); app.close(); rmSync(dir, { recursive: true, force: true }); }
});
