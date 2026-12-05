import type { LeaderboardEntry, Participant, Submission } from '../shared/event';
import type { RoundId, RoundMode } from '../shared/rounds';

export type HostTeam = {
  id: string;
  label: string;
  tier: number;
  fixedTier?: boolean;
  started: boolean;
  driverId: string | null;
  members: Participant[];
  latestSubmission: Submission | null;
  rounds?: { id: RoundId; tier?: number; selected: Submission | null; penalty: number; mode?: RoundMode; selectionReason?: string; blocker?: string; draftVersion?: number; checks?: { number: number; label?: string; status: 'passed' | 'incorrect' | 'error' }[] }[];
};

export type HostAttempt = {
  id: string; submittedAt: string; status: string; submittedBy?: string; source?: string;
  draftVersion?: number; selected: boolean; selectionReason?: string; verified?: boolean;
};
export type HostPenalty = { id: string; amount: number; reason: string; reversedAt?: string; reversalReason?: string };
export type HostAttemptHistory = { attempts: HostAttempt[]; penalties: HostPenalty[] };
export type HostSubmissionView = { id: string; teamId: string; roundId: string; submittedAt: string; status: string; report: Record<string, string>; snapshot: unknown };
export type HostAuditEntry = { action: string; target: string; result: unknown; recordedAt: string };
export type HostEventHealth = {
  submissions5m: { successful: number; rejected: number };
  queue: { pending: number; oldestPendingAt?: string | null };
  runner: { status: 'unknown' | 'online' | 'offline' | 'stale'; observedAt?: string | null };
};

export type HostEvent = {
  serverTime: string;
  locksAt: string;
  rounds: { id: RoundId; opensAt: string }[];
  grading: { pending: number; failed: number; oldestPendingAt: string | null };
  health?: HostEventHealth;
  incident?: { active: boolean; reason: string; at: string } | null;
  publishedAt?: string | null;
};

export type HostSnapshot = {
  teams: HostTeam[];
  demo: boolean;
  completion?: { teams: number; completed: number };
  event?: HostEvent;
  standings?: LeaderboardEntry[];
  announcement?: { message: string; updatedAt: string } | null;
  tierAnnouncements?: Partial<Record<1 | 2 | 3, { message: string; updatedAt: string } | null>>;
};

export type BulkResult = { id: string; status: 'success' | 'skipped' | 'failed'; message: string };

export type HostAction = (path: string, body: unknown) => Promise<{
  code?: string;
  id?: string;
  selectedId?: string;
  selectionReason?: string;
  results?: BulkResult[];
  queued?: number;
  driverId?: string | null;
}>;

export const hostTime = new Intl.DateTimeFormat('en-PH', { timeStyle: 'short', timeZone: 'Asia/Manila' });
export const hostDateTime = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });

export const STALE_GRADING_MS = 3 * 60_000;
export function gradingStalled(submittedAt: string, serverTime: string) {
  return Date.parse(serverTime) - Date.parse(submittedAt) >= STALE_GRADING_MS;
}

export function isStalledPending(submission: Submission | null | undefined, serverTime?: string) {
  return submission?.status === 'pending' && serverTime !== undefined && gradingStalled(submission.submittedAt, serverTime);
}

export const hostTeamStatuses = {
  ready: 'Ready to start',
  review: 'Needs grading review',
  waiting: 'Waiting for readiness',
  started: 'Started',
} as const;

type TeamRow = { team: HostTeam; ready: number; submitted: number; failed: number; latest: Submission | null };
const teamOrder = new Intl.Collator('en-PH', { numeric: true, sensitivity: 'base' });

export type PracticeResult = { label: string; tier: number; result: { status: string; score?: number } | null };
export type PublicResult = LeaderboardEntry | PracticeResult;
export type LeaderboardSort = 'rank' | 'points' | 'team';

export function sortLeaderboard(teams: PublicResult[], sort: LeaderboardSort) {
  const score = (team: PublicResult) => 'rank' in team ? team.score : team.result?.score;
  return [...teams].sort((a, b) => {
    if (sort === 'team') return teamOrder.compare(a.label, b.label);
    const rank = 'rank' in a && 'rank' in b ? a.rank - b.rank : 0;
    const points = (score(b) ?? -1) - (score(a) ?? -1);
    return sort === 'rank' ? rank || points || teamOrder.compare(a.label, b.label) : points || rank || teamOrder.compare(a.label, b.label);
  });
}

export function groupHostTeams(teams: HostTeam[], query: string, tier: string, serverTime?: string) {
  const match = query.trim().toLowerCase();
  const visible = teams.filter(team => (tier === 'all' || String(team.tier) === tier) && team.label.toLowerCase().includes(match))
    .sort((a, b) => teamOrder.compare(a.label, b.label) || a.tier - b.tier);
  const groups: Record<keyof typeof hostTeamStatuses, TeamRow[]> = { ready: [], review: [], waiting: [], started: [] };

  for (const team of visible) {
    const ready = team.members.filter(member => member.ready).length;
    const submissions = (team.rounds ? team.rounds.map(round => round.selected) : [team.latestSubmission])
      .filter((entry): entry is Submission => entry !== null);
    const submitted = submissions.length;
    const failed = submissions.filter(entry => entry.status === 'failed' || (team.rounds !== undefined && isStalledPending(entry, serverTime))).length;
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
