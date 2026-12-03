import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { EventWorkspace } from './EventWorkspace';
import { DriverHandoff, EditorPanel, ReportPanel, WorkspaceBrief, WorkspaceFrame, WorkspaceSidebar } from './WorkspacePanels';
import { WorkspaceModules } from './WorkspaceModules';
import { JoinScreen, TeamLobby, WorkshopBackdrop } from './WorkshopScreens';
import { PolicyPage } from './PolicyPage';
import startMark from './media/start-logo.webp';
import type { EventState, LeaderboardEntry } from '../shared/event';
import { LeaderboardTable } from './LeaderboardTable';
import type { CodeFiles, Submission, TeamState } from '../shared/event';
import { reconcileDraft, type LocalDraft } from './draft';
import { createRefreshGate } from './refresh';
import { requestForPayload, submissionSnapshot } from './submission';
import { groupHostTeams, type HostTeam, type HostTeamGroups } from './host-ui';
import { HostMonitor, HostTeamFilters, type HostFilters } from './HostMonitor';

type TeamCode = { code: string; label: string; teamId?: string };
type HostAction = (path: string, body: unknown, codeFor?: Omit<TeamCode, 'code'>) => Promise<void>;
class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }
async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error || 'Request failed', response.status);
  return data as T;
}
const when = (date: string) => `${new Date(date).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Manila' })} PHT`;
const pointFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const roundStatus = (round: Pick<TeamState['round'], 'status' | 'opensAt' | 'locksAt'>) => round.status === 'locked' ? 'Locked' : round.status === 'before-open' && round.opensAt ? `Opens ${when(round.opensAt)}` : round.locksAt ? `Open until ${when(round.locksAt)}` : 'Open';
const clearConnectionError = (message: string) => message.startsWith('Connection issue: ') ? '' : message;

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
function TeamCodeNotice({ issued }: { issued: TeamCode }) {
  return <p className="notice host-code" role="status">
    <span>Team code for {issued.label}. Share privately.</span>
    <strong>{issued.code}</strong>
  </p>;
}

function HostTeamSettings({ team, action, issuedCode }: { team: HostTeam; action: HostAction; issuedCode: TeamCode | null }) {
  const [memberId, setMemberId] = useState('');
  const member = team.members.find(participant => participant.id === memberId);

  return <details className="host-team-settings">
    <summary>Team settings</summary>
    <div className="host-team-settings-body">
      <div className="host-code-controls">
        <strong>Join code</strong>
        <button type="button" className="secondary host-action"
          onClick={() => void action('/api/host/code', { teamId: team.id }, { teamId: team.id, label: team.label })}>
          Replace code
        </button>
      </div>
      {issuedCode?.teamId === team.id && <TeamCodeNotice issued={issuedCode} />}
      {team.members.length > 0 && <div className="host-member-controls">
        <label>Participant<select value={member?.id ?? ''} onChange={event => setMemberId(event.target.value)}>
          <option value="">Choose a participant</option>
          {team.members.map(participant => <option key={participant.id} value={participant.id}>
            {participant.name}{participant.id === team.driverId ? ' (driver)' : ''}
          </option>)}
        </select></label>
        <div className="host-member-actions">
          <button type="button" className="secondary host-action" disabled={!member || member.id === team.driverId} onClick={() => {
            if (member) void action('/api/host/driver', { teamId: team.id, participantId: member.id });
          }}>Make driver</button>
          <button type="button" className="secondary host-action host-remove-seat" disabled={!member} onClick={() => {
            if (member && window.confirm(`Remove ${member.name}'s seat? Their session will end.`)) {
              void action('/api/host/seat', { teamId: team.id, participantId: member.id });
            }
          }}>Remove seat</button>
        </div>
      </div>}
    </div>
  </details>;
}

function HostTeams({ groups, total, filters, expanded, setExpanded, action, issuedCode }: {
  groups: HostTeamGroups;
  total: number;
  filters: HostFilters;
  expanded: string | null;
  setExpanded: (id: string | null) => void;
  action: HostAction;
  issuedCode: TeamCode | null;
}) {
  const visible = groups.reduce((count, group) => count + group.teams.length, 0);

  return <section className="card host-teams" aria-labelledby="host-team-list-title">
    <div className="section-head host-list-heading">
      <h2 id="host-team-list-title">Teams</h2>
      <span className="host-team-count" role="status">{visible === total ? total : `${visible} of ${total}`} teams</span>
    </div>
    <HostTeamFilters {...filters} />
    {visible === 0 && <div className="host-empty">
      <p>{total ? 'No teams match these filters.' : 'Create a team to get started.'}</p>
      {total > 0 && <button type="button" className="secondary" onClick={() => { filters.onQuery(''); filters.onTier('all'); }}>Clear filters</button>}
    </div>}
    {groups.map(group => <section className="host-team-group" key={group.id} aria-labelledby={`host-group-${group.id}`}>
      <h3 id={`host-group-${group.id}`}>{group.label} <span className="host-group-count">{group.teams.length}</span></h3>
      {group.teams.map(({ team, ready, submitted, failed }) => {
        const open = expanded === team.id;
        const detailsId = `host-team-details-${team.id}`;
        return <article className="host-team" key={team.id}>
          <div className="host-team-row">
            <h4>
              <button type="button" className="secondary host-team-toggle" id={`host-team-toggle-${team.id}`} aria-expanded={open} aria-controls={detailsId}
                onClick={() => setExpanded(open ? null : team.id)}>
                <span className="host-team-name">{team.label}</span>
                <span className="host-team-meta">Tier {team.tier} · {team.members.length ? `${ready}/${team.members.length} ready` : 'No participants'}
                  {team.started && team.rounds && ` · ${submitted}/${team.rounds.length} rounds submitted`}
                  {group.id === 'waiting' && ` · ${3 - ready} more to start`}
                  {failed > 0 && <span className="host-review"> · {failed} grading {failed === 1 ? 'issue' : 'issues'}</span>}
                </span>
              </button>
            </h4>
            {group.id === 'ready' && <button type="button" className="host-action"
              onClick={() => void action('/api/host/start', { teamId: team.id })}>Start team</button>}
          </div>
          <div className="host-team-body" id={detailsId} hidden={!open}>
            <HostTeamSettings team={team} action={action} issuedCode={issuedCode} />
            <h5>Roster</h5>
            {team.members.length > 0 ? <ul className="members">{team.members.map(member => <li key={member.id}>
              <span>{member.name}{member.id === team.driverId && ' · Driver'}</span>
              <span className={member.ready ? 'pill ready' : 'pill neutral'}>{member.ready ? 'Ready' : 'Not ready'}</span>
            </li>)}</ul> : <p>No participants have joined.</p>}
            <details open={group.id === 'review' ? true : undefined}>
              <summary>{team.rounds ? 'Round submissions' : 'Submission'}</summary>
              {team.rounds ? <ul className="round-results">{team.rounds.map(round => <li key={round.id}>
                <strong>Round {round.id.slice(1)}</strong><Status submission={round.selected} /><small>Penalty {round.penalty}</small>
                {round.selected?.status === 'failed' && <button type="button" className="secondary host-action" onClick={() => void action('/api/host/retry', { submissionId: round.selected?.id })}>Retry grading</button>}
              </li>)}</ul> : <>
                <p><Status submission={team.latestSubmission} /></p>
                {team.latestSubmission?.status === 'failed' && <button type="button" className="secondary host-action" onClick={() => void action('/api/host/retry', { submissionId: team.latestSubmission?.id })}>Retry grading</button>}
              </>}
            </details>
          </div>
        </article>;
      })}
    </section>)}
  </section>;
}

const hostTabs = [{ id: 'manage', label: 'Manage teams' }, { id: 'monitor', label: 'Live monitor' }] as const;
type HostTab = (typeof hostTabs)[number]['id'];

function Host() {
  const [teams, setTeams] = useState<HostTeam[] | null>(null); const [secret, setSecret] = useState(''); const [error, setError] = useState('');
  const [checkingSession, setCheckingSession] = useState(true);
  const [label, setLabel] = useState(''); const [issuedCode, setIssuedCode] = useState<TeamCode | null>(null); const [tier, setTier] = useState(2);
  const [eventMode, setEventMode] = useState(false); const [feedback, setFeedback] = useState('');
  const [completion, setCompletion] = useState<{ teams: number; completed: number }>();
  const [tab, setTab] = useState<HostTab>('manage');
  const [teamQuery, setTeamQuery] = useState('');
  const [teamTier, setTeamTier] = useState('all');
  const [expandedTeam, setExpandedTeam] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const tabList = useRef<HTMLDivElement>(null);
  const [gate] = useState(createRefreshGate);
  const refresh = useCallback(async () => {
    const finish = gate.beginRead();
    if (!finish) return;
    try {
      const data = await api<{ teams: HostTeam[]; demo: boolean; completion?: { teams: number; completed: number } }>('/api/host');
      if (!finish()) return;
      setTeams(data.teams);
      setEventMode(!data.demo);
      setCompletion(data.completion);
      setUpdatedAt(new Date());
      setError(clearConnectionError);
    } catch (err) {
      if (!finish()) return;
      if (err instanceof ApiError && err.status === 401) { setTeams(null); setIssuedCode(null); }
      else setError(`Connection issue: ${(err as Error).message}`);
    }
    setCheckingSession(false);
  }, [gate]);
  usePolling(refresh, teams !== null, gate.cancelRead);

  function selectTab(next: HostTab) {
    setTab(next);
    tabList.current?.querySelector<HTMLButtonElement>(`#host-tab-${next}`)?.focus();
  }

  function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    selectTab(event.key === 'Home' || (event.key !== 'End' && tab === 'monitor') ? 'manage' : 'monitor');
  }

  function manageTeam(teamId: string) {
    setExpandedTeam(teamId);
    selectTab('manage');
    requestAnimationFrame(() => document.getElementById(`host-team-toggle-${teamId}`)?.focus());
  }

  const hostAction: HostAction = async (path, body, codeFor) => {
    const finish = gate.beginWrite();
    if (!finish) return;
    setError('');
    try {
      const result = await api<{ code?: string }>(path, body);
      if (result.code && codeFor) {
        setIssuedCode({ ...codeFor, code: result.code });
        if (!codeFor.teamId) setLabel('');
      }
    } catch (err) {
      setError((err as Error).message);
      return;
    } finally {
      finish();
    }
    setSecret('');
    await refresh();
  };
  async function login(event: FormEvent) {
    event.preventDefault();
    await hostAction('/api/host/login', { secret });
  }
  async function intake(event: FormEvent<HTMLFormElement>, path: string) {
    event.preventDefault();
    const finish = gate.beginWrite();
    if (!finish) return;
    const form = new FormData(event.currentTarget);
    try {
      const base = { teamId: form.get('teamId'), roundId: form.get('roundId'), reason: form.get('reason') };
      const body = path.endsWith('penalty') ? { ...base, amount: Number(form.get('amount')) } : { ...JSON.parse(String(form.get('payload'))), ...base, requestId: form.get('requestId'), verified: form.get('verified') === 'on', eligible: form.get('eligible') === 'on', receivedAt: form.get('receivedAt') };
      const result = await api<{ id?: string; selectedId?: string; selectionReason?: string }>(path, body);
      setFeedback(result.id ? `Recorded ${result.id}. Selected ${result.selectedId}: ${result.selectionReason}` : 'Penalty recorded.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to record.');
    } finally {
      finish();
    }
    await refresh();
  }
  const groups = teams ? groupHostTeams(teams, teamQuery, teamTier) : [];
  const filters = { query: teamQuery, tier: teamTier, eventMode, onQuery: setTeamQuery, onTier: setTeamTier };
  const operations = eventMode && teams && <section className="card host-operations">
    <h2>Event operations</h2>
    {completion && <p>{completion.completed} of {completion.teams} teams submitted Rounds 1–4
      {completion.teams > 0 && ` · ${(100 * completion.completed / completion.teams).toFixed(1)}% · Target 80%`}</p>}
    <p><a href="/api/host/export" download="event-results.json">Download private JSON export</a></p>
    {feedback && <p role="status">{feedback}</p>}
    {['fallback', 'penalty'].map(kind => <details key={kind}>
      <summary>{kind === 'fallback' ? 'Fallback intake' : 'Record penalty'}</summary>
      <form onSubmit={e => void intake(e, `/api/host/${kind}`)}>
        <label>Team<select name="teamId" required>{teams.map(team => <option key={team.id} value={team.id}>{team.label} (Tier {team.tier})</option>)}</select></label>
        <label>Round<select name="roundId">{[1, 2, 3, 4, 5].map(n => <option key={n} value={`r${n}`}>Round {n}</option>)}</select></label>
        <label>Reason<textarea name="reason" required maxLength={2000} /></label>
        {kind === 'penalty' ? <label>Penalty points<input type="number" name="amount" min="0.01" step="any" required /></label> : <>
          <label>Unique request ID<input name="requestId" required maxLength={100} /></label>
          <label>Verified receipt UTC (e.g. 2026-12-19T07:11:00Z)<input name="receivedAt" /></label>
          <label><input type="checkbox" name="verified" /> I verified the receipt time and eligibility</label>
          <label><input type="checkbox" name="eligible" /> Staff confirms eligibility when receipt time is unverified</label>
          <label>Submission JSON (report and files, or report and findings)<textarea name="payload" required placeholder={'{"report":{},"files":{"html":"","css":"","js":""}}'} /></label>
        </>}
        <button type="submit">Record {kind}</button>
      </form>
    </details>)}
  </section>;
  return <><Header view="host" /><main className="festive host-scene">
    <WorkshopBackdrop />
      <div className="page host">
      <div className="section-head page-heading">
        <div><h1>Facilitator desk</h1><p>Team readiness, submissions, and event operations</p></div>
        {teams && <div className="host-header-actions">
          {tab === 'manage' && <a className="button-link secondary host-setup-link" href="#team-setup">Team setup</a>}
          <a className="button-link secondary" href="/projection">Open projection <span aria-hidden="true">↗</span></a>
        </div>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {checkingSession ? <p className="card login" role="status">Loading facilitator desk…</p> : !teams ? <form className="card login" onSubmit={login}>
        <h2>Facilitator sign in</h2>
        <label>Host secret<input type="password" value={secret} onChange={e => setSecret(e.target.value)} required autoComplete="current-password" /></label>
        <button type="submit">Sign in</button>
      </form> : <>
        <div className="module-nav">
          <div className="module-tabs host-tabs" ref={tabList} role="tablist" aria-label="Facilitator views" onKeyDown={navigateTabs}>
            {hostTabs.map(item => <button key={item.id} type="button" role="tab" className="secondary"
              id={`host-tab-${item.id}`} aria-controls={`host-panel-${item.id}`}
              aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1}
              onClick={() => selectTab(item.id)}>{item.label}</button>)}
          </div>
        </div>
        <section id="host-panel-manage" role="tabpanel" aria-labelledby="host-tab-manage" hidden={tab !== 'manage'}>
          <div className="host-layout">
            <HostTeams groups={groups} total={teams.length} filters={filters} expanded={expandedTeam} setExpanded={setExpandedTeam}
              action={hostAction} issuedCode={issuedCode} />
            <aside className="host-tools" aria-label="Facilitator tools">
              <section className="card host-setup" id="team-setup" aria-labelledby="host-setup-title">
                <h2 id="host-setup-title">Create a team</h2>
                <form className="team-create" onSubmit={event => {
                  event.preventDefault();
                  void hostAction('/api/host/teams', { label, tier }, { label: label.trim() });
                }}>
                  <label>New team label<input value={label} onChange={e => setLabel(e.target.value)} maxLength={80} required /></label>
                  <label>Tier<select value={tier} onChange={e => setTier(Number(e.target.value))}>
                    {eventMode && <option value={1}>Tier 1</option>}<option value={2}>Tier 2</option>{eventMode && <option value={3}>Tier 3</option>}
                  </select></label>
                  <button type="submit">Create team</button>
                </form>
                {issuedCode && !issuedCode.teamId && <TeamCodeNotice issued={issuedCode} />}
              </section>
              {operations}
            </aside>
          </div>
        </section>
        <section id="host-panel-monitor" role="tabpanel" aria-labelledby="host-tab-monitor" hidden={tab !== 'monitor'}>
          <HostMonitor groups={groups} filters={filters} updatedAt={updatedAt} onManage={manageTeam} />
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
      const next = await api<TeamState>('/api/draft', { ...(sent.files ? { files: sent.files } : { code: sent.code }), expectedVersion: sent.baseVersion });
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
      const result = await api<Submission>('/api/submit', { ...submission, requestId: requestRef.current.key });
      setNotice(`Case Report recorded ${when(result.submittedAt)}.`);
      requestRef.current = null;
    }, true);
  }
  const driver = state?.driverId === state?.me.id;
  if (!state) return <><Header view="join" /><JoinScreen busy={busy} error={error} loading={loading} onJoin={join} /></>;
  if (!state.team.started) return <><Header view="join" /><TeamLobby state={state} busy={busy} error={error} notice={notice}
    onReady={() => void action('/api/ready', { ready: !state.me.ready })}
    onProfile={profile => void action('/api/lobby/profile', profile)}
    onReaction={reaction => void action('/api/lobby/reaction', { reaction })} /></>;
  if (!state.demo) return <><Header /><EventWorkspace initial={state} api={api} onRejoin={() => {
    setState(null); setError(''); setNotice('');
  }} /></>;
  const driverName = state.members.find(member => member.id === state.driverId)?.name ?? 'Unknown';
  return <><Header /><WorkspaceFrame>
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
  type PracticeResult = { label: string; tier: number; result: { status: string; score?: number } | null };
  const [teams, setTeams] = useState<(LeaderboardEntry | PracticeResult)[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { const refresh = () => { void api<{ teams: typeof teams }>('/api/host/projection').then(data => { setTeams(data.teams); setError(''); }).catch(() => setError('Facilitator sign in required or connection unavailable.')); }; refresh(); const timer = setInterval(refresh, 3000); return () => clearInterval(timer); }, []);
  const ranked = teams?.filter(team => 'rank' in team) ?? [];
  const tiers = [...new Set(ranked.map(team => team.tier))];
  const practice = teams?.filter(team => 'result' in team) ?? [];
  return <><Header /><main className="festive projection-scene">
    <WorkshopBackdrop />
    <div className="page projection">
    <div className="projection-heading"><h1>Team results</h1></div>
    {error && <p className="error" role="alert">{error} <a href="/host">Facilitator sign in</a></p>}
    {!teams && !error && <p role="status">Loading team results…</p>}
    {teams?.length === 0 && <p className="card">No teams to display yet.</p>}
    {tiers.length > 0 && <div className="projection-grid">
      {tiers.map(tier => <section className="card projection-tier" key={tier} aria-labelledby={`projection-tier-${tier}`}>
        <h2 id={`projection-tier-${tier}`}>Tier {tier}</h2>
        <LeaderboardTable teams={ranked.filter(team => team.tier === tier)} label={`Tier ${tier} standings`} showProgress />
      </section>)}
    </div>}
    {practice.length > 0 && <section className="card results-panel" aria-label="Practice team results">
      <table className="results leaderboard-table">
        <thead><tr><th scope="col">Team</th><th scope="col">Tier</th><th scope="col">Submission</th></tr></thead>
        <tbody>{practice.map((team, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Projection hides team IDs and display labels can repeat.
          <tr key={`${team.tier}-${team.label}-${index}`}>
            <th scope="row">{team.label}</th><td>{team.tier}</td>
            <td>{team.result ? <>{team.result.status}{team.result.score !== undefined && ` · ${pointFormat.format(team.result.score)} points`}</> : 'No submission recorded'}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>}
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
