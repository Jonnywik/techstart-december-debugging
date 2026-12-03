import { useState } from 'react';
import { hostTeamStatuses, type HostTeamGroups } from './host-ui';

export type HostFilters = {
  query: string;
  tier: string;
  eventMode: boolean;
  onQuery: (query: string) => void;
  onTier: (tier: string) => void;
};

const time = new Intl.DateTimeFormat('en-PH', { timeStyle: 'medium', timeZone: 'Asia/Manila' });
const submissionTime = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
const submissionLabels = { graded: 'Graded', pending: 'Pending', failed: 'Failed', empty: 'No submission' } as const;
const filterLabels = { all: 'All teams', ready: 'Ready', review: 'Needs review', waiting: 'Waiting', started: 'Started' } as const;
type StatusFilter = keyof typeof filterLabels;

export function HostTeamFilters({ query, tier, eventMode, onQuery, onTier }: HostFilters) {
  return <div className="host-filters">
    <label>Search teams<input type="search" value={query} onChange={event => onQuery(event.target.value)} placeholder="Team name" /></label>
    {eventMode && <label>Filter by tier<select value={tier} onChange={event => onTier(event.target.value)}>
      <option value="all">All tiers</option>
      <option value="1">Tier 1</option><option value="2">Tier 2</option><option value="3">Tier 3</option>
    </select></label>}
  </div>;
}

export function HostMonitor({ groups, filters, updatedAt, onManage }: {
  groups: HostTeamGroups;
  filters: HostFilters;
  updatedAt: Date | null;
  onManage: (teamId: string) => void;
}) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const rows = groups.flatMap(group => group.teams.map(row => ({ ...row, status: group.id })));
  const matches = (row: (typeof rows)[number], status: StatusFilter) => status === 'all' ||
    (status === 'review' ? row.failed > 0 : status === 'started' ? row.team.started : row.status === status);
  const visible = rows.filter(row => matches(row, filter));

  return <div className="card host-monitor">
    <div className="section-head">
      <h2>Team activity</h2>
      {updatedAt && <p className="host-monitor-updated">Updated <time dateTime={updatedAt.toISOString()}>{time.format(updatedAt)} PHT</time></p>}
    </div>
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
                  return <li key={round.id} data-status={status}>
                    <span>R{round.id.slice(1)}</span>
                    {status === 'empty' ? <><span aria-hidden="true">—</span><span className="workspace-sr-only">No submission</span></> : submissionLabels[status]}
                  </li>;
                })}
              </ul>
            </> : <strong>{submissionLabels[latest?.status ?? 'empty']}</strong>}
          </div>
          <div className="host-monitor-latest">
            <span className="host-monitor-label">Latest submission</span>
            {latest ? <time dateTime={latest.submittedAt}>{submissionTime.format(new Date(latest.submittedAt))} PHT</time> : '—'}
          </div>
          <button type="button" className="secondary host-action host-monitor-action"
            aria-label={`Manage ${team.label} (Tier ${team.tier})`} onClick={() => onManage(team.id)}>Manage</button>
        </li>)}
      </ul>
    </>}
  </div>;
}
