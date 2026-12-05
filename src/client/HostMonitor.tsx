import { useState } from 'react';
import { gradingStalled, hostTeamStatuses, type HostEvent, type HostTeam, type HostTeamGroups } from './host-ui';

export type HostFilters = {
  query: string;
  tier: string;
  eventMode: boolean;
  onQuery: (query: string) => void;
  onTier: (tier: string) => void;
};

const submissionTime = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
const submissionLabels = { graded: 'Graded', pending: 'Pending', failed: 'Failed', empty: 'No submission' } as const;
const filterLabels = { all: 'All teams', ready: 'Ready', review: 'Needs review', waiting: 'Waiting', started: 'Started', driver: 'Missing driver' } as const;
type StatusFilter = keyof typeof filterLabels;

export function HostTeamFilters({ query, tier, eventMode, onQuery, onTier }: HostFilters) {
  return <div className="host-filters">
    <label>Search teams<input type="search" value={query} onChange={event => onQuery(event.target.value)} placeholder="Team name" /></label>
    {eventMode && <fieldset className="host-toggle"><legend className="workspace-sr-only">Filter by tier</legend>
      {['all', '1', '2', '3'].map(value => <button key={value} type="button" className="secondary" aria-pressed={tier === value}
        onClick={() => onTier(value)}>{value === 'all' ? 'All tiers' : `Tier ${value}`}</button>)}
    </fieldset>}
  </div>;
}

export function HostMonitor({ groups, filters, onManage, onStart, busy, totals, event }: {
  groups: HostTeamGroups;
  filters: HostFilters;
  onManage: (teamId: string, roundId?: string) => void;
  onStart: (team: HostTeam) => void;
  busy: boolean;
  totals: HostTeam[];
  event?: HostEvent;
}) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const rows = groups.flatMap(group => group.teams.map(row => ({ ...row, status: group.id })));
  const serverTime = event?.serverTime;
  const stalled = (team: HostTeam) => serverTime !== undefined && (team.rounds ?? []).some(round => round.selected?.status === 'pending'
    && gradingStalled(round.selected.submittedAt, serverTime));
  const matches = (row: (typeof rows)[number], status: StatusFilter) => status === 'all' ||
    (status === 'review' ? row.failed > 0 || stalled(row.team) : status === 'started' ? row.team.started
      : status === 'driver' ? row.team.started && !row.team.driverId : row.status === status);
  const visible = rows.filter(row => matches(row, filter));
  const readiness = filters.eventMode ? [1, 2, 3].map(tier => ({ tier, teams: totals.filter(team => team.tier === tier) })) : [];

  return <div className="card host-monitor">
    <h2>Team activity</h2>
    <div role="status" aria-live="polite">{event?.incident?.active && <p className="error">Active incident · {event.incident.reason}</p>}</div>
    {readiness.length > 0 && <ul className="host-tier-readiness" aria-label="Readiness by tier">{readiness.map(({ tier, teams }) => <li key={tier}>
      <strong>Tier {tier}</strong><span>{teams.filter(team => !team.started && team.members.filter(member => member.ready).length >= 3).length} ready to start · {teams.length} teams</span>
    </li>)}</ul>}
    <HostTeamFilters {...filters} />
    <fieldset className="host-status-filters">
      <legend className="workspace-sr-only">Filter by team status</legend>
      {(Object.keys(filterLabels) as StatusFilter[]).map(id => <button key={id} type="button" className="secondary"
        aria-pressed={filter === id} onClick={() => setFilter(id)}>
        {filterLabels[id]} <strong>{rows.filter(row => matches(row, id)).length}</strong>
      </button>)}
    </fieldset>
    {visible.length === 0 ? <div className="host-empty">
      <p>No teams match these filters.</p>
      <button type="button" className="secondary" onClick={() => {
        setFilter('all'); filters.onQuery(''); filters.onTier('all');
      }}>Clear filters</button>
    </div> : <>
      <div className="host-monitor-columns" aria-hidden="true">
        <span>Team</span><span>Readiness</span><span>{filters.eventMode ? 'Round progress' : 'Submission'}</span><span>Latest submission</span>
      </div>
      <ul className="host-monitor-list">
        {visible.map(({ team, ready, submitted, latest, status }) => <li key={team.id} className="host-monitor-row">
          <div className="host-monitor-team">
            <h3>{team.label}</h3>
            <span className="host-monitor-tier">Tier {team.tier}</span>
            <span className="host-monitor-status" data-status={status}>{hostTeamStatuses[status]}</span>
            {team.started && !team.driverId && <p className="host-review">No driver assigned</p>}
            {stalled(team) && <p className="host-review">Grading stalled</p>}
          </div>
          <div className="host-monitor-readiness">
            <span className="host-monitor-label">Readiness</span>
            {team.members.length ? <strong>{ready}/{team.members.length} ready</strong> : <span>No participants</span>}
          </div>
          <div className="host-monitor-progress">
            <span className="host-monitor-label">{team.rounds ? 'Round progress' : 'Submission'}</span>
            {team.rounds ? <>
              <strong>{submitted}/{team.rounds.length} submitted</strong>
              <ul className="host-monitor-rounds" aria-label="Round submissions">
                {team.rounds.map(round => {
                  const status = round.selected?.status ?? 'empty';
                  const label = status !== 'empty' ? submissionLabels[status] : round.blocker === 'Submission cutoff passed' ? 'Closed' : round.blocker ? 'Waiting' : 'None';
                  return <li key={round.id} data-status={status}>
                    <button type="button" className="host-round-link" onClick={() => onManage(team.id, round.id)}
                      aria-label={`${team.label}, Round ${round.id.slice(1)}, ${status === 'empty' && round.blocker ? round.blocker : submissionLabels[status]}`}>
                      <strong>R{round.id.slice(1)}</strong><span>{label}</span>
                    </button>
                  </li>;
                })}
              </ul>
            </> : <strong>{submissionLabels[latest?.status ?? 'empty']}</strong>}
          </div>
          <div className="host-monitor-latest">
            <span className="host-monitor-label">Latest submission</span>
            {latest ? <time dateTime={latest.submittedAt}>{submissionTime.format(new Date(latest.submittedAt))} PHT</time> : '—'}
          </div>
          <div className="host-monitor-action">
            {status === 'ready' && <button type="button" className="host-action" disabled={busy}
              aria-label={`Start team ${team.label}`} onClick={() => onStart(team)}>Start</button>}
            <button type="button" className="secondary host-action"
              aria-label={`Manage ${team.label} (Tier ${team.tier})`} onClick={() => onManage(team.id)}>Manage</button>
          </div>
        </li>)}
      </ul>
    </>}
  </div>;
}
