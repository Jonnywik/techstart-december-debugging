import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Participant, Submission } from '../shared/event';
import { ROUNDS } from '../shared/rounds';
import type { RoundId, RoundMode } from '../shared/rounds';
import { requestForPayload } from './submission';
import { type createHostDraftStore, createLatestRead } from './host-drafts';
import { hostDateTime, type HostAction, type HostAttemptHistory, type HostSubmissionView, type HostTeam } from './host-ui';

const points = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type ReportFields = { location: string; symptom: string; expected: string; actual: string; cause: string; fix: string; prevention: string };
const emptyReport: ReportFields = { location: '', symptom: '', expected: '', actual: '', cause: '', fix: '', prevention: '' };
type IntakeState = { report: ReportFields; receipt: string; reason: string; findings: string; files: { html: string; css: string; js: string }; verified: boolean };
export type IntakeDraft = { intake: IntakeState; request: { key: string; payload: string } | null };
export type IntakeStore = ReturnType<typeof createHostDraftStore<IntakeDraft>>;
const emptyIntake = (): IntakeState => ({ report: { ...emptyReport }, receipt: '', reason: '', findings: '[]', files: { html: '', css: '', js: '' }, verified: true });

function pht(value: string) {
  return `${hostDateTime.format(new Date(value))} PHT`;
}

function RoundStatus({ submission }: { submission: Submission }) {
  const result = submission.status === 'graded' && submission.score !== undefined
    ? ` · ${points.format(submission.score)} points${submission.correct === undefined ? '' : ` · ${submission.correct} correct`}`
    : '';
  return <span>{submission.status === 'failed' ? 'Grading failed' : submission.status === 'pending' ? 'Grading pending' : 'Graded'}{result}</span>;
}

function FallbackIntake({ teamId, roundId, tier, mode, disabled, action, onFeedback, onRecorded, drafts }: {
  teamId: string; roundId: RoundId; tier?: number; mode: RoundMode; disabled: boolean; action: HostAction; onFeedback: (message: string) => void; onRecorded: () => void; drafts: IntakeStore;
}) {
  const [intake, setIntake] = useState<IntakeState>(() => drafts.get(teamId, roundId, tier)?.intake ?? emptyIntake());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<{ key: string; payload: string } | null>(drafts.get(teamId, roundId, tier)?.request ?? null);
  function saveIntake(next: IntakeState) { drafts.set(teamId, roundId, { intake: next, request: request.current }, tier); setIntake(next); }
  const identify = mode === 'identify';
  function update<K extends keyof IntakeState>(key: K, value: IntakeState[K]) {
    saveIntake({ ...intake, [key]: value });
  }
  function updateReport(key: keyof ReportFields, value: string) {
    saveIntake({ ...intake, report: { ...intake.report, [key]: value } });
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    let findings: { targetId: string; symptom: string }[] = [];
    if (identify) {
      try {
        findings = JSON.parse(intake.findings) as typeof findings;
        if (!Array.isArray(findings) || findings.some(item => !item || typeof item.targetId !== 'string' || typeof item.symptom !== 'string')) throw new Error('Enter a JSON array of findings with targetId and symptom.');
      } catch (cause) {
        setError((cause as Error).message === 'Unexpected end of JSON input' ? 'Findings must be valid JSON.' : (cause as Error).message);
        return;
      }
    }
    const receiptMs = intake.verified && intake.receipt ? Date.parse(`${intake.receipt}+08:00`) : NaN;
    if (intake.verified && (!intake.receipt || !Number.isFinite(receiptMs))) {
      setError('Enter a valid PHT receipt time or choose accuracy-only grading.');
      return;
    }
    const payload = {
      teamId, roundId, verified: intake.verified, eligible: !intake.verified, reason: intake.reason.trim(),
      ...(tier !== undefined ? { expectedRoundTier: tier } : {}),
      ...(intake.verified ? { receivedAt: new Date(receiptMs).toISOString() } : {}),
      requestId: '', report: identify
        ? { location: intake.report.location, symptom: intake.report.symptom, expected: intake.report.expected, actual: intake.report.actual }
        : { cause: intake.report.cause, fix: intake.report.fix, prevention: intake.report.prevention },
      ...(identify ? { findings } : { files: intake.files }),
    };
    const payloadText = JSON.stringify(payload);
    request.current = requestForPayload(request.current, payloadText, () => crypto.randomUUID());
    drafts.set(teamId, roundId, { intake, request: request.current }, tier);
    try {
      setBusy(true);
      const result = await action('/api/host/fallback', { ...payload, requestId: request.current.key });
      const selection = result.selectedId === result.id ? 'This fallback counts toward results.' : 'The previously selected attempt still counts.';
      onFeedback(`Fallback recorded for Round ${roundId.slice(1)}. ${selection} ${result.selectionReason ?? ''}`.trim());
      onRecorded();
      request.current = null;
      drafts.delete(teamId, roundId, tier);
      setIntake(emptyIntake());
    } catch (cause) {
      setError((cause as Error).message || 'Fallback intake was rejected. Your entries are still here.');
    } finally {
      setBusy(false);
    }
  }
  return <form className="host-intake-form" onSubmit={submit}>
    <fieldset className="host-toggle">
      <legend className="workspace-sr-only">Receipt grading</legend>
      <button type="button" className="secondary" aria-pressed={intake.verified} onClick={() => update('verified', true)}>Verified time</button>
      <button type="button" className="secondary" aria-pressed={!intake.verified} onClick={() => update('verified', false)}>Accuracy-only</button>
    </fieldset>
    {intake.verified && <label>Received at (PHT)<input type="datetime-local" value={intake.receipt} onChange={event => update('receipt', event.target.value)} required /></label>}
    <label>Reason<textarea value={intake.reason} onChange={event => update('reason', event.target.value)} maxLength={2000} required /></label>
    <div className="host-field-grid">
      {identify ? <>
        <label>Location<input value={intake.report.location} onChange={event => updateReport('location', event.target.value)} maxLength={2000} required /></label>
        <label>Symptom<input value={intake.report.symptom} onChange={event => updateReport('symptom', event.target.value)} maxLength={2000} required /></label>
        <label>Expected behavior<textarea value={intake.report.expected} onChange={event => updateReport('expected', event.target.value)} maxLength={2000} required /></label>
        <label>Actual behavior<textarea value={intake.report.actual} onChange={event => updateReport('actual', event.target.value)} maxLength={2000} required /></label>
      </> : <>
        <label>Cause<textarea value={intake.report.cause} onChange={event => updateReport('cause', event.target.value)} maxLength={2000} required /></label>
        <label>Fix<textarea value={intake.report.fix} onChange={event => updateReport('fix', event.target.value)} maxLength={2000} required /></label>
        <label>Prevention<textarea value={intake.report.prevention} onChange={event => updateReport('prevention', event.target.value)} maxLength={2000} required /></label>
      </>}
    </div>
    {identify ? <label>Findings (JSON)<textarea value={intake.findings} onChange={event => update('findings', event.target.value)} required /></label> : <div className="host-field-grid">
      {(['html', 'css', 'js'] as const).map(file => <label key={file}>{file.toUpperCase()} snapshot<textarea value={intake.files[file]} onChange={event => update('files', { ...intake.files, [file]: event.target.value })} maxLength={100000} /></label>)}
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    <button type="submit" disabled={disabled || busy}>{busy ? 'Recording…' : 'Record fallback'}</button>
  </form>;
}

function SubmissionDetail({ view }: { view: HostSubmissionView }) {
  const raw = view.snapshot as unknown;
  const isList = Array.isArray(raw);
  const snapshot: Record<string, unknown> = raw && typeof raw === 'object' && !isList ? raw as Record<string, unknown> : {};
  const findings: unknown[] | null = isList ? raw : Array.isArray(snapshot.findings) ? snapshot.findings : null;
  return <>
    <dl className="host-small">{Object.entries(view.report ?? {}).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}</dl>
    {!isList && Object.entries(snapshot).filter(([key, value]) => key !== 'findings' && typeof value === 'string').map(([key, value]) => <div key={key}>
      <p className="host-small">{key}</p><pre>{String(value)}</pre>
    </div>)}
    {findings && <ul aria-label="Findings">{findings.map(item => {
      const finding = item && typeof item === 'object' ? item as { targetId?: unknown; symptom?: unknown } : null;
      return <li key={JSON.stringify(item)}>{finding ? `${String(finding.targetId ?? '')} · ${String(finding.symptom ?? '')}` : String(item)}</li>;
    })}</ul>}
  </>;
}

type AttemptView = { open: boolean; loading?: boolean; view?: HostSubmissionView; error?: string };

export function HostTeamDetail({ team, roundId, busy, active, issuedCode, readCode, readAttempts, action, onBack, onRound, teams, readSubmission, drafts }: {
  active: boolean;
  team: HostTeam; roundId: string | null; busy: boolean; action: HostAction; onBack: () => void; onRound: (id: string | null) => void;
  teams: HostTeam[]; readSubmission: (id: string) => Promise<HostSubmissionView>;
  issuedCode?: string; readCode: (teamId: string) => Promise<{ code: string }>;
  readAttempts: (teamId: string, roundId: string) => Promise<HostAttemptHistory>;
  drafts: IntakeStore;
}) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [code, setCode] = useState(issuedCode ?? '');
  const [readingCode, setReadingCode] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [tierChoice, setTierChoice] = useState(team.tier);
  const [startOpen, setStartOpen] = useState(false);
  const [moveFor, setMoveFor] = useState<string | null>(null);
  const [moveQuery, setMoveQuery] = useState('');
  const [attemptViews, setAttemptViews] = useState<Record<string, AttemptView>>({});
  const codeField = useRef<HTMLInputElement>(null);
  const ready = team.members.filter(member => member.ready).length;
  const rounds = team.rounds ?? [{ id: 'r1' as RoundId, tier: team.tier, selected: team.latestSubmission, penalty: 0, mode: undefined, selectionReason: undefined }];
  const roundIds: RoundId[] = team.rounds ? ROUNDS.map(round => round.id) : ['r1'];
  const requestedRound = roundIds.find(id => id === roundId);
  const historyRoundId = requestedRound ?? (rounds.find(round => round.blocker)?.id ?? rounds.find(round => !round.selected || round.selected.status === 'pending' || round.selected.status === 'failed')?.id ?? rounds[0].id);
  const [historyState, setHistoryState] = useState<{ key: string; history: HostAttemptHistory | null; error: string } | null>(null);
  const historyKey = `${team.id}:${historyRoundId}`;
  const hasRoundHistory = Boolean(team.rounds);
  const readGate = useRef(createLatestRead()).current;
  const scope = useRef(historyKey);
  useEffect(() => setTierChoice(team.tier), [team.tier]);
  if (scope.current !== historyKey) { scope.current = historyKey; readGate(); }
  const history = historyState?.key === historyKey ? historyState.history : null;
  const historyError = historyState?.key === historyKey ? historyState.error : '';
  const refreshHistory = useCallback(async () => {
    if (!active || !hasRoundHistory || scope.current !== historyKey) return;
    const current = readGate();
    try { const result = await readAttempts(team.id, historyRoundId); if (current()) setHistoryState({ key: historyKey, history: result, error: '' }); }
    catch (cause) { if (current()) setHistoryState({ key: historyKey, history: null, error: (cause as Error).message || 'Unable to load attempt history.' }); }
  }, [active, hasRoundHistory, historyKey, historyRoundId, readAttempts, readGate, team.id]);
  useEffect(() => {
    if (!active || !hasRoundHistory) return;
    let polling = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      await refreshHistory();
      if (polling) timer = setTimeout(poll, 3000);
    };
    void poll();
    return () => { polling = false; clearTimeout(timer); readGate(); };
  }, [active, hasRoundHistory, refreshHistory, readGate]);
  async function perform(path: string, body: unknown, success: string | ((result: Awaited<ReturnType<HostAction>>) => string)) {
    setError(''); setMessage('');
    try { const result = await action(path, body); setMessage(typeof success === 'function' ? success(result) : success); return result; }
    catch (cause) { setError((cause as Error).message); return null; }
  }
  async function assign(member: Participant) {
    if (member.id === team.driverId) return;
    await perform('/api/host/driver', { teamId: team.id, participantId: member.id }, `${member.name} now has driver control.`);
  }
  async function remove(member: Participant) {
    if (!window.confirm(`Remove ${member.name} from ${team.label}? They will lose their team seat and access.`)) return;
    await perform('/api/host/seat', { teamId: team.id, participantId: member.id }, result => member.id === team.driverId
      ? `${member.name} removed. Driver is now ${team.members.find(item => item.id === result.driverId)?.name ?? 'unassigned'}.`
      : `${member.name} removed from ${team.label}.`);
  }
  async function moveMember(member: Participant, target: HostTeam) {
    if (!window.confirm(`Move ${member.name} to ${target.label}? Their ready status resets.`)) return;
    const result = await perform('/api/host/move', { participantId: member.id, fromTeamId: team.id, toTeamId: target.id }, `${member.name} moved to ${target.label}.`);
    if (result) { setMoveFor(null); setMoveQuery(''); }
  }
  async function toggleSubmission(id: string) {
    const open = !attemptViews[id]?.open;
    setAttemptViews(views => ({ ...views, [id]: { ...views[id], open } }));
    if (!open || attemptViews[id]?.loading) return;
    setAttemptViews(views => ({ ...views, [id]: { ...views[id], open, loading: true, error: undefined } }));
    try {
      const view = await readSubmission(id);
      setAttemptViews(views => ({ ...views, [id]: { ...views[id], loading: false, view } }));
    } catch (cause) {
      setAttemptViews(views => ({ ...views, [id]: { ...views[id], loading: false, error: (cause as Error).message || 'Unable to load submission.' } }));
    }
  }
  async function rotateCode() {
    if (!window.confirm(`Rotate ${team.label}'s join code? The old code will stop working for anyone who has not joined yet.`)) return;
    const result = await perform('/api/host/code', { teamId: team.id }, 'Join code rotated. Share the new code privately.');
    if (result?.code) {
      setCode(result.code);
      setCopyStatus('');
    }
  }
  async function toggleCode() {
    setCopyStatus('');
    if (code) { setCode(''); return; }
    setReadingCode(true);
    try {
      const result = await readCode(team.id);
      setCode(result.code);
    } catch (cause) {
      setCopyStatus((cause as Error).message);
    } finally {
      setReadingCode(false);
    }
  }
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopyStatus('Join code copied.');
    } catch {
      codeField.current?.focus();
      codeField.current?.select();
      setCopyStatus('Join code selected. Copy it with your keyboard or device menu.');
    }
  }
  async function startTeam() {
    await perform('/api/host/start', { teamId: team.id }, `${team.label} started.`);
  }
  async function startAnyway(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const reason = String(new FormData(form).get('reason')).trim();
    if (!reason) { setError('Enter a reason to start without 3 ready.'); return; }
    const result = await perform('/api/host/start', { teamId: team.id, override: true, reason }, `${team.label} started.`);
    if (result) { form.reset(); setStartOpen(false); }
  }
  async function deleteTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get('reason')).trim();
    if (!reason) { setError('Enter a reason to delete this team.'); return; }
    if (!window.confirm(`Delete ${team.label}? Members lose access. This cannot be undone.`)) return;
    const result = await perform('/api/host/team-delete', { teamId: team.id, reason }, `${team.label} deleted.`);
    if (result) onBack();
  }
  async function retry(submission: Submission) {
    await perform('/api/host/retry', { submissionId: submission.id }, 'Failed grading queued for retry.');
  }
  async function submitPenalty(event: FormEvent<HTMLFormElement>, id: RoundId) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const amount = Number(values.get('amount'));
    if (!Number.isSafeInteger(amount) || amount < 1) { setError('Enter a positive whole number of penalty points.'); return; }
    const result = await perform('/api/host/penalty', { teamId: team.id, roundId: id, amount, reason: String(values.get('reason')).trim() }, `Penalty recorded for Round ${id.slice(1)}.`);
    if (result) form.reset();
  }
  async function reversePenalty(event: FormEvent<HTMLFormElement>, penaltyId: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const reason = String(new FormData(form).get('reason')).trim();
    const result = await perform('/api/host/penalty-reverse', { penaltyId, reason }, 'Penalty reversal recorded.');
    if (result) { form.reset(); void refreshHistory(); }
  }
  async function correctTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const label = String(values.get('label')).trim();
    const reason = String(values.get('reason')).trim();
    if (!label || !reason || !Number.isInteger(tierChoice)) { setError('Enter a team name, tier, and reason.'); return; }
    const result = await perform('/api/host/team-update', { teamId: team.id, label, tier: tierChoice, reason }, 'Team details updated.');
    if (result) form.reset();
  }
  const canCorrectName = Boolean(team.rounds && !team.started && team.rounds.every(round => !round.selected));
  const canEditTier = !team.fixedTier;
  const canStartAnyway = !team.started && ready < 3 && team.members.length > 0;
  const canDeleteTeam = !team.started && (team.rounds ?? []).every(round => !round.selected) && !team.latestSubmission;
  const moveTargets = teams.filter(item => item.id !== team.id && item.members.length < 8 && item.label.toLowerCase().includes(moveQuery.trim().toLowerCase())).slice(0, 8);
  const roster = <section className="host-panel">
    <h3>Roster</h3>
    {team.members.length === 0 && <p>No one has joined yet.</p>}
    {team.members.length > 0 && <ul className="host-roster">{team.members.map(member => <li key={member.id}>
      <span><strong>{member.name}</strong><span className="host-badge">{member.ready ? 'Ready' : 'Not ready'}</span>{member.id === team.driverId && <span className="host-badge">Driver</span>}</span>
      <details className="host-roster-actions">
        <summary aria-label={`Manage ${member.name}`}>Manage</summary>
        <div className="host-control-actions">
          {member.id !== team.driverId && <button type="button" className="secondary host-action" aria-label={`Assign ${member.name} as driver`} disabled={busy} onClick={() => void assign(member)}>Make driver</button>}
          <button type="button" className="secondary host-action" aria-label={`Move ${member.name} to another team`} aria-expanded={moveFor === member.id} disabled={busy} onClick={() => { setMoveFor(moveFor === member.id ? null : member.id); setMoveQuery(''); }}>Move team</button>
          <button type="button" className="secondary host-action host-remove-seat" aria-label={`Remove ${member.name}'s seat`} disabled={busy} onClick={() => void remove(member)}>Remove seat</button>
        </div>
        {moveFor === member.id && <div className="host-intake-form">
          <label>Find team<input type="search" value={moveQuery} onChange={event => setMoveQuery(event.target.value)} /></label>
          <div className="host-control-actions">{moveTargets.map(target => <button key={target.id} type="button" className="secondary host-action" disabled={busy} onClick={() => void moveMember(member, target)}>{`${target.label} · Tier ${target.tier} · ${target.members.length}/8`}</button>)}</div>
          {moveTargets.length === 0 && <p className="host-small">No team with a free seat matches.</p>}
        </div>}
      </details>
    </li>)}</ul>}
  </section>;
  return <section className="card host-team-detail" aria-labelledby="host-team-title">
    <header className="host-detail-header">
      <div><h2 id="host-team-title" tabIndex={-1}>{team.label}</h2>
        <p>Tier {team.tier} · {team.members.length}/8 seats · {ready} ready · {team.started ? 'Started' : 'Not started'}</p></div>
      <div className="host-control-actions">
        {!team.started && <button type="button" disabled={busy || ready < 3} onClick={() => void startTeam()}>Start team</button>}
        {canStartAnyway && <button type="button" className="secondary" aria-expanded={startOpen} onClick={() => setStartOpen(open => !open)}>Start anyway</button>}
        {!team.started && ready < 3 && <span className="host-small">Needs 3 ready</span>}
        <button type="button" className="secondary" onClick={onBack}>Back to teams</button>
      </div>
    </header>
    {startOpen && canStartAnyway && <form className="host-intake-form" onSubmit={event => void startAnyway(event)}>
      <label>Reason<input name="reason" maxLength={2000} required /></label>
      <button type="submit" disabled={busy}>Start without 3 ready</button>
    </form>}
    {message && <p className="notice" role="status">{message}</p>}{error && <p className="error" role="alert">{error}</p>}
    <section className="host-panel" aria-labelledby="host-code-heading">
      <h3 id="host-code-heading">Join code</h3>
      {code && <div className="host-code-copy">
        <input aria-label="Team join code" ref={codeField} readOnly value={code} onFocus={event => event.currentTarget.select()} />
      </div>}
      <div className="host-control-actions">
        <button type="button" className="secondary host-action" disabled={busy || readingCode} onClick={() => void toggleCode()}>
          {readingCode ? 'Loading…' : code ? 'Hide code' : 'Show code'}
        </button>
        {code && <button type="button" className="host-action" onClick={() => void copyCode()}>Copy code</button>}
      </div>
      {copyStatus && <p className="host-small" role="status">{copyStatus}</p>}
    </section>
    {!team.started && roster}
    <section className="host-panel">
      <h3>Rounds</h3>
      <ol className="host-round-list">{roundIds.map(id => {
        const round = rounds.find(item => item.id === id);
        const selected = round?.selected ?? null;
        const expanded = roundId === id;
        const penalty = round?.penalty ?? 0;
        const gradingMeta = [round?.draftVersion !== undefined && `Draft v${round.draftVersion}`, round?.selectionReason && `Selected: ${round.selectionReason}`].filter(Boolean).join(' · ');
        return <li key={id}>
          <button className="secondary host-round-heading" type="button" id={`host-round-${id}`} aria-expanded={expanded} aria-controls={expanded ? `host-round-body-${id}` : undefined} onClick={() => onRound(expanded ? null : id)}>
            <span>Round {id.slice(1)} · {selected ? <RoundStatus submission={selected} /> : round?.blocker ?? 'No submission'}</span>
            {(selected || penalty > 0) && <span className="host-small">{selected && pht(selected.submittedAt)}{penalty > 0 && `${selected ? ' · ' : ''}−${penalty.toLocaleString('en-PH', { maximumFractionDigits: 6 })} pts`}</span>}
          </button>
          {expanded && <div className="host-round-body" id={`host-round-body-${id}`}>
            <section className="host-subpanel">
              <h4>Grading</h4>
              {selected && round?.blocker && <p className={round.blocker === 'No driver assigned' ? 'host-review' : 'host-small'}>{round.blocker}</p>}
              {gradingMeta && <p className="host-small">{gradingMeta}</p>}
              {round?.checks && <ul aria-label="Grading checks">
                {round.checks.map(check => <li key={check.number}>
                  {check.label || `Check ${check.number}`} · {check.status === 'passed' ? 'Passed' : check.status === 'incorrect' ? 'Behavior check failed' : 'Grader error'}
                </li>)}
              </ul>}
              {selected?.status === 'failed' && <button type="button" disabled={busy} onClick={() => void retry(selected)}>Retry grade</button>}
            </section>
            {historyRoundId === id && <section className="host-subpanel" aria-label={`Round ${id.slice(1)} attempts`}>
              <h4>Attempts</h4>
              {historyError && <p className="error" role="alert">{historyError}</p>}
              {!history && !historyError && <p role="status">Loading attempt history…</p>}
              {history && history.attempts.length === 0 && <p>No attempts yet.</p>}
              {history && <ol>{history.attempts.map(attempt => { const entry = attemptViews[attempt.id]; return <li key={attempt.id}>
                <strong>{attempt.status}</strong> · {pht(attempt.submittedAt)}{attempt.selected ? ' · Selected' : ''}
                {attempt.source && ` · ${attempt.source}`}{attempt.verified !== undefined && ` · ${attempt.verified ? 'Verified receipt' : 'Accuracy-only'}`}
                {attempt.submittedBy && ` · ${attempt.submittedBy}`}{attempt.draftVersion !== undefined && ` · Draft v${attempt.draftVersion}`}
                {attempt.selectionReason && <p>{attempt.selectionReason}</p>}
                <button type="button" className="secondary host-action" aria-expanded={entry?.open ?? false} aria-controls={entry?.open ? `host-attempt-${attempt.id}` : undefined} onClick={() => void toggleSubmission(attempt.id)}>{entry?.open ? 'Hide' : 'View'}</button>
                {entry?.open && <div id={`host-attempt-${attempt.id}`}>
                  {entry.loading && <p role="status">Loading submission…</p>}
                  {entry.error && <p className="error" role="alert">{entry.error}</p>}
                  {entry.view && <SubmissionDetail view={entry.view} />}
                </div>}
              </li>; })}</ol>}
            </section>}
            {team.rounds && <details className="host-subpanel">
              <summary>Penalties{penalty > 0 && ` · ${penalty.toLocaleString('en-PH')} points deducted`}</summary>
              {historyRoundId === id && history && history.penalties.length > 0 && <ul>{history.penalties.map(penalty => <li key={penalty.id}>
                {penalty.amount.toLocaleString('en-PH')} points · {penalty.reason}{penalty.reversedAt ? ` · Reversed ${pht(penalty.reversedAt)}: ${penalty.reversalReason ?? ''}` : <details>
                  <summary>Reverse</summary>
                  <form className="host-intake-form" onSubmit={event => void reversePenalty(event, penalty.id)}>
                    <label>Reason<textarea name="reason" maxLength={2000} required /></label>
                    <button type="submit" disabled={busy}>Record reversal</button>
                  </form>
                </details>}
              </li>)}</ul>}
              <form className="host-intake-form" onSubmit={event => void submitPenalty(event, id)}>
                <div className="host-field-grid">
                  <label>Points<input name="amount" type="number" min="1" step="1" required /></label>
                  <label>Reason<input name="reason" maxLength={2000} required /></label>
                </div>
                <button type="submit" disabled={busy}>Add penalty</button>
              </form>
            </details>}
            {round?.mode && <details className="host-subpanel">
              <summary>Open fallback intake</summary>
              <FallbackIntake key={`${id}-${round.tier ?? team.tier}`} teamId={team.id} roundId={id} tier={round.tier} mode={round.mode} disabled={busy} action={action} onFeedback={setMessage} onRecorded={() => void refreshHistory()} drafts={drafts} />
            </details>}
          </div>}
        </li>;
      })}</ol>
    </section>
    {team.started && roster}
    <details className="host-panel host-team-settings">
      <summary>Team settings</summary>
      <button type="button" className="secondary host-action" disabled={busy || readingCode} onClick={() => void rotateCode()}>Replace join code</button>
      {(canCorrectName || canEditTier) && <details>
        <summary>Edit team name or tier</summary>
        <form className="host-intake-form" onSubmit={event => void correctTeam(event)}>
          <label>Team name<input name="label" maxLength={80} defaultValue={team.label} readOnly={!canCorrectName} required /></label>
          <fieldset className="host-toggle">
            <legend className="workspace-sr-only">Tier</legend>
            {canEditTier ? [1, 2, 3].map(tier => <button key={tier} type="button" className="secondary" aria-pressed={tierChoice === tier} onClick={() => setTierChoice(tier)}>Tier {tier}</button>) : <button type="button" className="secondary" aria-pressed="true" disabled>Tier 2 · fixed for pilot</button>}
          </fieldset>
          <label>Reason<textarea name="reason" maxLength={2000} required /></label>
          <button type="submit" disabled={busy || (!canCorrectName && tierChoice === team.tier)}>Save team details</button>
        </form>
      </details>}
      {canDeleteTeam && <details>
        <summary>Delete team</summary>
        <form className="host-intake-form" onSubmit={event => void deleteTeam(event)}>
          <label>Reason<textarea name="reason" maxLength={2000} required /></label>
          <button type="submit" className="secondary host-remove-seat" disabled={busy}>Delete team</button>
        </form>
      </details>}
    </details>
  </section>;
}
