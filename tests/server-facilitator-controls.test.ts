import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server/app.ts';
import { ROUNDS, scheduleFrom } from '../src/shared/rounds.ts';

const files = { html: '<h1>starter</h1>', css: '', js: '' };
const packs = Object.fromEntries([1, 2, 3].map(tier => [tier, Object.fromEntries(ROUNDS.map(round => [round.id, {
  public: { mode: tier === 1 ? 'identify' : 'code', bugCount: round.bugCount, app: round.id, starter: files },
  private: { criteria: [], match: () => undefined, grade: async () => 1 },
}]))]));
const clock = new Date('2026-12-19T07:11:00Z');

async function harness(t: TestContext, event: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'facilitator-controls-'));
  const dbPath = join(dir, 'event.sqlite');
  const app = createApp((event ? { dbPath, hostSecret: 'secret', event: { schedule: scheduleFrom(new Date('2026-12-19T07:10:00Z')), packs, clock: () => clock } } : { dbPath, hostSecret: 'secret' }) as any);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const responses: unknown[] = [];
  const call = async (path: string, body?: unknown, cookie?: string, auth = true) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(3000), headers: { ...(auth ? { authorization: 'Bearer secret' } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json', origin: base }), ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json() as any;
    responses.push(data);
    return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0], setCookie: response.headers.get('set-cookie') ?? '' };
  };
  const db = new DatabaseSync(dbPath);
  const one = (sql: string, ...args: any[]): any => db.prepare(sql).get(...args);
  const run = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    db.close();
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const login = await call('/api/host/login', { secret: 'secret' }, undefined, false);
  return { call, one, run, responses, host: login.cookie! };
}

for (const event of [false, true]) {
  test(`the lobby driver can start a fully ready team of at least four (${event ? 'event' : 'practice'})`, async (t) => {
    const { call, host } = await harness(t, event);
    const { id, code } = (await call('/api/host/teams', { label: 'Self-start team', tier: 2 }, host)).data;
    const join = (name: string) => call('/api/join', { code, name, email: `${name}@example.test` }, undefined, false);
    const start = (cookie?: string, expectedTeamId = id) => call('/api/lobby/start', { expectedTeamId }, cookie, false);
    const ready = (cookie?: string) => call('/api/ready', { ready: true }, cookie, false);

    const driver = await join('driver');
    const teammate = await join('teammate');
    const third = await join('third');
    for (const member of [driver, teammate, third]) assert.equal((await ready(member.cookie)).status, 200);
    assert.equal((await start()).status, 401);
    assert.equal((await start(driver.cookie)).status, 409);

    const fourth = await join('fourth');
    assert.equal((await start(driver.cookie)).status, 409);
    assert.equal((await ready(fourth.cookie)).status, 200);
    assert.equal((await call('/api/driver', { participantId: teammate.data.me.id }, driver.cookie, false)).status, 409);
    assert.equal((await start(teammate.cookie)).status, 403);
    if (event) assert.equal((await start(driver.cookie, 'stale-team')).status, 409);

    const started = await Promise.all([start(driver.cookie), start(driver.cookie)]);
    for (const attempt of started) {
      assert.equal(attempt.status, 200);
      assert.equal(attempt.data.team.started, true);
      assert.equal(attempt.data.driverId, driver.data.me.id);
    }
    const teammateState = await call('/api/state', undefined, teammate.cookie, false);
    assert.equal(teammateState.data.team.started, true);
    if (event) assert.equal(teammateState.data.rounds.find((round: { id: string }) => round.id === 'r2').status, 'progress-locked');
  });
}

test('live tier changes preserve worked rounds and scope announcements to the assigned tier', async (t) => {
  const { call, host } = await harness(t, true);
  const create = async (label: string, tier: number) => (await call('/api/host/teams', { label, tier }, host)).data;
  const joinTeam = (code: string, name: string) => call('/api/join', { code, name, email: `${name}@example.test` }, undefined, false);
  const started = await create('Worked team', 2);
  const other = await create('Fresh team', 2);
  const worked = await joinTeam(started.code, 'worked');
  const fresh = await joinTeam(other.code, 'fresh');
  for (const team of [started, other]) {
    assert.equal((await call('/api/host/start', { teamId: team.id, override: true, reason: 'Rehearsal' }, host)).status, 200);
  }
  const draft = { ...files, html: '<h1>Preserve this draft</h1>' };
  assert.equal((await call('/api/draft', { roundId: 'r1', expectedVersion: 0, files: draft }, worked.cookie, false)).status, 200);
  const report = { cause: 'Cause', fix: 'Fix', prevention: 'Prevention' };
  const submitted = await call('/api/submit', { roundId: 'r1', requestId: 'original', report, files: draft }, worked.cookie, false);
  assert.equal(submitted.status, 200);
  const change = (teamId: string, label: string) => call('/api/host/team-update', { teamId, label, tier: 1, reason: 'Correct placement' }, host);
  assert.equal((await change(started.id, 'Worked team')).status, 200);
  assert.equal((await change(other.id, 'Fresh team')).status, 200);
  const hostAfterMove = (await call('/api/host', undefined, host)).data;
  const hostTeam = hostAfterMove.teams.find((team: any) => team.id === started.id);
  assert.equal(hostTeam.rounds.find((round: any) => round.id === 'r1').tier, 2);
  assert.equal(hostTeam.rounds.find((round: any) => round.id === 'r2').tier, 1);
  assert.deepEqual((await call(`/api/host/audit?teamId=${started.id}`, undefined, host)).data.entries.find((entry: any) => entry.action === 'team-update').result, { label: 'Worked team', previousTier: 2, newTier: 1, reason: 'Correct placement' });
  const oldRound = (await call('/api/state?roundId=r1', undefined, worked.cookie, false)).data;
  assert.equal(oldRound.team.tier, 1);
  assert.equal(oldRound.round.tier, 2);
  assert.equal(oldRound.round.mode, 'code');
  assert.equal(oldRound.latestSubmission.id, submitted.data.id);
  assert.deepEqual(oldRound.draft.files, draft);
  assert.equal(oldRound.rounds.find((round: { id: string }) => round.id === 'r2').tier, 1);
  const newRound = (await call('/api/state?roundId=r1', undefined, fresh.cookie, false)).data;
  assert.equal(newRound.round.mode, 'identify');
  assert.equal((await call('/api/submit', { roundId: 'r1', requestId: 'stale', expectedTeamTier: 2, report, files: draft }, fresh.cookie, false)).status, 409);
  assert.equal((await call('/api/host/regrade', { tier: 2, roundId: 'r1' }, host)).data.queued, 1);

  const tierTwo = await create('Tier two team', 2);
  const tierTwoMember = await joinTeam(tierTwo.code, 'tier-two');
  const fallbackTeam = await create('Fallback tier team', 2);
  assert.equal((await call('/api/host/team-update', { teamId: fallbackTeam.id, label: 'Fallback tier team', tier: 3, reason: 'placement correction' }, host)).status, 200);
  const fallbackBody = { teamId: fallbackTeam.id, roundId: 'r1', requestId: 'stale-fallback', report, files: draft, verified: true, receivedAt: '2026-12-19T07:11:00Z', reason: 'paper receipt', expectedRoundTier: 2 };
  assert.equal((await call('/api/host/fallback', fallbackBody, host)).status, 409);
  assert.equal((await call('/api/host/fallback', { ...fallbackBody, expectedRoundTier: 3 }, host)).status, 200);
  assert.equal((await call('/api/host/announcement', { message: 'Everyone' }, host)).status, 200);
  assert.equal((await call('/api/host/announcement', { tier: 1, message: 'Tier one only' }, host)).status, 200);
  assert.equal((await call('/api/host/announcement', { tier: 4, message: 'Invalid tier' }, host)).status, 400);
  const tierOneState = (await call('/api/state', undefined, fresh.cookie, false)).data;
  assert.equal(tierOneState.announcement.message, 'Everyone');
  assert.equal(tierOneState.tierAnnouncement.message, 'Tier one only');
  const tierTwoState = (await call('/api/state', undefined, tierTwoMember.cookie, false)).data;
  assert.equal(tierTwoState.announcement.message, 'Everyone');
  assert.equal(tierTwoState.tierAnnouncement, null);
  assert.equal((await call('/api/host/announcement', { tier: 1, message: '' }, host)).status, 200);
  assert.equal((await call('/api/state', undefined, fresh.cookie, false)).data.announcement.message, 'Everyone');

  assert.equal((await call('/api/host/start', { teamId: tierTwo.id, override: true, reason: 'Rehearsal' }, host)).status, 200);
  const reassign = (tier: number) => call('/api/host/team-update', { teamId: tierTwo.id, label: 'Tier two team', tier, reason: 'Placement correction' }, host);
  assert.equal((await reassign(3)).status, 200);
  assert.equal((await call('/api/draft', { roundId: 'r1', expectedVersion: 0, files: draft }, tierTwoMember.cookie, false)).status, 200);
  assert.equal((await reassign(2)).status, 200);
  const stale = await call('/api/submit', { roundId: 'r1', expectedTeamTier: 2, expectedRoundTier: 2, requestId: 'old-workspace', report, files }, tierTwoMember.cookie, false);
  assert.equal(stale.status, 409);
  const matched = await call('/api/submit', { roundId: 'r1', expectedTeamTier: 2, expectedRoundTier: 3, requestId: 'old-workspace', report, files: draft }, tierTwoMember.cookie, false);
  assert.equal(matched.status, 200);
});

test('event mode facilitator controls: start override, seats, moves, submissions, team deletion, announcements, audit, logout', async (t) => {
  const { call, one, run, responses, host } = await harness(t, true);
  const createTeam = async (label: string) => (await call('/api/host/teams', { label, tier: 2 }, host)).data as { id: string; code: string };
  const join = (code: string, name: string) => call('/api/join', { code, name, email: `${name.toLowerCase()}@example.test` }, undefined, false);
  const alpha = await createTeam('Alpha');
  const beta = await createTeam('Beta');
  const gamma = await createTeam('Gamma');
  const delta = await createTeam('Delta');
  const epsilon = await createTeam('Epsilon');
  const zeta = await createTeam('Zeta');
  const riley = await join(alpha.code, 'Riley');
  const sam = await join(alpha.code, 'Sam');
  const quinn = await join(alpha.code, 'Quinn');
  const zed = await join(zeta.code, 'Zed');
  for (const name of ['Ada', 'Ben', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal']) await join(delta.code, name);
  const rileyId = riley.data.me.id as string;
  const samId = sam.data.me.id as string;
  const quinnId = quinn.data.me.id as string;

  // A: start override
  const start = (body: Record<string, unknown>) => call('/api/host/start', body, host);
  assert.equal((await start({ teamId: alpha.id })).status, 409);
  assert.equal((await start({ teamId: alpha.id, override: true })).status, 400);
  assert.equal((await start({ teamId: alpha.id, override: true, reason: '   ' })).status, 400);
  assert.equal((await start({ teamId: alpha.id, override: true, reason: 'x'.repeat(2001) })).status, 400);
  const empty = await start({ teamId: gamma.id, override: true, reason: 'organizer call' });
  assert.equal(empty.status, 409);
  assert.deepEqual(empty.data, { error: 'Team has no members' });
  run('UPDATE teams SET driver_id = NULL WHERE id = ?', alpha.id);
  const overridden = await start({ teamId: alpha.id, override: true, reason: 'Three ready rule waived' });
  assert.equal(overridden.status, 200);
  assert.deepEqual(overridden.data, { ok: true });
  const alphaRow = one('SELECT started, driver_id FROM teams WHERE id = ?', alpha.id);
  assert.equal(alphaRow.started, 1);
  assert.equal(alphaRow.driver_id, rileyId);
  assert.deepEqual((await start({ teamId: alpha.id, override: true, reason: 'repeat' })).data, { ok: true });

  // C: driver assignment and seat removal
  const toSam = await call('/api/host/driver', { teamId: alpha.id, participantId: samId }, host);
  assert.deepEqual(toSam.data, { ok: true, driverId: samId });
  const toRiley = await call('/api/host/driver', { teamId: alpha.id, participantId: rileyId }, host);
  assert.deepEqual(toRiley.data, { ok: true, driverId: rileyId });
  assert.equal((await call('/api/host/driver', { teamId: beta.id, participantId: rileyId }, host)).status, 400);
  const removed = await call('/api/host/seat', { teamId: alpha.id, participantId: samId }, host);
  assert.deepEqual(removed.data, { ok: true, driverId: rileyId });

  // H: member moves
  const move = (body: Record<string, unknown>) => call('/api/host/move', body, host);
  assert.equal((await move({ participantId: quinnId, fromTeamId: beta.id, toTeamId: alpha.id })).status, 400);
  assert.equal((await move({ participantId: rileyId, fromTeamId: alpha.id, toTeamId: alpha.id })).status, 400);
  assert.equal((await move({ participantId: rileyId, fromTeamId: alpha.id, toTeamId: 'demo' })).status, 400);
  assert.equal((await move({ participantId: rileyId, fromTeamId: alpha.id, toTeamId: 'missing-team' })).status, 400);
  const full = await move({ participantId: rileyId, fromTeamId: alpha.id, toTeamId: delta.id });
  assert.equal(full.status, 409);
  assert.deepEqual(full.data, { error: 'Team is full' });
  assert.equal((await call('/api/ready', { ready: true }, riley.cookie)).status, 200);
  const blockedMove = await move({ participantId: rileyId, fromTeamId: alpha.id, toTeamId: beta.id });
  assert.equal(blockedMove.status, 409);
  assert.deepEqual(blockedMove.data, { error: 'Assign another driver first' });
  const rileyBefore = one('SELECT team_id, ready FROM participants WHERE id = ?', rileyId);
  assert.equal(rileyBefore.team_id, alpha.id);
  assert.equal(rileyBefore.ready, 1);
  assert.equal(one('SELECT driver_id FROM teams WHERE id = ?', alpha.id).driver_id, rileyId);
  assert.deepEqual((await call('/api/host/driver', { teamId: alpha.id, participantId: quinnId }, host)).data, { ok: true, driverId: quinnId });
  assert.equal((await call('/api/state', undefined, riley.cookie)).data.team.id, alpha.id);
  const moved = await move({ participantId: rileyId, fromTeamId: alpha.id, toTeamId: beta.id });
  assert.equal(moved.status, 200);
  assert.deepEqual(moved.data, { ok: true });
  const rileyRow = one('SELECT team_id, ready FROM participants WHERE id = ?', rileyId);
  assert.equal(rileyRow.team_id, beta.id);
  assert.equal(rileyRow.ready, 0);
  assert.equal(one('SELECT driver_id FROM teams WHERE id = ?', alpha.id).driver_id, quinnId);
  assert.equal(one('SELECT driver_id FROM teams WHERE id = ?', beta.id).driver_id, rileyId);
  const rileyState = await call('/api/state', undefined, riley.cookie);
  assert.equal(rileyState.status, 200);
  assert.equal(rileyState.data.team.label, 'Beta');
  assert.equal(rileyState.data.team.id, beta.id);

  // B: submission detail, using the moved member's session
  assert.equal((await start({ teamId: beta.id, override: true, reason: 'Beta starts after move' })).status, 200);
  const stale = { expectedTeamId: alpha.id, roundId: 'r1', files, report: { cause: 'cause', fix: 'fix', prevention: 'prevention' } };
  assert.equal((await call('/api/draft', { ...stale, expectedVersion: 0 }, riley.cookie)).status, 409);
  assert.equal((await call('/api/submit', { ...stale, requestId: 'stale' }, riley.cookie)).status, 409);
  assert.equal((await call('/api/clues', { ...stale, targetId: 'x', symptom: 'y' }, riley.cookie)).status, 409);
  assert.equal((await call('/api/driver', { expectedTeamId: alpha.id, participantId: quinnId }, riley.cookie)).status, 409);
  assert.equal(one('SELECT COUNT(*) AS n FROM event_drafts WHERE team_id IN (?, ?)', alpha.id, beta.id).n, 0);
  assert.equal(one('SELECT COUNT(*) AS n FROM event_submissions WHERE team_id IN (?, ?)', alpha.id, beta.id).n, 0);
  assert.equal((await call('/api/draft', { ...stale, expectedTeamId: beta.id, expectedVersion: 0 }, riley.cookie)).status, 200);
  const submitted = await call('/api/submit', { requestId: 'request-1', roundId: 'r1', report: { cause: 'cause', fix: 'fix', prevention: 'prevention' }, files }, riley.cookie);
  assert.equal(submitted.status, 200);
  const submissionId = submitted.data.id as string;
  const detail = await call(`/api/host/submission?id=${submissionId}`, undefined, host);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.id, submissionId);
  assert.equal(detail.data.teamId, beta.id);
  assert.equal(detail.data.roundId, 'r1');
  assert.deepEqual(detail.data.report, { cause: 'cause', fix: 'fix', prevention: 'prevention' });
  assert.deepEqual(detail.data.snapshot, files);
  assert.ok(['pending', 'graded'].includes(detail.data.status));
  assert.equal((await call('/api/host/submission', undefined, host)).status, 400);
  assert.equal((await call('/api/host/submission?id=missing', undefined, host)).status, 404);
  run("INSERT INTO event_submissions (id, team_id, round_id, request_id, report, snapshot, submitted_at, status) VALUES ('demo-sub-1', 'demo', 'r1', 'demo-request', '{}', '{}', ?, 'graded')", clock.toISOString());
  assert.equal((await call('/api/host/submission?id=demo-sub-1', undefined, host)).status, 404);
  assert.equal((await call(`/api/host/submission?id=${submissionId}`, undefined, undefined, false)).status, 401);

  // Penalty and bulk retry feed the audit filter
  assert.deepEqual((await call('/api/host/penalty', { teamId: beta.id, roundId: 'r1', amount: 2, reason: 'late hint' }, host)).data, { ok: true });
  const penaltyId = one('SELECT id FROM event_penalties WHERE team_id = ?', beta.id).id as string;
  assert.equal((await call('/api/host/penalty-reverse', { penaltyId, reason: 'entered in error' }, host)).status, 200);
  const retry = await call('/api/host/bulk', { action: 'retry', ids: [submissionId] }, host);
  assert.equal(retry.status, 200);
  assert.equal(retry.data.results[0].status, 'skipped');

  // D: team deletion guards and cascade
  const deleteTeam = (body: Record<string, unknown>) => call('/api/host/team-delete', body, host);
  assert.equal((await deleteTeam({ teamId: zeta.id })).status, 400);
  assert.equal((await deleteTeam({ teamId: 'missing-team', reason: 'typo' })).status, 400);
  assert.equal((await deleteTeam({ teamId: 'demo', reason: 'cleanup' })).status, 400);
  const startedDelete = await deleteTeam({ teamId: beta.id, reason: 'cleanup' });
  assert.equal(startedDelete.status, 409);
  assert.deepEqual(startedDelete.data, { error: 'Team has started' });
  run("INSERT INTO event_submissions (id, team_id, round_id, request_id, report, snapshot, submitted_at, status) VALUES ('orphan-1', ?, 'r1', 'orphan-request', '{}', '{}', ?, 'failed')", epsilon.id, clock.toISOString());
  const submittedDelete = await deleteTeam({ teamId: epsilon.id, reason: 'cleanup' });
  assert.equal(submittedDelete.status, 409);
  assert.deepEqual(submittedDelete.data, { error: 'Team has submissions' });
  run('INSERT INTO event_drafts (team_id, round_id, version, files) VALUES (?, ?, ?, ?)', zeta.id, 'r1', 1, JSON.stringify(files));
  run('INSERT INTO event_clues (team_id, round_id, criterion_id) VALUES (?, ?, ?)', zeta.id, 'r1', 'criterion-1');
  const deleted = await deleteTeam({ teamId: zeta.id, reason: 'duplicate team' });
  assert.equal(deleted.status, 200);
  assert.deepEqual(deleted.data, { ok: true });
  assert.equal(one('SELECT COUNT(*) AS n FROM teams WHERE id = ?', zeta.id).n, 0);
  assert.equal(one('SELECT COUNT(*) AS n FROM participants WHERE team_id = ?', zeta.id).n, 0);
  assert.equal(one('SELECT COUNT(*) AS n FROM event_drafts WHERE team_id = ?', zeta.id).n, 0);
  assert.equal(one('SELECT COUNT(*) AS n FROM event_clues WHERE team_id = ?', zeta.id).n, 0);
  assert.equal((await call('/api/state', undefined, zed.cookie)).status, 401);
  const omega = await createTeam('Omega');
  assert.equal((await call('/api/host/penalty', { teamId: omega.id, roundId: 'r1', amount: 3, reason: 'late hint' }, host)).status, 200);
  const omegaPenalty = one('SELECT id FROM event_penalties WHERE team_id = ?', omega.id).id as string;
  assert.equal((await call('/api/host/penalty-reverse', { penaltyId: omegaPenalty, reason: 'entered in error' }, host)).status, 200);
  assert.deepEqual((await deleteTeam({ teamId: omega.id, reason: 'penalized duplicate' })).data, { ok: true });
  assert.equal(one('SELECT COUNT(*) AS n FROM event_penalties WHERE team_id = ?', omega.id).n, 0);
  assert.equal(one('SELECT COUNT(*) AS n FROM event_penalty_reversals WHERE penalty_id = ?', omegaPenalty).n, 0);

  // F: announcements, visible to the facilitator and to participants
  const announce = (message: unknown) => call('/api/host/announcement', { message }, host);
  assert.equal((await announce('x'.repeat(281))).status, 400);
  assert.equal((await announce(42)).status, 400);
  const lunch = { message: 'Lunch at noon', updatedAt: clock.toISOString() };
  const posted = await announce('  Lunch at noon  ');
  assert.equal(posted.status, 200);
  assert.deepEqual(posted.data.announcement, lunch);
  assert.deepEqual((await call('/api/host', undefined, host)).data.announcement, lunch);
  assert.deepEqual((await call('/api/state', undefined, riley.cookie)).data.announcement, lunch);
  assert.equal((await announce('   ')).status, 200);
  assert.equal((await call('/api/host', undefined, host)).data.announcement, null);
  assert.equal((await call('/api/state', undefined, riley.cookie)).data.announcement, null);

  // G: audit feed
  const entriesFor = async (query = '') => (await call(`/api/host/audit${query}`, undefined, host)).data.entries as any[];
  const alphaEntries = await entriesFor(`?teamId=${alpha.id}`);
  for (const action of ['start-override', 'driver-assign', 'seat-remove', 'member-move']) assert.ok(alphaEntries.some(entry => entry.action === action), action);
  assert.deepEqual(alphaEntries.find(entry => entry.action === 'seat-remove').result, { participantId: samId, name: 'Sam', driverId: rileyId });
  assert.deepEqual(alphaEntries.find(entry => entry.action === 'driver-assign' && entry.result.participantId === samId).result, { participantId: samId, name: 'Sam', driverId: samId });
  assert.deepEqual(alphaEntries.find(entry => entry.action === 'member-move').result, { participantId: rileyId, name: 'Riley', toTeamId: beta.id });
  assert.equal(alphaEntries.some(entry => entry.action === 'retry'), false);
  const betaEntries = await entriesFor(`?teamId=${beta.id}`);
  assert.ok(betaEntries.some(entry => entry.action === 'retry' && entry.target === submissionId));
  assert.ok(betaEntries.some(entry => entry.action === 'penalty-reverse' && entry.target === penaltyId));
  assert.ok(betaEntries.some(entry => entry.action === 'member-move' && entry.result.toTeamId === beta.id));
  assert.ok((await entriesFor(`?teamId=${zeta.id}`)).some(entry => entry.action === 'team-delete' && entry.result.reason === 'duplicate team'));
  const everything = await entriesFor();
  assert.equal(everything[0].action, 'announcement');
  assert.equal((await call('/api/host/audit', undefined, undefined, false)).status, 401);
  run("INSERT INTO submissions (id, team_id, round_id, request_id, report, code, submitted_at) VALUES ('pilot-sub-1', ?, 'r1', 'pilot-request', '{}', '', ?)", gamma.id, clock.toISOString());
  run("INSERT INTO host_audit (id, action, target, result, recorded_at, host_ref) VALUES ('pilot-audit-1', 'retry', 'pilot-sub-1', '{}', ?, 'ref')", clock.toISOString());
  assert.ok((await entriesFor(`?teamId=${gamma.id}`)).some(entry => entry.action === 'retry' && entry.target === 'pilot-sub-1'));

  // E: logout expires the cookie and revokes the session
  const logout = await call('/api/host/logout', {}, host, false);
  assert.equal(logout.status, 200);
  assert.deepEqual(logout.data, { ok: true });
  assert.equal(logout.setCookie, 'dd_host=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  assert.equal(one("SELECT COUNT(*) AS n FROM host_audit WHERE action = 'logout'").n, 1);
  assert.equal((await call('/api/host', undefined, host, false)).status, 401);

  assert.equal(JSON.stringify(responses).includes('@example.test'), false);
  assert.equal(JSON.stringify(responses).includes('host_ref'), false);
});

test('demo mode facilitator controls: start override, announcements, submission guard, logout', async (t) => {
  const { call, responses, host } = await harness(t, false);
  const start = (body: Record<string, unknown>) => call('/api/host/start', body, host);
  const empty = await start({ teamId: 'demo', override: true, reason: 'practice' });
  assert.equal(empty.status, 409);
  assert.deepEqual(empty.data, { error: 'Team has no members' });
  const ada = await call('/api/join', { code: 'TECHSTART-DEMO', name: 'Ada', email: 'ada@example.test' }, undefined, false);
  assert.equal((await call('/api/host/team-update', { teamId: 'demo', label: 'Demo team', tier: 3, reason: 'practice' }, host)).status, 200);
  assert.equal((await call('/api/state', undefined, ada.cookie, false)).data.team.tier, 3);
  assert.equal((await start({ teamId: 'demo', override: true })).status, 400);
  assert.deepEqual((await start({ teamId: 'demo', override: true, reason: 'practice override' })).data, { ok: true });
  assert.equal((await call('/api/host/team-delete', { teamId: 'demo', reason: 'cleanup' }, host)).status, 400);
  assert.equal((await call('/api/host/submission?id=missing', undefined, host)).status, 404);
  assert.equal((await call('/api/host/announcement', { message: 'Practice starts now' }, host)).status, 200);
  assert.equal((await call('/api/host/announcement', { tier: 3, message: 'Practice tier starts now' }, host)).status, 200);
  assert.equal((await call('/api/host', undefined, host)).data.announcement.message, 'Practice starts now');
  assert.equal((await call('/api/state', undefined, ada.cookie)).data.announcement.message, 'Practice starts now');
  assert.equal((await call('/api/host', undefined, host)).data.tierAnnouncements[3].message, 'Practice tier starts now');
  assert.equal((await call('/api/state', undefined, ada.cookie)).data.tierAnnouncement.message, 'Practice tier starts now');
  const audit = await call('/api/host/audit?teamId=demo', undefined, host);
  assert.ok(audit.data.entries.some((entry: any) => entry.action === 'start-override' && entry.result.reason === 'practice override'));
  const logout = await call('/api/host/logout', {}, host, false);
  assert.equal(logout.status, 200);
  assert.match(logout.setCookie, /Max-Age=0/);
  assert.equal((await call('/api/host', undefined, host, false)).status, 401);
  assert.equal(JSON.stringify(responses).includes('@example.test'), false);
});
