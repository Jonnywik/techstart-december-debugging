import { useEffect, useState } from 'react';
import { gradingStalled, hostDateTime, type BulkResult, type HostAction, type HostAuditEntry, type HostSnapshot } from './host-ui';
import { MAX_FALLBACK_QUEUE_BYTES, parseFallbackQueue, type FallbackQueuePayload } from './fallback-queue';

type Target = { id: string; label: string };
type QueueRow = { payload: FallbackQueuePayload; status: 'queued' | 'ready' | 'recorded' | 'rejected'; message?: string };
const clock = new Intl.DateTimeFormat('en-PH', { timeStyle: 'medium', timeZone: 'Asia/Manila' });

function BulkControls({ kind, targets, disabled, action, hidden }: {
  kind: 'start' | 'retry'; targets: Target[]; disabled: boolean; action: HostAction; hidden: boolean;
}) {
  const [chosen, setChosen] = useState<Target[]>([]);
  const [review, setReview] = useState(false);
  const [outcomes, setOutcomes] = useState<(BulkResult & { label: string })[]>([]);
  const [error, setError] = useState('');
  const start = kind === 'start';
  const title = start ? 'Start teams' : 'Retry failed grades';
  const available = new Set(targets.map(target => target.id));
  const unavailable = chosen.filter(target => !available.has(target.id));

  function toggle(target: Target) {
    setChosen(current => current.some(item => item.id === target.id)
      ? current.filter(item => item.id !== target.id) : [...current, target]);
  }

  async function apply() {
    setError('');
    try {
      const result = await action('/api/host/bulk', { action: kind, ids: chosen.map(item => item.id) });
      setOutcomes((result.results ?? []).map(item => ({ ...item, label: chosen.find(target => target.id === item.id)?.label ?? item.id })));
      setChosen([]);
      setReview(false);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return <section className="host-bulk" aria-label={title} hidden={hidden}>
    {targets.length === 0 && !review && <p>{start ? 'No teams are ready to start.' : 'No selected submissions have failed grading.'}</p>}
    {review ? <>
      <h3>Review {chosen.length} {start ? 'teams' : 'submissions'}</h3>
      <ul className="host-bulk-targets">{chosen.map(item => <li key={item.id}>
        <span>{item.label}</span><span>{available.has(item.id) ? 'Eligible' : start ? 'Started or no longer ready' : 'No longer selected or failed'}</span>
      </li>)}</ul>
      <div className="host-control-actions">
        <button type="button" disabled={disabled} onClick={() => void apply()}>{title}</button>
        <button type="button" className="secondary" disabled={disabled} onClick={() => setReview(false)}>Edit selection</button>
      </div>
    </> : <>
      {targets.length + unavailable.length > 0 && <fieldset className="host-bulk-targets">
        <legend>{start ? 'Teams with at least three ready members' : 'Failed submissions that count toward results'}</legend>
        {targets.map(target => <label key={target.id}><input type="checkbox" checked={chosen.some(item => item.id === target.id)}
          onChange={() => toggle(target)} />{target.label}</label>)}
        {unavailable.map(target => <label key={target.id}><input type="checkbox" checked
          onChange={() => toggle(target)} />{target.label} (no longer eligible)</label>)}
      </fieldset>}
      {chosen.length > 0 && <button type="button" className="secondary" disabled={disabled} onClick={() => {
        setError(''); setOutcomes([]); setReview(true);
      }}>Review selection ({chosen.length})</button>}
    </>}
    {error && <p className="error" role="alert">{error}</p>}
    {outcomes.length > 0 && <div role="status" className="host-bulk-outcomes">
      <h3>Batch results</h3>
      <ul>{outcomes.map(item => <li key={item.id}><strong>{item.label}</strong> · {item.status} · {item.message}</li>)}</ul>
    </div>}
  </section>;
}

function AnnouncementCard({ announcement, tierAnnouncements, stale, busy, action }: {
  announcement: HostSnapshot['announcement']; tierAnnouncements: HostSnapshot['tierAnnouncements']; stale: boolean; busy: boolean; action: HostAction;
}) {
  const [audience, setAudience] = useState<'all' | 1 | 2 | 3>('all');
  const [drafts, setDrafts] = useState<Partial<Record<'all' | 1 | 2 | 3, string>>>({});
  const [feedback, setFeedback] = useState('');
  const draft = drafts[audience] ?? '';
  const current = audience === 'all' ? announcement : tierAnnouncements?.[audience] ?? null;
  const audienceLabel = audience === 'all' ? 'All teams' : `Tier ${audience}`;

  async function post(message: string) {
    setFeedback('');
    try {
      await action('/api/host/announcement', audience === 'all' ? { message } : { tier: audience, message });
      if (message) setDrafts(currentDrafts => ({ ...currentDrafts, [audience]: '' }));
      setFeedback(message ? `${audienceLabel} announcement posted.` : `${audienceLabel} announcement cleared.`);
    } catch (cause) { setFeedback((cause as Error).message || 'Announcement rejected.'); }
  }

  return <section className="card host-announcement">
    <h2>Announcements</h2>
    <fieldset className="host-toggle announcement-audience"><legend>Audience</legend>
      {(['all', 1, 2, 3] as const).map(value => <button key={value} type="button" className="secondary" aria-pressed={audience === value}
        onClick={() => setAudience(value)}>{value === 'all' ? 'All teams' : `Tier ${value}`}</button>)}
    </fieldset>
    <p>{current ? <>{current.message} <span className="host-small">posted {hostDateTime.format(new Date(current.updatedAt))} PHT</span></> : `No ${audienceLabel.toLowerCase()} notice posted.`}</p>
    <form className="host-intake-form" onSubmit={event => { event.preventDefault(); void post(draft.trim()); }}>
      <label>Participant message<textarea value={draft} maxLength={280} onChange={event => setDrafts(currentDrafts => ({ ...currentDrafts, [audience]: event.target.value }))} /></label>
      <span className="host-small">{draft.length}/280</span>
      <div className="host-control-actions">
        <button type="submit" disabled={busy || stale || draft.trim() === ''}>Post to {audienceLabel}</button>
        {current && <button type="button" className="secondary" disabled={busy || stale} onClick={() => void post('')}>Clear {audienceLabel} notice</button>}
      </div>
    </form>
    <p role="status">{feedback}</p>
  </section>;
}

function auditSummary(result: unknown) {
  if (!result || typeof result !== 'object') return '';
  const text = ['reason', 'name', 'message', 'status'].map(key => (result as Record<string, unknown>)[key]).find(item => typeof item === 'string' && item);
  return typeof text === 'string' ? text.slice(0, 140) : '';
}

function ActivityLog({ snapshot, readAudit }: {
  snapshot: HostSnapshot; readAudit: () => Promise<{ entries: HostAuditEntry[] }>;
}) {
  const [entries, setEntries] = useState<HostAuditEntry[] | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { teams } = snapshot;
  const submissionLabels = new Map(teams.flatMap(team => (team.rounds ?? []).flatMap(round => round.selected
    ? [[round.selected.id, `${team.label} · Round ${round.id.slice(1)}`] as const] : [])));
  const targetLabel = (target: string) => teams.find(team => team.id === target)?.label ?? submissionLabels.get(target) ?? target;
  const query = filter.trim().toLowerCase();
  const visible = (entries ?? [])
    .filter(entry => !query || targetLabel(entry.target).toLowerCase().includes(query) || entry.action.toLowerCase().includes(query))
    .slice(0, 50);

  async function load() {
    setLoading(true); setError('');
    try { setEntries((await readAudit()).entries); setLoadedAt(new Date()); }
    catch (cause) { setError((cause as Error).message || 'Activity log unavailable.'); }
    finally { setLoading(false); }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: Refetching on every snapshot change is the intended live refresh.
  useEffect(() => { if (entries) void load(); }, [snapshot]);

  return <section className="card host-audit">
    <div className="section-head"><h2>Activity log</h2>
      <button type="button" className="secondary" disabled={loading} onClick={() => void load()}>{entries ? 'Refresh' : 'Load'}</button>
    </div>
    {loadedAt && <p className="host-small">Loaded {clock.format(loadedAt)} PHT</p>}
    <label>Filter<input type="search" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Team or action" /></label>
    {error && <p className="error" role="alert">{error}</p>}
    {entries && visible.length === 0 && <p className="host-empty">No matching entries.</p>}
    {visible.length > 0 && <ol>{visible.map(entry => <li key={`${entry.recordedAt}|${entry.action}|${entry.target}`}>
      <time dateTime={entry.recordedAt}>{hostDateTime.format(new Date(entry.recordedAt))} PHT</time> · <strong>{entry.action}</strong> · {targetLabel(entry.target)}
      {auditSummary(entry.result) && <> · {auditSummary(entry.result)}</>}
    </li>)}</ol>}
  </section>;
}

export function HostOperations({ snapshot, stale, busy, action, onManage, readAudit }: {
  snapshot: HostSnapshot; stale: boolean; busy: boolean; action: HostAction;
  onManage: (teamId: string, roundId?: string) => void; readAudit: () => Promise<{ entries: HostAuditEntry[] }>;
}) {
  const [kind, setKind] = useState<'start' | 'retry'>('start');
  const [regradeTier, setRegradeTier] = useState<number | null>(null);
  const [regradeRound, setRegradeRound] = useState<string | null>(null);
  const [regradeFeedback, setRegradeFeedback] = useState('');
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [queueError, setQueueError] = useState('');
  const [incidentReason, setIncidentReason] = useState('');
  const [incidentFeedback, setIncidentFeedback] = useState('');
  const [publishReason, setPublishReason] = useState('');
  const [publishFeedback, setPublishFeedback] = useState('');
  const { event, completion, teams } = snapshot;
  if (!event) return <div className="host-event-grid">
    <AnnouncementCard announcement={snapshot.announcement} tierAnnouncements={snapshot.tierAnnouncements} stale={stale} busy={busy} action={action} />
    <section className="card host-event-practice">
      <h2>Event controls</h2><p>The schedule, grading summary, and bulk actions are available in live workshop mode.</p>
    </section>
  </div>;

  const eligibleTeams = teams.filter(team => !team.started && team.members.filter(member => member.ready).length >= 3)
    .map(team => ({ id: team.id, label: `${team.label} (Tier ${team.tier})` }));
  const failed = teams.flatMap(team => (team.rounds ?? []).flatMap(round => round.selected?.status === 'failed'
    ? [{ id: round.selected.id, label: `${team.label} (Tier ${team.tier}) · Round ${round.id.slice(1)}`, teamId: team.id, roundId: round.id }] : []));
  const oldest = event.grading.oldestPendingAt;
  const minutes = oldest === null ? null : Math.max(0, Math.floor((Date.parse(event.serverTime) - Date.parse(oldest)) / 60000));
  const stalled = oldest !== null && gradingStalled(oldest, event.serverTime);
  const unresolved = teams.flatMap(team => (team.rounds ?? []).flatMap(round => round.selected && ['pending', 'failed'].includes(round.selected.status)
    ? [{ team, round }] : []));
  const canPublish = Date.parse(event.serverTime) >= Date.parse(event.locksAt);

  async function importFallbackQueue(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setQueueError('');
    if (file.size > MAX_FALLBACK_QUEUE_BYTES) { setQueueError('Queue file must be no larger than 1 MB.'); return; }
    try {
      const payloads = parseFallbackQueue(await file.text());
      setQueue(payloads.map(payload => ({ payload, status: 'ready' })));
    } catch (cause) { setQueueError((cause as Error).message); }
  }

  async function recordFallback(index: number) {
    const row = queue[index];
    if (!row || row.status === 'queued' || row.status === 'recorded') return;
    setQueue(current => current.map((item, at) => at === index ? { ...item, status: 'queued', message: undefined } : item));
    try {
      const { requestId: _requestId, ...payload } = row.payload;
      await action('/api/host/fallback', { ...payload, requestId: row.payload.requestId });
      setQueue(current => current.map((item, at) => at === index ? { ...item, status: 'recorded', message: undefined } : item));
    } catch (cause) {
      setQueue(current => current.map((item, at) => at === index ? { ...item, status: 'rejected', message: (cause as Error).message || 'Fallback rejected.' } : item));
    }
  }

  async function setIncident(submission: React.FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    const reason = incidentReason.trim();
    if (!event) return;
    if (!reason) { setIncidentFeedback('Enter a reason.'); return; }
    const active = !event.incident?.active;
    if (!window.confirm(active ? 'Record an active incident for the event?' : 'Resolve the active incident?')) return;
    setIncidentFeedback('Saving incident decision…');
    try {
      await action('/api/host/incident', { active, reason });
      setIncidentReason(''); setIncidentFeedback(active ? 'Incident declared.' : 'Incident resolved.');
    } catch (cause) { setIncidentFeedback((cause as Error).message || 'Incident update rejected.'); }
  }

  async function publish(submission: React.FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    const reason = publishReason.trim();
    if (!event) return;
    if (!reason) { setPublishFeedback('Enter a reason.'); return; }
    if (event.publishedAt && !window.confirm('Replace the currently published results snapshot with the reviewed live standings?')) return;
    setPublishFeedback('Publishing reviewed standings…');
    try {
      await action('/api/host/publish', { reason });
      setPublishReason(''); setPublishFeedback('Standings published.');
    } catch (cause) { setPublishFeedback((cause as Error).message || 'Publication rejected.'); }
  }

  function downloadTeamReferences() {
    const file = new Blob([JSON.stringify(teams.map(({ id, label, tier }) => ({ id, label, tier })), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a'); link.href = url; link.download = 'team-references.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return <div className="host-event-grid">
    <section className="card host-service">
      <div className="section-head"><h2>Service status</h2><span className="host-service-state" data-stale={stale}>{stale ? 'Data is stale' : 'Connected'}</span></div>
      <dl>
        <div><dt>Pending grades</dt><dd>{event.grading.pending}</dd></div>
        <div><dt>Failed grades</dt><dd>{event.grading.failed}</dd></div>
        <div><dt>Oldest pending submission</dt><dd className={stalled ? 'error' : undefined}>{minutes === null ? 'None' : stalled ? `Grading stalled · ${minutes} min` : minutes === 0 ? 'Under 1 minute' : `${minutes} min since receipt`}</dd></div>
        {event.health && <>
          <div><dt>Submissions, last 5 minutes</dt><dd>{event.health.submissions5m.successful} accepted · {event.health.submissions5m.rejected} rejected</dd></div>
          <div><dt>Runner</dt><dd>{event.health.runner.status}{event.health.runner.observedAt ? ` · checked ${hostDateTime.format(new Date(event.health.runner.observedAt))} PHT` : ''}</dd></div>
        </>}
      </dl>
      {failed.length > 0 && <details>
        <summary>Review failed grades individually</summary>
        <ul className="host-failure-list">{failed.map(item => <li key={item.id}>
          <button type="button" className="secondary host-action" onClick={() => onManage(item.teamId, item.roundId)}>{item.label}</button>
        </li>)}</ul>
      </details>}
    </section>
    <section className="card host-bulk-panel">
      <h2>Bulk actions</h2>
      <fieldset className="host-toggle"><legend className="workspace-sr-only">Bulk action</legend>
        {(['start', 'retry'] as const).map(value => <button key={value} type="button" className="secondary" aria-pressed={kind === value} disabled={busy}
          onClick={() => setKind(value)}>{value === 'start' ? 'Start teams' : 'Retry failed grades'}</button>)}
      </fieldset>
      {(['start', 'retry'] as const).map(value => <BulkControls key={value} kind={value} hidden={kind !== value}
        targets={value === 'start' ? eligibleTeams : failed} disabled={busy || stale} action={action} />)}
      <details>
        <summary>Regrade a tier and round</summary>
        <form className="host-intake-form" onSubmit={async submission => {
          submission.preventDefault();
          if (regradeTier === null || regradeRound === null) return;
          const tier = regradeTier;
          const roundId = regradeRound;
          if (!window.confirm(`Regrade the selected attempts for Tier ${tier}, Round ${roundId.slice(1)}?`)) return;
          setRegradeFeedback('Queuing regrades…');
          try {
            const { queued } = await action('/api/host/regrade', { tier, roundId });
            setRegradeFeedback(`Queued ${queued ?? 0} for regrading.`);
            setRegradeTier(null); setRegradeRound(null);
          } catch (error) {
            setRegradeFeedback(error instanceof Error ? error.message : 'Unable to queue regrades.');
          }
        }}>
          <fieldset className="host-toggle"><legend className="host-small">Tier</legend>
            {[1, 2, 3].map(tier => <button key={tier} type="button" className="secondary" aria-pressed={regradeTier === tier} disabled={busy || stale}
              onClick={() => setRegradeTier(tier)}>Tier {tier}</button>)}
          </fieldset>
          <fieldset className="host-toggle"><legend className="host-small">Round</legend>
            {event.rounds.map(round => <button key={round.id} type="button" className="secondary" aria-pressed={regradeRound === round.id} disabled={busy || stale}
              onClick={() => setRegradeRound(round.id)}>Round {round.id.slice(1)}</button>)}
          </fieldset>
          <button type="submit" disabled={busy || stale || regradeTier === null || regradeRound === null}>Queue regrades</button>
          <p role="status">{regradeFeedback}</p>
        </form>
      </details>
    </section>
    <AnnouncementCard announcement={snapshot.announcement} tierAnnouncements={snapshot.tierAnnouncements} stale={stale} busy={busy} action={action} />
    <section className="card host-schedule">
      <h2>Workshop schedule</h2>
      <p className="host-schedule-lock"><strong>Submission cutoff</strong><time dateTime={event.locksAt}>{hostDateTime.format(new Date(event.locksAt))} PHT</time></p>
      {completion && <p>{completion.completed} of {completion.teams} teams submitted Rounds 1–4
        {completion.teams > 0 && ` (${(100 * completion.completed / completion.teams).toFixed(1)}%)`}. Target 80%.</p>}
      <details>
        <summary>View round times</summary>
        <ol>{event.rounds.map(round => <li key={round.id}>
          <span>Round {round.id.slice(1)}</span><time dateTime={round.opensAt}>{hostDateTime.format(new Date(round.opensAt))} PHT</time>
        </li>)}</ol>
      </details>
    </section>
    <section className="card host-incident">
      <h2>Incident & fallback</h2>
      <p>{event.incident?.active ? `Active since ${hostDateTime.format(new Date(event.incident.at))} PHT: ${event.incident.reason}` : 'No active incident.'}</p>
      <details>
        <summary>{event.incident?.active ? 'Resolve an incident' : 'Declare an incident'}</summary>
        <form className="host-intake-form" onSubmit={event => void setIncident(event)}>
          <label>{event.incident?.active ? 'Resolution reason' : 'Incident reason'}<textarea value={incidentReason} onChange={event => setIncidentReason(event.target.value)} maxLength={2000} required /></label>
          <button type="submit" disabled={busy || stale}>{event.incident?.active ? 'Resolve incident' : 'Declare incident'}</button>
        </form>
      </details>
      <p role="status">{incidentFeedback}</p>
      <details>
        <summary>Offline submission intake</summary>
        <a className="button-link secondary" href="/facilitator-offline-intake.txt" download>Download offline intake worksheet</a>
        <label>Offline intake JSON<input type="file" accept="application/json,.json" onChange={event => void importFallbackQueue(event)} disabled={busy} /></label>
        {queueError && <p className="error" role="alert">{queueError}</p>}
        {queue.length > 0 && <ol>{queue.map((row, index) => {
          const team = teams.find(candidate => candidate.id === row.payload.teamId);
          const status = row.payload.verified ? `Verified receipt${row.payload.receivedAt ? ` · ${hostDateTime.format(new Date(row.payload.receivedAt))} PHT` : ''}` : 'Accuracy-only';
          return <li key={`${row.payload.requestId}-${row.payload.teamId}-${row.payload.roundId}`}>
            <p>{team?.label ?? row.payload.teamId} · Round {row.payload.roundId.slice(1)} · Ref {row.payload.requestId} · {status}</p>
            <p role="status">{row.status === 'ready' ? 'Ready to record' : row.status === 'queued' ? 'Queued' : row.status === 'recorded' ? 'Recorded' : `Rejected${row.message ? `: ${row.message}` : ''}`}</p>
            {row.status !== 'recorded' && <button type="button" className="secondary" disabled={busy || row.status === 'queued' || stale} onClick={() => void recordFallback(index)}>{row.status === 'rejected' ? 'Retry record' : 'Record fallback'}</button>}
          </li>;
        })}</ol>}
      </details>
    </section>
    <section className="card host-publication">
      <h2>Publish results</h2>
      <p>{event.publishedAt ? <>Current snapshot published <time dateTime={event.publishedAt}>{hostDateTime.format(new Date(event.publishedAt))} PHT</time>.</> : 'No official results snapshot has been published.'}</p>
      <p>{unresolved.length} selected submissions still need grading review{event.incident?.active ? ' · an incident remains active' : ''}.</p>
      {unresolved.length > 0 && <details>
        <summary>Review unresolved submissions</summary>
        <ul>{unresolved.map(({ team, round }) => <li key={`${team.id}-${round.id}`}>
          <button type="button" className="secondary host-action" onClick={() => onManage(team.id, round.id)}>{team.label} · Round {round.id.slice(1)} · {round.selected?.status}{round.blocker ? ` · ${round.blocker}` : ''}</button>
        </li>)}</ul>
      </details>}
      {event.incident?.active && <p className="error" role="status">Resolve or review the active incident before publication: {event.incident.reason}</p>}
      {canPublish ? <details>
        <summary>Review and publish</summary>
        <form className="host-intake-form" onSubmit={event => void publish(event)}>
          <label>Publication reason<textarea value={publishReason} onChange={event => setPublishReason(event.target.value)} maxLength={2000} required /></label>
          <button type="submit" disabled={busy || stale || unresolved.length > 0 || Boolean(event.incident?.active)}>Publish reviewed standings</button>
        </form>
      </details> : <p className="host-small">Publication opens after submissions close.</p>}
      <p role="status">{publishFeedback}</p>
    </section>
    <section className="card host-exports">
      <h2>Exports</h2>
      <div className="host-control-actions">
        <a className="button-link secondary" href="/api/host/export" download="event-results.json">Download private results</a>
        <button type="button" className="secondary" onClick={downloadTeamReferences}>Download team references (JSON)</button>
      </div>
    </section>
    <ActivityLog snapshot={snapshot} readAudit={readAudit} />
  </div>;
}
