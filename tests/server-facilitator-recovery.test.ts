import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server/app.ts';
import { ROUNDS, scheduleFrom } from '../src/shared/rounds.ts';

test('facilitator recovery metadata, audited changes, penalties, and frozen publication', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'facilitator-recovery-'));
  const files = { html: '<h1>starter</h1>', css: '', js: '' };
  const packs = Object.fromEntries([1, 2, 3].map(tier => [tier, Object.fromEntries(ROUNDS.map(round => [round.id, {
    public: { mode: tier === 1 ? 'identify' : 'code', bugCount: round.bugCount, app: round.id, starter: files },
    private: { criteria: [], match: () => undefined, grade: async () => 1 },
  }]))]));
  let now = new Date('2026-12-19T07:11:00Z');
  const app = createApp({ dbPath: join(dir, 'event.sqlite'), hostSecret: 'secret', event: { schedule: scheduleFrom(new Date('2026-12-19T07:10:00Z')), packs, clock: () => now } } as any);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  const call = async (path: string, body?: unknown, cookie?: string, auth = true) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(3000), headers: { ...(auth ? { authorization: 'Bearer secret' } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json', origin: base }), ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json() as any, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const login = await call('/api/host/login', { secret: 'secret' }, undefined, false);
  const hostCookie = login.cookie!;
  const created = await call('/api/host/teams', { label: 'Alpha', tier: 2 }, hostCookie);
  const teamId = created.data.id;
  const participant = await call('/api/join', { code: created.data.code, name: 'Riley', email: 'private@example.test' }, undefined, false);
  const db = new DatabaseSync(join(dir, 'event.sqlite'));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    db.close();
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const member = db.prepare('SELECT id FROM participants WHERE team_id = ?').get(teamId) as any;
  db.prepare('UPDATE teams SET driver_id = ?, started = 1 WHERE id = ?').run('another-member', teamId);
  db.prepare('INSERT INTO event_drafts (team_id, round_id, version, files) VALUES (?, ?, ?, ?)').run(teamId, 'r1', 7, JSON.stringify({ html: '<h1>draft</h1>', css: '', js: '' }));
  const submitted = await call('/api/submit', { requestId: 'request-1', roundId: 'r1', report: { cause: 'cause', fix: 'fix', prevention: 'prevention' }, files }, participant.cookie);
  assert.equal(submitted.status, 200);
  assert.equal(submitted.data.receipt?.submittedBy, 'Riley');
  assert.equal(submitted.data.receipt?.source, 'saved-draft');
  assert.equal(submitted.data.receipt?.draftVersion, 7);
  const retry = await call('/api/submit', { requestId: 'request-1', roundId: 'r1', report: { cause: 'cause', fix: 'fix', prevention: 'prevention' }, files }, participant.cookie);
  assert.deepEqual(retry.data.receipt, submitted.data.receipt);

  const attempts = await call(`/api/host/attempts?teamId=${teamId}&roundId=r1`, undefined, hostCookie);
  assert.equal(attempts.data.attempts.length, 1);
  assert.equal(attempts.data.attempts[0].submittedBy, 'Riley');
  assert.equal(JSON.stringify(attempts.data).includes('private@example.test'), false);
  assert.equal((await call(`/api/host/attempts?teamId=${teamId}`, undefined, undefined, false)).status, 401);

  now = new Date('2026-12-19T08:05:00.001Z');
  assert.equal((await call('/api/host/team-update', { teamId, label: 'Renamed', tier: 3, reason: 'organizer correction' }, hostCookie)).status, 409);
  assert.equal((await call('/api/host', undefined, hostCookie)).data.teams.find((team: any) => team.id === teamId).tier, 2);
  assert.equal((await call('/api/host/incident', { active: true, reason: 'submission outage' }, hostCookie)).status, 200);
  const snapshot = await call('/api/host', undefined, hostCookie);
  assert.equal(snapshot.data.event.incident.active, true);
  assert.ok(snapshot.data.event.health);

  db.prepare('INSERT INTO event_penalties (id, team_id, round_id, amount, reason, recorded_at) VALUES (?, ?, ?, ?, ?, ?)').run('penalty-1', teamId, 'r1', 5, 'manual', now.toISOString());
  assert.equal((await call('/api/host/penalty-reverse', { penaltyId: 'penalty-1', reason: 'entered in error' }, hostCookie)).status, 200);
  const penaltyView = await call(`/api/host/attempts?teamId=${teamId}&roundId=r1`, undefined, hostCookie);
  assert.equal(penaltyView.data.penalties[0].reversalReason, 'entered in error');
  assert.ok((await call('/api/host/export', undefined, hostCookie)).data.audit.some((entry: any) => entry.action === 'penalty-reverse'));
  assert.equal((await call('/api/host/publish', { reason: 'final results' }, hostCookie)).status, 409, 'incident blocks publication');
  const duplicate = await call('/api/host/teams', { label: 'Alpha', tier: 2 }, hostCookie);
  assert.equal(duplicate.status, 200);
  const teammate = await call('/api/join', { code: duplicate.data.code, name: 'Scout', email: 'scout@example.test' }, undefined, false);
  assert.equal((await call('/api/lobby/profile', { nickname: 'Scout', avatar: 'architect' }, teammate.cookie, false)).status, 200);
  const liveBoard = (await call('/api/leaderboard', undefined, participant.cookie, false)).data.teams;
  assert.deepEqual(liveBoard.map((entry: { driverAvatar?: string }) => entry.driverAvatar).sort(), ['architect', 'debugger']);
  now = new Date('2026-12-19T08:06:00Z');
  await call('/api/host/incident', { active: false, reason: 'service restored' }, hostCookie);
  const published = await call('/api/host/publish', { reason: 'final results' }, hostCookie);
  assert.equal(published.status, 200);
  assert.ok(published.data.publishedAt);
  assert.ok(published.data.standings);
  const projection = await call('/api/host/projection', undefined, hostCookie);
  assert.equal(projection.data.publishedAt, published.data.publishedAt);
  assert.deepEqual(projection.data.teams, published.data.standings);
  const boardBefore = (await call('/api/leaderboard', undefined, participant.cookie, false)).data.teams;
  assert.equal((await call('/api/host/penalty', { teamId, roundId: 'r1', amount: 2, reason: 'late correction' }, hostCookie)).status, 200);
  const fallback = await call('/api/host/fallback', { teamId, roundId: 'r1', requestId: 'later', report: { cause: 'cause', fix: 'fix', prevention: 'prevention' }, files, verified: true, receivedAt: '2026-12-19T07:12:00Z', reason: 'verified receipt' }, hostCookie);
  assert.equal(fallback.status, 200);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual((await call('/api/leaderboard', undefined, participant.cookie, false)).data.teams, boardBefore);
  assert.deepEqual((await call('/api/host/projection', undefined, hostCookie)).data.teams, published.data.standings);
  const republished = await call('/api/host/publish', { reason: 'corrected results' }, hostCookie);
  assert.equal(republished.status, 200);
  const boardAfter = (await call('/api/leaderboard', undefined, participant.cookie, false)).data.teams;
  assert.deepEqual(boardAfter.map(({ driverAvatar, ...entry }: any) => entry), republished.data.standings.filter((entry: any) => entry.tier === 2).map((entry: any) => ({ ...entry, score: Math.round(entry.score) })));
  assert.notDeepEqual(boardAfter, boardBefore);
});
