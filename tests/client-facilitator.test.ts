import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradingStalled, groupHostTeams, sortLeaderboard, type HostTeam, type PublicResult } from '../src/client/host-ui.ts';

const makeTeam = (label: string, tier: number, ready: number, started = false): HostTeam => ({
  id: label, label, tier, started, driverId: null, latestSubmission: null,
  members: Array.from({ length: ready }, (_, i) => ({ id: String(i), name: String(i), ready: true })),
});

test('facilitator reports the latest accepted submission across rounds and in practice mode', () => {
  const team = makeTeam('Event team', 1, 3, true);
  const early = { id: 'early', submittedAt: '2026-12-19T07:20:00Z', status: 'graded' as const };
  const recent = { id: 'recent', submittedAt: '2026-12-19T07:24:00Z', status: 'pending' as const };
  team.rounds = [{ id: 'r1', penalty: 0, selected: recent }, { id: 'r2', penalty: 0, selected: early }];
  const practice = { ...makeTeam('Practice team', 2, 3, true), latestSubmission: early };
  const rows = groupHostTeams([practice, team], '', 'all')[0].teams;
  assert.equal(rows[0].latest, recent);
  assert.equal(rows[0].submitted, 2);
  assert.equal(rows[1].latest, early);
});

test('facilitator groups teams by action and orders team numbers naturally', () => {
  const review = makeTeam('Team 4', 2, 3, true);
  review.rounds = [{ id: 'r1', penalty: 0, selected: { id: 'x', submittedAt: '2026-12-19T07:18:00Z', status: 'failed' } }];
  const waiting = makeTeam('Team 3', 1, 2);
  waiting.members.push({ id: 'unready', name: 'Unready', ready: false });
  const teams = [makeTeam('Team 10', 2, 3), makeTeam('Team 2', 1, 3), waiting,
    makeTeam('Team 5', 1, 3, true), review];

  const groups = groupHostTeams(teams, '', 'all');
  assert.deepEqual(groups.map(group => [group.id, group.teams.map(row => row.team.label)]), [
    ['ready', ['Team 2', 'Team 10']], ['review', ['Team 4']], ['waiting', ['Team 3']], ['started', ['Team 5']],
  ]);
  const filtered = groupHostTeams(teams, '  TEAM ', '2');
  assert.deepEqual(filtered.flatMap(group => group.teams.map(row => row.team.label)), ['Team 10', 'Team 4']);
  assert.equal(groupHostTeams(teams, 'absent', 'all').length, 0);
});

test('stalled pending grades count as needing review on the Teams tab', () => {
  const team = makeTeam('Team 6', 1, 3, true);
  team.rounds = [{ id: 'r1', penalty: 0, selected: { id: 'p', submittedAt: '2026-12-19T07:00:00.000Z', status: 'pending' as const } }];
  assert.equal(groupHostTeams([team], '', 'all')[0].id, 'started');
  assert.equal(groupHostTeams([team], '', 'all', '2026-12-19T07:02:59.999Z')[0].id, 'started');
  assert.equal(groupHostTeams([team], '', 'all', '2026-12-19T07:03:00.000Z')[0].id, 'review');
});

test('grading counts as stalled from exactly three minutes after receipt', () => {
  const submittedAt = '2026-12-19T07:00:00.000Z';
  assert.equal(gradingStalled(submittedAt, '2026-12-19T07:02:59.999Z'), false);
  assert.equal(gradingStalled(submittedAt, '2026-12-19T07:03:00.000Z'), true);
  assert.equal(gradingStalled(submittedAt, '2026-12-19T07:04:00.000Z'), true);
});

test('leaderboard sorting changes display order without changing official ranks', () => {
  const teams: PublicResult[] = [
    { label: 'Team 10', tier: 2, rank: 1, score: 20, completed: 3 },
    { label: 'Team 2', tier: 2, rank: 2, score: 15, completed: 2 },
  ];
  assert.deepEqual(sortLeaderboard(teams, 'points').map(team => team.label), ['Team 10', 'Team 2']);
  assert.deepEqual(sortLeaderboard(teams, 'team').map(team => team.label), ['Team 2', 'Team 10']);
  assert.deepEqual(teams.map(team => 'rank' in team ? team.rank : null), [1, 2]);
});
