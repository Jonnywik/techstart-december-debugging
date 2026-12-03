import type { Participant, Submission } from '../shared/event';

export type HostTeam = {
  id: string;
  label: string;
  tier: number;
  started: boolean;
  driverId: string | null;
  members: Participant[];
  latestSubmission: Submission | null;
  rounds?: { id: string; selected: Submission | null; penalty: number }[];
};

export const hostTeamStatuses = {
  ready: 'Ready to start',
  review: 'Needs grading review',
  waiting: 'Waiting for readiness',
  started: 'Started',
} as const;

type TeamRow = { team: HostTeam; ready: number; submitted: number; failed: number; latest: Submission | null };
const teamOrder = new Intl.Collator('en-PH', { numeric: true, sensitivity: 'base' });

export function groupHostTeams(teams: HostTeam[], query: string, tier: string) {
  const match = query.trim().toLowerCase();
  const visible = teams.filter(team => (tier === 'all' || String(team.tier) === tier) && team.label.toLowerCase().includes(match))
    .sort((a, b) => teamOrder.compare(a.label, b.label) || a.tier - b.tier);
  const groups: Record<keyof typeof hostTeamStatuses, TeamRow[]> = { ready: [], review: [], waiting: [], started: [] };

  for (const team of visible) {
    const ready = team.members.filter(member => member.ready).length;
    const submissions = (team.rounds ? team.rounds.map(round => round.selected) : [team.latestSubmission])
      .filter((entry): entry is Submission => entry !== null);
    const submitted = submissions.length;
    const failed = submissions.filter(entry => entry.status === 'failed').length;
    const latest = submissions.reduce<Submission | null>((newest, entry) =>
      !newest || entry.submittedAt > newest.submittedAt ? entry : newest, null);
    const group = !team.started ? ready >= 3 ? 'ready' : 'waiting' : failed ? 'review' : 'started';
    groups[group].push({ team, ready, submitted, failed, latest });
  }

  return (Object.keys(hostTeamStatuses) as (keyof typeof hostTeamStatuses)[])
    .map(id => ({ id, label: hostTeamStatuses[id], teams: groups[id] }))
    .filter(group => group.teams.length > 0);
}

export type HostTeamGroups = ReturnType<typeof groupHostTeams>;
