import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { CodeFiles, Participant, Submission, TeamState } from '../shared/event';
import { reconcileDraft, type LocalDraft } from './draft';
import { createRefreshGate } from './refresh';
import { previewDocument } from './preview';
import { requestForPayload, submissionSnapshot } from './submission';

type HostTeam = { id: string; label: string; tier: number; started: boolean; driverId: string; members: Participant[]; latestSubmission: Submission | null };
class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }
async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error || 'Request failed', response.status);
  return data as T;
}
const when = (date: string) => `${new Date(date).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Manila' })} PHT`;
const roundStatus = (round: TeamState['round']) => round.status === 'locked' ? 'Locked' : round.status === 'before-open' && round.opensAt ? `Opens ${when(round.opensAt)}` : round.locksAt ? `Open until ${when(round.locksAt)}` : 'Open';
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
  const grade = submission.status === 'graded' ? `Graded${submission.score !== undefined ? ` - ${submission.score.toFixed(2)} points` : ''}${submission.correct !== undefined ? ` - ${submission.correct} correct` : ''}${submission.accuracy !== undefined ? ` - Accuracy ${submission.accuracy.toFixed(2)}` : ''}${submission.speed !== undefined ? ` - Speed ${submission.speed.toFixed(2)}` : ''}` : submission.status === 'failed' ? 'Grading failed' : 'Grading pending';
  return <span>Recorded {when(submission.submittedAt)} - {grade}</span>;
}
function Header() { return <header className="top"><a href="/" className="brand"><strong>TechSTART</strong><span>by START-DOST</span></a><div className="top-title">Debug Detectives <span>Local demonstration</span></div></header>; }
function Host() {
  const [teams, setTeams] = useState<HostTeam[] | null>(null); const [secret, setSecret] = useState(''); const [error, setError] = useState('');
  const [label, setLabel] = useState(''); const [issuedCode, setIssuedCode] = useState('');
  const [gate] = useState(createRefreshGate);
  const refresh = useCallback(async () => {
    const finish = gate.beginRead();
    if (!finish) return;
    try {
      const data = await api<{ teams: HostTeam[] }>('/api/host');
      if (!finish()) return;
      setTeams(data.teams);
      setError(clearConnectionError);
    } catch (err) {
      if (!finish()) return;
      if (err instanceof ApiError && err.status === 401) setTeams(null);
      else setError(`Connection issue: ${(err as Error).message}`);
    }
  }, [gate]);
  usePolling(refresh, teams !== null, gate.cancelRead);

  async function hostAction(path: string, body: unknown) {
    const finish = gate.beginWrite();
    if (!finish) return;
    setError('');
    try {
      const result = await api<{ code?: string }>(path, body);
      if (result.code) setIssuedCode(result.code);
    } catch (err) {
      setError((err as Error).message);
      return;
    } finally {
      finish();
    }
    setSecret('');
    await refresh();
  }
  async function login(event: FormEvent) {
    event.preventDefault();
    await hostAction('/api/host/login', { secret });
  }
  const start = (teamId: string) => hostAction('/api/host/start', { teamId });
  return <><Header /><main className="page host"><a href="/">← Participant view</a><p className="eyebrow">Facilitator desk</p><h1>Team overview</h1><p>Team readiness and submission status</p>{error && <p className="error" role="alert">{error}</p>}{!teams ? <form className="card login" onSubmit={login}><h2>Facilitator sign in</h2><label>Host secret<input type="password" value={secret} onChange={e => setSecret(e.target.value)} required autoComplete="current-password" /></label><button type="submit">Sign in</button></form> : <><form className="card" onSubmit={e => { e.preventDefault(); void hostAction('/api/host/teams', { label, tier: 2 }); }}><label>New Tier 2 team label<input value={label} onChange={e => setLabel(e.target.value)} maxLength={80} required /></label><button type="submit">Create team</button></form>{issuedCode && <p role="status">Team code: <strong>{issuedCode}</strong> (share privately)</p>}<p><a href="/projection">Open projection view</a></p><div className="host-grid">{teams.map(team => { const ready = team.members.filter(m => m.ready).length; return <section className="card" key={team.id}><div className="section-head"><div><p className="eyebrow">Tier {team.tier}</p><h2>{team.label}</h2></div><span className="pill">{team.started ? 'Started' : 'Waiting'}</span></div><p><strong>{ready} of {team.members.length} ready</strong> · Three ready members required to start</p><ul className="members">{team.members.map(m => <li key={m.id}><span>{m.name}{m.id === team.driverId ? ' · Driver' : ''}</span><span>{m.ready ? 'Ready' : 'Not ready'}</span></li>)}</ul><p><Status submission={team.latestSubmission} /></p>{team.latestSubmission?.status === 'failed' && <button type="button" className="secondary" onClick={() => void hostAction('/api/host/retry', { submissionId: team.latestSubmission?.id })}>Retry grading</button>}<button type="button" disabled={team.started || ready < 3} onClick={() => void start(team.id)}>{team.started ? 'Team started' : 'Start team'}</button><button type="button" className="secondary" onClick={() => void hostAction('/api/host/code', { teamId: team.id })}>Replace team code</button><fieldset><legend>Recover team access</legend>{team.members.map(m => <div key={m.id}><span>{m.name} </span><button type="button" className="secondary" onClick={() => void hostAction('/api/host/driver', { teamId: team.id, participantId: m.id })}>Make {m.name} driver</button><button type="button" className="secondary" onClick={() => { if (window.confirm(`Remove ${m.name}'s seat? Their session will end.`)) void hostAction('/api/host/seat', { teamId: team.id, participantId: m.id }); }}>Remove {m.name}'s stale seat</button></div>)}</fieldset></section>; })}</div></>}</main></>;
}
function ParticipantApp() {
  const [state, setState] = useState<TeamState | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [draft, setDraft] = useState<LocalDraft>({ code: '', baseVersion: 0, dirty: false }); const draftRef = useRef(draft); draftRef.current = draft;
  const [preview, setPreview] = useState<string | null>(null); const [file, setFile] = useState<keyof CodeFiles>('html'); const [logs, setLogs] = useState<string[]>([]); const frameRef = useRef<HTMLIFrameElement>(null); const [previewKey, setPreviewKey] = useState(0); const [target, setTarget] = useState('');
  const [report, setReport] = useState({ cause: '', fix: '', prevention: '' }); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  const requestRef = useRef<{ key: string; payload: string } | null>(null); const previousDriver = useRef<string | null>(null);
  const accept = useCallback((next: TeamState) => { setState(next); setDraft(current => reconcileDraft(current, next.draft)); if (previousDriver.current && previousDriver.current !== next.driverId) setNotice('Driver control changed. Your unsaved edits are still here.'); previousDriver.current = next.driverId; }, []);
  useEffect(() => {
    const receive = (event: MessageEvent) => { if (event.source === frameRef.current?.contentWindow && event.data?.type === 'preview-log' && typeof event.data.text === 'string') setLogs(current => [...current, event.data.text.slice(0, 500)].slice(-100)); };
    window.addEventListener('message', receive); return () => window.removeEventListener('message', receive);
  }, []);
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
  usePolling(refresh, state !== null, gate.cancelRead);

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
      if (!state) return;
      const submission = { roundId: 'r1', report, ...submissionSnapshot(state, draftRef.current) };
      const payload = JSON.stringify(submission);
      requestRef.current = requestForPayload(requestRef.current, payload, () => crypto.randomUUID());
      const result = await api<Submission>('/api/submit', { ...submission, requestId: requestRef.current.key });
      setNotice(`Case Report recorded ${when(result.submittedAt)}.`);
      requestRef.current = null;
    }, true);
  }
  const driver = state?.driverId === state?.me.id;
  return <><Header />{loading ? <main className="page"><p>Loading your session…</p></main> : !state ? <main className="join-layout"><section className="intro"><p className="eyebrow">TechSTART workshop</p><h1>Debug<br /><span>Detectives.</span></h1><p className="lead">Look closer. Find the cause. Make the fix.</p><div className="case-note"><span>Practice case / 01</span><p>Work together to investigate a case. Your team shares one driver and one draft.</p></div></section><section className="card join"><p className="eyebrow">Join the workshop</p><h2>Join your team</h2><p>Enter your team code and registration details to take a seat.</p>{error && <p className="error" role="alert">{error}</p>}<form onSubmit={join}><label>Team code<input name="code" defaultValue="TECHSTART-DEMO" maxLength={100} required /></label><label>Your name<input name="name" maxLength={80} autoComplete="name" required /></label><label>Registration email<input name="email" type="email" maxLength={254} autoComplete="email" required /></label><button type="submit" disabled={busy}>Join team</button></form><a className="host-link" href="/?host=1">Facilitator sign in</a></section></main> : <main className="page"><div className="section-head page-heading"><div><p className="eyebrow">Tier {state.team.tier} - {state.round.title ?? 'Synthetic practice'}</p><h1>{state.team.started ? 'Round 1 workspace' : 'Team lobby'}</h1><p>{state.team.label} · {state.team.started ? roundStatus(state.round) : 'Waiting for facilitator to start'}</p></div><span className="pill">{state.team.started ? 'In progress' : 'Getting ready'}</span></div>{error && <p className="error" role="alert">{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}{!state.team.started ? <section className="card lobby"><h2>Your team</h2><p>Mark yourself ready. The facilitator can start when three members are ready.</p><ul className="members">{state.members.map(m => <li key={m.id}><span>{m.name}{m.id === state.driverId ? ' · Driver' : ''}{m.id === state.me.id ? ' (you)' : ''}</span><span>{m.ready ? 'Ready' : 'Not ready'}</span></li>)}</ul><button type="button" disabled={busy} onClick={() => void action('/api/ready', { ready: !state.me.ready })}>{state.me.ready ? 'Mark not ready' : 'I am ready'}</button></section> : <><div className="workspace-intro"><div><strong>Case 01 - {state.round.title ?? 'Synthetic practice'}</strong><span> - {roundStatus(state.round)}</span></div><div>Driver: <strong>{state.members.find(m => m.id === state.driverId)?.name ?? 'Unknown'}</strong>{driver ? ' (you)' : ''}</div></div><p>Inspect the app, identify the cause, make a change, run it, and record what you learned.</p><div className="workspace"><section className="card editor"><div className="section-head"><div><p className="eyebrow">Shared draft</p><h2>Editor</h2></div><span className="pill">{driver ? 'You are driving' : 'View only'}</span></div><p>{state.round.brief ?? 'Change the message to say Hello, detectives!'}</p>{draft.files && <fieldset className="actions file-selector"><legend>Source file</legend>{(['html', 'css', 'js'] as const).map(name => <button type="button" key={name} className="secondary" aria-pressed={file === name} onClick={() => setFile(name)}>{name.toUpperCase()}</button>)}</fieldset>}<label htmlFor="code">{draft.files ? file.toUpperCase() : 'HTML'} source</label><textarea id="code" className="code" value={draft.files ? draft.files[file] : draft.code} readOnly={!driver} onChange={e => { const value = e.target.value; setDraft(current => current.files ? { ...current, files: { ...current.files, [file]: value }, dirty: true } : { ...current, code: value, dirty: true }); }} spellCheck={false} /> <div className="actions"><button type="button" disabled={!driver || busy || !draft.dirty || !!draft.conflict} onClick={() => void save()}>Save draft</button><span>{draft.dirty ? 'Unsaved changes' : `Saved · version ${state.draft.version}`}</span></div>{draft.conflict && <p className="error" role="alert">The saved draft changed while you were editing. Copy your edits before loading the latest version. <button type="button" className="secondary" onClick={() => setDraft(reconcileDraft({ code: '', baseVersion: 0, dirty: false }, state.draft))}>Load saved draft</button></p>}{driver && <div className="handoff"><label htmlFor="driver">Pass control</label><div className="actions"><select id="driver" value={target} onChange={e => setTarget(e.target.value)}><option value="">Choose a teammate</option>{state.members.filter(m => m.id !== state.me.id).map(m => <option value={m.id} key={m.id}>{m.name}</option>)}</select><button type="button" className="secondary" disabled={!target || busy || draft.dirty} onClick={() => { void action('/api/driver', { participantId: target }); setTarget(''); }}>Pass control</button></div>{draft.dirty && <small>Save or resolve your changes before passing control.</small>}</div>}</section><section className="card preview"><div className="section-head"><div><p className="eyebrow">App output</p><h2>Preview</h2></div><div className="actions"><button type="button" className="secondary" onClick={() => { setLogs([]); setPreview(previewDocument(draft.files ?? { html: draft.code, css: '', js: '' })); setPreviewKey(k => k + 1); }}>Run</button><button type="button" className="secondary" onClick={() => { setPreview(null); setLogs([]); setPreviewKey(k => k + 1); }}>Reset</button></div></div><p>Run your current editor snapshot. Reset clears only the preview.</p><div className="preview-frame">{preview === null ? <p className="preview-empty">Select Run to inspect the app.</p> : <iframe ref={frameRef} key={previewKey} title="Isolated app preview" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={preview} />}</div><h3>Console</h3><pre className="console" aria-live="polite">{logs.length ? logs.join('\n') : 'No output'}</pre></section></div><section className="card report"><div><p className="eyebrow">Round 1</p><h2>Case Report</h2><p>Record your reasoning and submit the current editor snapshot. This report is ungraded.</p><p><strong>Submission:</strong> <Status submission={state.latestSubmission} /></p></div><form onSubmit={submit}>{(['cause', 'fix', 'prevention'] as const).map(field => <label key={field}>{field === 'cause' ? 'What caused the issue?' : field === 'fix' ? 'What did you change?' : 'How could you prevent it?'}<textarea required maxLength={2000} value={report[field]} onChange={e => setReport({ ...report, [field]: e.target.value })} /></label>)}<button type="submit" disabled={busy || !state.round.open}>Submit Case Report</button></form></section></>}</main>}</>;
}
function Projection() {
  const [teams, setTeams] = useState<{ label: string; tier: number; result: { status: string; score?: number } | null }[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { const refresh = () => { void api<{ teams: typeof teams }>('/api/host/projection').then(data => { setTeams(data.teams); setError(''); }).catch(() => setError('Facilitator sign in required or connection unavailable.')); }; refresh(); const timer = setInterval(refresh, 3000); return () => clearInterval(timer); }, []);
  return <><Header /><main className="page"><h1>Round 1 results</h1>{error && <p role="alert">{error} <a href="/host">Facilitator sign in</a></p>}{teams?.map(team => <section className="card" key={`${team.tier}-${team.label}`}><h2>{team.label}</h2><p>Tier {team.tier} ? {team.result ? `${team.result.status}${team.result.score === undefined ? '' : ` ? ${team.result.score.toFixed(2)} points`}` : 'No submission recorded'}</p></section>)}</main></>;
}
export default function App() { return location.pathname === '/projection' ? <Projection /> : location.pathname === '/host' || new URLSearchParams(location.search).has('host') ? <Host /> : <ParticipantApp />; }
