import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { EventWorkspace } from './EventWorkspace';
import { clearConnectionError } from './event-ui';
import { DriverHandoff, EditorPanel, ReportPanel, WorkspaceBrief, WorkspaceFrame, WorkspaceSidebar } from './WorkspacePanels';
import { WorkspaceModules } from './WorkspaceModules';
import { JoinScreen, TeamLobby, WorkshopBackdrop } from './WorkshopScreens';
import { PolicyPage } from './PolicyPage';
import startMark from './media/start-logo.webp';
import type { EventState } from '../shared/event';
import { LeaderboardResults, type PracticeResult, type PublicResult } from './LeaderboardTable';
import type { CodeFiles, Submission, TeamState } from '../shared/event';
import { reconcileDraft, type LocalDraft } from './draft';
import { createRefreshGate } from './refresh';
import { requestForPayload, submissionSnapshot } from './submission';
import { groupHostTeams, hostTime, type HostAction, type HostAttemptHistory, type HostAuditEntry, type HostSnapshot, type HostSubmissionView, type HostTeam, type HostTeamGroups, type LeaderboardSort } from './host-ui';
import { HostMonitor, HostTeamFilters, type HostFilters } from './HostMonitor';
import { HostTeamDetail, type IntakeDraft } from './HostTeamDetail';
import { createHostDraftStore } from './host-drafts';
import { HostOperations } from './HostOperations';

type TeamCode = { code: string; teamId: string };
class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }
async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? { signal: AbortSignal.timeout(15_000) } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error || 'Request failed', response.status);
  return data as T;
}
const when = (date: string) => `${new Date(date).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Manila' })} PHT`;
const pointFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const roundStatus = (round: Pick<TeamState['round'], 'status' | 'opensAt' | 'locksAt'>) => round.status === 'locked' ? 'Locked' : round.status === 'before-open' && round.opensAt ? `Opens ${when(round.opensAt)}` : round.locksAt ? `Open until ${when(round.locksAt)}` : 'Open';

function usePolling(refresh: () => Promise<void>, active: boolean, cancelRead: () => void) {
  useEffect(() => {
    void refresh();
    return cancelRead;
  }, [refresh, cancelRead]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [refresh, active]);
}
function Status({ submission }: { submission: Submission | null }) {
  if (!submission) return <span>No submission recorded</span>;
  const { score, correct, accuracy, speed } = submission;
  const grade = submission.status === 'graded' ? [
    'Graded',
    score !== undefined && `${pointFormat.format(score)} points`,
    correct !== undefined && `${correct} correct`,
    accuracy !== undefined && `Accuracy ${pointFormat.format(accuracy)}`,
    speed !== undefined && `Speed ${pointFormat.format(speed)}`,
  ].filter(Boolean).join(' · ') : submission.status === 'failed' ? 'Grading failed' : 'Grading pending';
  return <span>Recorded {when(submission.submittedAt)} - {grade}</span>;
}
function Header({ view = 'workspace' }: { view?: 'join' | 'workspace' | 'host' }) {
  return <header className="top">
    <nav className="top-inner" aria-label="Workshop navigation">
      <a href="/" className="brand" aria-label="TechSTART Debug Detectives home">
        <span className="top-title"><strong>TechSTART</strong><span>Debug Detectives</span></span>
      </a>
      <a className="organizer-brand" href="https://www.start-dost.org/" target="_blank" rel="noreferrer" aria-label="DOST START website (opens in a new tab)">
        <img src={startMark} width="38" height="38" alt="" />
        <strong>DOST START</strong>
        <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="m4 12 8-8M6 4h6v6" /></svg>
      </a>
      <div className="top-actions">
        {view !== 'workspace' && <a className="nav-link nav-primary" href={view === 'join' ? '/host' : '/'}>
          {view === 'join' ? 'Facilitator' : 'Participant view'} <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="M3 8h10m0 0-4-4m4 4-4 4" /></svg>
        </a>}
      </div>
    </nav>
  </header>;
}
const readTeamCode = (teamId: string) => api<{ code: string }>(`/api/host/code?teamId=${encodeURIComponent(teamId)}`);
const readAttempts = (teamId: string, roundId: string) => api<HostAttemptHistory>(`/api/host/attempts?teamId=${encodeURIComponent(teamId)}&roundId=${encodeURIComponent(roundId)}`);
const readSubmission = (id: string) => api<HostSubmissionView>(`/api/host/submission?id=${encodeURIComponent(id)}`);
const readAudit = () => api<{ entries: HostAuditEntry[] }>('/api/host/audit');

function HostTeamList({ groups, filters, selectedId, onSelect, status, onStatus, onStart, busy, children }: {
  groups: HostTeamGroups;
  filters: HostFilters;
  selectedId?: string;
  onSelect: (id: string) => void;
  status: string;
  onStatus: (status: string) => void;
  onStart: (team: HostTeam) => void;
  busy: boolean;
  children: ReactNode;
}) {
  const visible = groups.filter(group => status === 'all' || status === group.id);
  return <section className="card host-teams" aria-labelledby="host-team-list-title">
    <h2 id="host-team-list-title" tabIndex={-1}>Teams</h2>
    {children}
    <HostTeamFilters {...filters} />
    <fieldset className="host-toggle host-team-status"><legend className="workspace-sr-only">Filter by status</legend>
      {Object.entries({ all: 'All', ready: 'Ready', review: 'Review', waiting: 'Waiting', started: 'Started' }).map(([value, label]) => <button key={value} type="button" className="secondary"
        aria-pressed={status === value} onClick={() => onStatus(value)}>{label}</button>)}
    </fieldset>
    {visible.length === 0 && <div className="host-empty">
      <p>No teams match these filters.</p>
      <button type="button" className="secondary" onClick={() => {
        filters.onQuery(''); filters.onTier('all'); onStatus('all');
      }}>Clear filters</button>
    </div>}
    {visible.map(group => <section className="host-team-group" key={group.id} aria-labelledby={`host-group-${group.id}`}>
      <h3 id={`host-group-${group.id}`}>{group.label} <span className="host-group-count">{group.teams.length}</span></h3>
      {group.teams.map(({ team, ready, submitted, latest }) => <div className="host-team host-team-row" key={team.id}>
        <button type="button" className="secondary host-team-toggle" id={`host-team-toggle-${team.id}`}
          aria-current={selectedId === team.id ? 'true' : undefined} onClick={() => onSelect(team.id)}>
          <span className="host-team-name">{team.label}</span>
          <span className="host-team-meta">Tier {team.tier} · {ready}/{team.members.length} ready
            {team.rounds && ` · ${submitted}/${team.rounds.length} submitted`}</span>
          {team.started && <span className="host-team-meta">{team.members.find(member => member.id === team.driverId)?.name ?? 'No driver assigned'}{latest && ` · Last submission ${hostTime.format(new Date(latest.submittedAt))} PHT`}</span>}
        </button>
        {group.id === 'ready' && <button type="button" className="host-action" disabled={busy}
          aria-label={`Start team ${team.label}`} onClick={() => onStart(team)}>Start</button>}
      </div>)}
    </section>)}
  </section>;
}

const hostTabs = [
  { id: 'teams', label: 'Teams' },
  { id: 'monitor', label: 'Live monitor' },
  { id: 'operations', label: 'Event controls' },
  { id: 'leaderboards', label: 'Leaderboards' },
] as const;
type HostTab = (typeof hostTabs)[number]['id'];
type HostLocation = { tab: HostTab; teamId: string | null; roundId: string | null };

function readHostLocation(): HostLocation {
  const params = new URLSearchParams(location.search);
  const tab = hostTabs.find(item => item.id === params.get('view'))?.id ?? 'teams';
  return { tab, teamId: params.get('team'), roundId: params.get('round') };
}

function Host() {
  const [intakeDrafts] = useState(createHostDraftStore<IntakeDraft>);
  const [snapshot, setSnapshot] = useState<HostSnapshot | null>(null);
  const [secret, setSecret] = useState('');
  const [warning, setWarning] = useState('');
  const [feedback, setFeedback] = useState('');
  const [checkingSession, setCheckingSession] = useState(true);
  const [busy, setBusy] = useState(false);
  const [issuedCode, setIssuedCode] = useState<TeamCode | null>(null);
  const [{ tab, teamId, roundId }, setHostLocation] = useState(readHostLocation);
  const [teamQuery, setTeamQuery] = useState('');
  const [teamTier, setTeamTier] = useState('all');
  const [teamStatus, setTeamStatus] = useState('all');
  const [createTier, setCreateTier] = useState(2);
  const [leaderboardTier, setLeaderboardTier] = useState('all');
  const [leaderboardQuery, setLeaderboardQuery] = useState('');
  const [leaderboardSort, setLeaderboardSort] = useState<LeaderboardSort>('rank');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [gate] = useState(createRefreshGate);
  const tabList = useRef<HTMLDivElement>(null);
  const refresh = useCallback(async () => {
    const finish = gate.beginRead();
    if (!finish) return;
    try {
      const data = await api<HostSnapshot>('/api/host');
      if (!finish()) return;
      setSnapshot(data);
      setUpdatedAt(new Date());
      setWarning('');
    } catch (err) {
      if (!finish()) return;
      if (err instanceof ApiError && err.status === 401) {
        intakeDrafts.clear();
        setSnapshot(null);
        setIssuedCode(null);
        setWarning('');
      } else {
        setWarning('Could not refresh the facilitator desk. Displayed information may be out of date.');
      }
    }
    setCheckingSession(false);
  }, [gate, intakeDrafts]);
  usePolling(refresh, snapshot !== null || Boolean(warning), gate.cancelRead);
  useEffect(() => {
    const restore = () => setHostLocation(readHostLocation());
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  function navigate(next: HostLocation) {
    const url = new URL(location.href);
    url.searchParams.set('view', next.tab);
    if (next.teamId) url.searchParams.set('team', next.teamId);
    else url.searchParams.delete('team');
    if (next.roundId) url.searchParams.set('round', next.roundId);
    else url.searchParams.delete('round');
    if (url.href !== location.href) history.pushState(null, '', url);
    setHostLocation(next);
  }

  function selectTab(next: HostTab) {
    navigate({ tab: next, teamId, roundId });
    tabList.current?.querySelector<HTMLButtonElement>(`#host-tab-${next}`)?.focus();
  }

  function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = hostTabs.findIndex(item => item.id === tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? hostTabs.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + hostTabs.length) % hostTabs.length;
    selectTab(hostTabs[next].id);
  }

  function manageTeam(id: string, round: string | null = null) {
    setIssuedCode(null);
    navigate({ tab: 'teams', teamId: id, roundId: round });
    requestAnimationFrame(() => document.getElementById(round ? `host-round-${round}` : 'host-team-title')?.focus());
  }

  function closeTeam() {
    setIssuedCode(null);
    navigate({ tab: 'teams', teamId: null, roundId: null });
    requestAnimationFrame(() => {
      const button = document.getElementById(`host-team-toggle-${teamId}`);
      (button ?? document.getElementById('host-team-list-title'))?.focus();
    });
  }

  const hostAction: HostAction = async (path, body) => {
    const finish = gate.beginWrite();
    if (!finish) throw new Error('Another action is in progress.');
    setBusy(true);
    try {
      return await api<Awaited<ReturnType<HostAction>>>(path, body);
    } finally {
      finish();
      await refresh();
      setBusy(false);
    }
  };

  async function login(event: FormEvent) {
    event.preventDefault();
    setFeedback('');
    try {
      await hostAction('/api/host/login', { secret });
      setSecret('');
    } catch (error) { setFeedback((error as Error).message); }
  }

  async function createTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const label = String(values.get('label')).trim();
    setFeedback('');
    try {
      const result = await hostAction('/api/host/teams', { label, tier: snapshot?.teams.some(team => team.fixedTier) ? 2 : createTier });
      form.reset();
      if (result.id && result.code) {
        manageTeam(result.id);
        setIssuedCode({ teamId: result.id, code: result.code });
      }
    } catch (error) { setFeedback((error as Error).message); }
  }

  async function startTeam(team: HostTeam) {
    setFeedback('');
    try {
      await hostAction('/api/host/start', { teamId: team.id });
      setFeedback(`${team.label} started.`);
    } catch (error) { setFeedback((error as Error).message); }
  }

  async function signOut() {
    setFeedback('');
    try {
      await hostAction('/api/host/logout', {});
      intakeDrafts.clear();
      setSnapshot(null);
      setIssuedCode(null);
      navigate({ tab: 'teams', teamId: null, roundId: null });
      setTeamQuery(''); setTeamTier('all'); setTeamStatus('all'); setLeaderboardTier('all'); setLeaderboardQuery(''); setLeaderboardSort('rank'); setFeedback('');
    } catch (error) { setFeedback((error as Error).message); }
  }

  const teams = snapshot?.teams ?? [];
  const eventMode = snapshot?.demo === false;
  const fixedTier = teams.some(team => team.fixedTier);
  const selected = teams.find(team => team.id === teamId);
  const serverTime = snapshot?.event?.serverTime;
  const groups = groupHostTeams(teams, teamQuery, teamTier, serverTime);
  const filters = { query: teamQuery, tier: teamTier, eventMode, onQuery: setTeamQuery, onTier: setTeamTier };
  const event = snapshot?.event;
  const nextRound = event?.rounds.find(round => round.opensAt > event.serverTime);
  const locked = event && event.serverTime >= event.locksAt;
  const standings = snapshot?.standings ?? [];
  const practice: PracticeResult[] = eventMode ? [] : teams.map(team => ({
    label: team.label, tier: team.tier, result: team.latestSubmission,
  }));
  const leaderboardTeams = [...standings, ...practice].filter(team =>
    (leaderboardTier === 'all' || String(team.tier) === leaderboardTier) && team.label.toLowerCase().includes(leaderboardQuery.trim().toLowerCase()));

  return <><Header view="host" /><main className="festive host-scene">
    <div className="page host" data-signed-in={Boolean(snapshot)}>
      {snapshot && <header className="host-overview">
        <div className="host-masthead">
          <div><h1>Facilitator desk</h1><span className="host-mode">{eventMode ? 'Live workshop' : 'Practice'}</span></div>
          <button type="button" className="secondary" disabled={busy} onClick={() => void signOut()}>Sign out</button>
        </div>
        <dl className="host-status-line" data-stale={Boolean(warning)}>
          {event && <div><dt>Server time</dt><dd>{hostTime.format(new Date(event.serverTime))} PHT</dd></div>}
          {event && <div><dt>{locked ? 'Submissions locked' : nextRound ? `Round ${nextRound.id.slice(1)} opens` : 'Submissions close'}</dt>
            <dd>{hostTime.format(new Date(locked || !nextRound ? event.locksAt : nextRound.opensAt))} PHT</dd></div>}
          <div><dt>{warning ? 'Last successful refresh' : 'Last refreshed'}</dt>
            <dd>{updatedAt ? `${hostTime.format(updatedAt)} PHT` : 'Waiting'}</dd></div>
        </dl>
      </header>}
      {warning && <p className="error" role="alert">{warning}</p>}
      {snapshot && feedback && <p className="notice" role="status">{feedback}</p>}
      {checkingSession ? <p className="card login" role="status">Loading facilitator desk…</p> : !snapshot ? <form className="card login" onSubmit={login}>
        <h1>Facilitator sign in</h1>
        <label>Facilitator key<input type="password" value={secret} onChange={e => setSecret(e.target.value)} required autoComplete="current-password" /></label>
        {feedback && <p className="error" role="alert">{feedback}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form> : <>
        <div className="module-nav">
          <div className="module-tabs host-tabs" ref={tabList} role="tablist" aria-label="Facilitator views" onKeyDown={navigateTabs}>
            {hostTabs.map(item => <button key={item.id} type="button" role="tab" className="secondary"
              id={`host-tab-${item.id}`} aria-controls={`host-panel-${item.id}`}
              aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1}
              onClick={() => selectTab(item.id)}>{item.label}</button>)}
          </div>
        </div>
        <section id="host-panel-teams" role="tabpanel" aria-labelledby="host-tab-teams" hidden={tab !== 'teams'}>
          <div className="host-layout" data-team-open={Boolean(selected)}>
            <div className="host-directory">
              <HostTeamList groups={groups} filters={filters} selectedId={selected?.id} onSelect={manageTeam}
                status={teamStatus} onStatus={setTeamStatus} onStart={team => void startTeam(team)} busy={busy}>
                <section className="host-setup" aria-labelledby="host-create-team-title">
                  <h3 id="host-create-team-title">Create a team</h3>
                  <form className="team-create" onSubmit={createTeam}>
                    <label>Team name<input name="label" maxLength={80} required placeholder="e.g. Team Orbit" /></label>
                    <fieldset className="host-toggle"><legend className="host-small">Tier</legend>
                      {fixedTier ? <button type="button" className="secondary" aria-pressed="true" disabled>Tier 2 · fixed for pilot</button> : [1, 2, 3].map(tier => <button key={tier} type="button" className="secondary" aria-pressed={createTier === tier}
                        onClick={() => setCreateTier(tier)}>Tier {tier}</button>)}
                    </fieldset>
                    <button type="submit" disabled={busy}>{busy ? 'Working…' : 'Create team'}</button>
                  </form>
                </section>
              </HostTeamList>
            </div>
            {selected ? <HostTeamDetail key={selected.id} team={selected} roundId={roundId} busy={busy} active={tab === 'teams'}
              issuedCode={issuedCode?.teamId === selected.id ? issuedCode.code : undefined} readCode={readTeamCode}
              readAttempts={readAttempts} readSubmission={readSubmission} teams={teams} action={hostAction} onBack={closeTeam} onRound={id => navigate({ tab: 'teams', teamId, roundId: id })} drafts={intakeDrafts} />
              : <div className="card host-detail-empty"><h2>{teamId ? 'Team unavailable' : 'Team details'}</h2>
                <p>{teamId ? 'This team is unavailable in the current session.' : 'Select a team to manage its roster, driver, and submissions.'}</p></div>}
          </div>
        </section>
        <section id="host-panel-monitor" role="tabpanel" aria-labelledby="host-tab-monitor" hidden={tab !== 'monitor'}>
          <HostMonitor groups={groups} filters={filters} onManage={manageTeam} onStart={team => void startTeam(team)} busy={busy} totals={teams} event={event} />
        </section>
        <section id="host-panel-operations" role="tabpanel" aria-labelledby="host-tab-operations" hidden={tab !== 'operations'}>
          <HostOperations snapshot={snapshot} stale={Boolean(warning)} busy={busy} action={hostAction} onManage={manageTeam} readAudit={readAudit} />
        </section>
        <section id="host-panel-leaderboards" role="tabpanel" aria-labelledby="host-tab-leaderboards" hidden={tab !== 'leaderboards'}>
          <div className="host-leaderboard-heading">
            <h2>Leaderboards</h2>
            <div className="host-control-actions host-leaderboard-controls">
              <fieldset className="host-toggle"><legend className="workspace-sr-only">Filter leaderboard by tier</legend>
                {['all', '1', '2', '3'].map(value => <button key={value} type="button" className="secondary" aria-pressed={leaderboardTier === value}
                  onClick={() => setLeaderboardTier(value)}>{value === 'all' ? 'All tiers' : `Tier ${value}`}</button>)}
              </fieldset>
              <label>Search teams<input type="search" value={leaderboardQuery} onChange={event => setLeaderboardQuery(event.target.value)} placeholder="Team name" /></label>
              <label>Sort by<select value={leaderboardSort} onChange={event => setLeaderboardSort(event.target.value as LeaderboardSort)}>
                <option value="rank">Official rank</option><option value="points">Points</option><option value="team">Team name</option>
              </select></label>
              <a className="button-link secondary" href="/projection">Open projection</a>
            </div>
          </div>
          <LeaderboardResults teams={leaderboardTeams} sort={leaderboardSort} />
        </section>
      </>}
    </div>
  </main></>;
}


function ParticipantApp() {
  const [state, setState] = useState<TeamState | EventState | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [draft, setDraft] = useState<LocalDraft>({ code: '', baseVersion: 0, dirty: false }); const draftRef = useRef(draft); draftRef.current = draft;
  const [file, setFile] = useState<keyof CodeFiles>('html'); const [target, setTarget] = useState('');
  const [report, setReport] = useState({ cause: '', fix: '', prevention: '' }); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  const requestRef = useRef<{ key: string; payload: string } | null>(null); const previousDriver = useRef<string | null>(null);
  const accept = useCallback((next: TeamState | EventState) => { setState(next); setDraft(current => reconcileDraft(current, next.draft)); if (previousDriver.current && previousDriver.current !== next.driverId) setNotice('Driver control changed. Your unsaved edits are still here.'); previousDriver.current = next.driverId; }, []);
  const [gate] = useState(createRefreshGate);
  const refresh = useCallback(async () => {
    const finish = gate.beginRead();
    if (!finish) return;
    try {
      const next = await api<TeamState>('/api/state');
      if (!finish()) return;
      accept(next);
      setError(clearConnectionError);
    } catch (err) {
      if (!finish()) return;
      if (err instanceof ApiError && err.status === 401) setState(null);
      else setError(`Connection issue: ${(err as Error).message}`);
    }
    setLoading(false);
  }, [accept, gate]);
  usePolling(refresh, state !== null && (state.demo || !state.team.started), gate.cancelRead);

  async function mutate(operation: () => Promise<void>, refreshAfter = false) {
    const finish = gate.beginWrite();
    if (!finish) return;
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (err) {
      setError((err as Error).message);
      refreshAfter = state !== null;
    } finally {
      finish();
      setBusy(false);
    }
    if (refreshAfter) await refresh();
  }
  async function action(path: string, body: unknown) {
    await mutate(async () => { accept(await api<TeamState>(path, body)); });
  }
  async function join(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); await action('/api/join', { code: f.get('code'), name: f.get('name'), email: f.get('email') }); }
  async function save() {
    await mutate(async () => {
      const sent = draftRef.current;
      const next = await api<TeamState>('/api/draft', { ...(sent.files ? { files: sent.files } : { code: sent.code }), expectedTeamTier: state?.team.tier, expectedVersion: sent.baseVersion });
      setState(next);
      setDraft(current => current.code === sent.code && JSON.stringify(current.files) === JSON.stringify(sent.files)
        ? reconcileDraft({ ...current, dirty: false }, next.draft)
        : { ...current, baseVersion: next.draft.version, conflict: false });
      setNotice('Draft saved.');
    });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    await mutate(async () => {
      if (!state?.demo) return;
      const submission = { roundId: 'r1', report, ...submissionSnapshot(state, draftRef.current) };
      const payload = JSON.stringify(submission);
      requestRef.current = requestForPayload(requestRef.current, payload, () => crypto.randomUUID());
      const result = await api<Submission>('/api/submit', { ...submission, expectedTeamTier: state?.team.tier, requestId: requestRef.current.key });
      setNotice(`Case Report recorded ${when(result.submittedAt)}.`);
      requestRef.current = null;
    }, true);
  }
  const driver = state?.driverId === state?.me.id;
  const banner = <div role="status" aria-live="polite">{state?.announcement && <p className="notice participant-announcement">{state.announcement.message}</p>}{state?.tierAnnouncement && <p className="notice participant-announcement">{state.tierAnnouncement.message}</p>}</div>;
  if (!state) return <><Header view="join" /><JoinScreen busy={busy} error={error} loading={loading} onJoin={join} /></>;
  if (!state.team.started) return <><Header view="join" />{banner}<TeamLobby state={state} busy={busy} error={error} notice={notice}
    onReady={() => void action('/api/ready', { ready: !state.me.ready })}
    onStart={() => void action('/api/lobby/start', state.demo ? {} : { expectedTeamId: state.team.id })}
    onProfile={profile => void action('/api/lobby/profile', profile)}
    onReaction={reaction => void action('/api/lobby/reaction', { reaction })} /></>;
  if (!state.demo) return <><Header /><EventWorkspace initial={state} api={api} onRejoin={() => {
    setState(null); setError(''); setNotice('');
  }} /></>;
  const driverName = state.members.find(member => member.id === state.driverId)?.name ?? 'Unknown';
  return <><Header />{banner}<WorkspaceFrame>
    <div className="section-head page-heading">
      <div><h1>Round 1 workspace</h1><p>{state.team.label} · Tier {state.team.tier}</p></div>
      <span className="pill">Driver: {driverName}{driver ? ' (you)' : ''}</span>
    </div>
    <WorkspaceBrief title={state.round.title ?? 'Practice case'}
      description={state.round.brief ?? 'Change the message to say Hello, detectives!'}
      timing={<span>{roundStatus(state.round)}</span>} />
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <WorkspaceSidebar problemSets={<div className="practice-problem">
      <span className="problem-number"><span className="workspace-sr-only">Round </span>1</span>
      <strong>{state.round.title ?? 'Practice case'}</strong>
      <span className={state.latestSubmission ? 'problem-status problem-submitted' : 'problem-status'}>
        {state.latestSubmission ? 'Submitted' : !state.round.open ? 'Locked' : 'Current'}
      </span>
    </div>} clues={<section className="guide-section" aria-labelledby="practice-clues-title">
      <h2 id="practice-clues-title">Clues</h2>
      <p className="clue-empty">No guided clues for this practice case.</p>
    </section>}>
      <WorkspaceModules files={draft.files ?? { html: draft.code, css: '', js: '' }}
        editor={run => <EditorPanel onRun={run} draft={draft} file={file} driver={driver} locked={state.round.status === 'locked'} busy={busy}
          version={state.draft.version} onFile={setFile}
          onEdit={value => setDraft(current => current.files
            ? { ...current, files: { ...current.files, [file]: value }, dirty: true }
            : { ...current, code: value, dirty: true })}
          onSave={() => void save()}
          onRestore={() => setDraft(reconcileDraft({ code: '', baseVersion: 0, dirty: false }, state.draft))}>
          {driver && <DriverHandoff teammates={state.members.filter(member => member.id !== state.me.id)}
            target={target} busy={busy} dirty={draft.dirty} onTarget={setTarget}
            onPass={() => { void action('/api/driver', { participantId: target }); setTarget(''); }} />}
        </EditorPanel>}
        report={<ReportPanel description={driver ? 'Your current code goes with this ungraded report.' : 'The team’s saved code goes with this ungraded report.'}
          status={state.latestSubmission ? <Status submission={state.latestSubmission} /> : undefined} disabled={busy || !state.round.open} onSubmit={submit}>
          {(['cause', 'fix', 'prevention'] as const).map(field => <label key={field}>
            {field === 'cause' ? 'What caused the issue?' : field === 'fix' ? 'What did you change?' : 'How could you prevent it?'}
            <textarea required maxLength={2000} value={report[field]} onChange={event => setReport({ ...report, [field]: event.target.value })} />
          </label>)}
        </ReportPanel>} />
    </WorkspaceSidebar>
  </WorkspaceFrame></>;
}

function Projection() {
  const [projection, setProjection] = useState<{ eventMode?: boolean; publishedAt?: string | null; publishedStandings?: PublicResult[]; teams: PublicResult[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { const refresh = () => { void api<{ eventMode?: boolean; publishedAt?: string | null; publishedStandings?: PublicResult[]; teams: PublicResult[] }>('/api/host/projection').then(data => { setProjection(data); setError(''); }).catch(err => {
    if (err instanceof ApiError && err.status === 401) setProjection(null);
    setError('Facilitator sign in required or connection unavailable.');
  }); }; refresh(); const timer = setInterval(refresh, 3000); return () => clearInterval(timer); }, []);
  return <><Header /><main className="festive projection-scene">
    <WorkshopBackdrop />
    <div className="page projection">
    <div className="projection-heading">
      <h1>Team results</h1>
      <button className="secondary" type="button" onClick={() => {
        if (window.history.length > 1) window.history.back();
        else window.location.assign('/host');
      }}>Return</button>
    </div>
    {error && <p className="error" role="alert">{error} <a href="/host">Facilitator sign in</a></p>}
    {!projection && !error && <p role="status">Loading team results…</p>}
    {projection?.eventMode && projection.publishedStandings === undefined && <p className="card" role="status">Official results are waiting for facilitator review and publication.</p>}
    {projection && (projection.eventMode ? projection.publishedStandings !== undefined : true) && <>
      {projection.eventMode && projection.publishedAt && <p>Published <time dateTime={projection.publishedAt}>{hostTime.format(new Date(projection.publishedAt))} PHT</time></p>}
      <LeaderboardResults teams={projection.eventMode ? projection.publishedStandings ?? [] : projection.teams} />
    </>}
    </div>
  </main></>;
}
export default function App() {
  const path = location.pathname;
  if (path === '/privacy' || path === '/terms') {
    return <><Header /><PolicyPage policy={path === '/privacy' ? 'privacy' : 'terms'} /></>;
  }
  if (path === '/projection') return <Projection />;
  if (path === '/host' || new URLSearchParams(location.search).has('host')) return <Host />;
  return <ParticipantApp />;
}
