import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { CodeFiles, EventFinding, EventRoundSummary, EventState, LeaderboardEntry, Submission } from '../shared/event';
import type { RoundId } from '../shared/rounds';
import { reconcileDraft, type LocalDraft } from './draft';
import { requestForPayload } from './submission';
import { clearConnectionError, eventSessionExpired, eventStatePath, eventSubmission } from './event-ui';
import { ParticipantLeaderboard } from './ParticipantLeaderboard';
import { WorkspaceModules } from './WorkspaceModules';
import { DriverHandoff, EditorPanel, ReportPanel, WorkspaceBrief, WorkspaceFrame, WorkspaceSidebar } from './WorkspacePanels';

type Api = <T>(path: string, body?: unknown) => Promise<T>;
type Work = { draft: LocalDraft; findings: EventFinding[]; report: Record<'location' | 'symptom' | 'expected' | 'actual' | 'cause' | 'fix' | 'prevention', string> };
const blank = (): Work => ({ draft: { code: '', baseVersion: 0, dirty: false }, findings: [], report: { location: '', symptom: '', expected: '', actual: '', cause: '', fix: '', prevention: '' } });
const when = (date: string) => `${new Date(date).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Manila' })} PHT`;
const sidebarTime = new Intl.DateTimeFormat('en-PH', { timeStyle: 'short', timeZone: 'Asia/Manila' });
const canOpen = (round: EventRoundSummary) => round.status === 'open' || round.status === 'locked';
const reportLabels = {
  location: 'Where did you see the bug?',
  symptom: 'Bug summary',
  expected: 'What should happen?',
  actual: 'What happened instead?',
  cause: 'What caused the bug?',
  fix: 'What did you change?',
  prevention: 'How could you prevent it?',
};
const learningSteps = {
  identify: [
    ['Reproduce the issue', 'Run the preview. Repeat the same action to see whether the issue happens again.'],
    ['Find the location and symptom', 'Name the part of the page and describe what you see. Record each observation in Findings.'],
    ['Compare expected and actual behavior', 'Use the Case Report to explain what should happen and what the preview actually does.'],
  ],
  guided: [
    ['Reproduce the issue', 'Run the preview and confirm the location and symptom with your teammates.'],
    ['Unlock a clue', 'Choose the location and symptom in Clues. Read the unlocked hint with your driver.'],
    ['Change one thing and retest', 'Have the driver apply the change, rerun the preview, and save the draft. Record the cause, fix, and prevention in the Case Report.'],
  ],
} as const;

export function EventWorkspace({ initial, api, onRejoin }: { initial: EventState; api: Api; onRejoin: () => void }) {
  const loadLeaderboard = useCallback(() => api<{ teams: LeaderboardEntry[] }>('/api/leaderboard'), [api]);
  const [state, setState] = useState(initial);
  const [selected, setSelected] = useState<RoundId>(initial.round.id);
  const selectedRef = useRef(selected); const sequence = useRef(0); const writing = useRef(false); const polling = useRef(false); const movedRef = useRef(false); const tierChangedRef = useRef(false);
  const watchedRoundTiers = useRef<Partial<Record<RoundId, number>>>(Object.fromEntries(initial.rounds.map(item => [item.id, item.tier ?? initial.team.tier])) as Partial<Record<RoundId, number>>);
  const cache = useRef<Partial<Record<RoundId, Work>>>({});
  const [work, setWork] = useState<Work>(() => ({ ...blank(), draft: reconcileDraft(blank().draft, initial.draft) }));
  const workRef = useRef(work); workRef.current = work;
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [expired, setExpired] = useState(false);
  const [moved, setMoved] = useState(false);
  const [tierChanged, setTierChanged] = useState(false);
  const [clueNotice, setClueNotice] = useState('');
  const [file, setFile] = useState<keyof CodeFiles>('html');
  const [target, setTarget] = useState(''); const [symptom, setSymptom] = useState(''); const [driverTarget, setDriverTarget] = useState('');
  const [now, setNow] = useState(Date.now()); const clock = useRef({ server: Date.parse(initial.serverTime), local: Date.now() });
  const request = useRef<{ key: string; payload: string } | null>(null);
  const updateWork = (next: Work) => { workRef.current = next; cache.current[selectedRef.current] = next; setWork(next); };
  const accept = useCallback((next: EventState) => {
    if (movedRef.current || tierChangedRef.current) return;
    if (next.team.id !== initial.team.id) { movedRef.current = true; sequence.current++; setMoved(true); return; }
    const expectedRoundTier = watchedRoundTiers.current[next.round.id];
    if (next.team.tier !== initial.team.tier || (expectedRoundTier !== undefined && next.round.tier !== undefined && expectedRoundTier !== next.round.tier)) {
      tierChangedRef.current = true; sequence.current++; setTierChanged(true); return;
    }
    clock.current = { server: Date.parse(next.serverTime), local: Date.now() }; setNow(Date.now()); setState(next);
    setWork(current => { const updated = { ...current, draft: reconcileDraft(current.draft, next.draft) }; workRef.current = updated; cache.current[next.round.id] = updated; return updated; });
  }, [initial.team.id, initial.team.tier]);
  const endSession = useCallback(() => {
    sequence.current++;
    setExpired(true);
    setError('');
    setNotice('');
  }, []);
  const refresh = useCallback(async (id: RoundId) => {
    const token = ++sequence.current;
    try { const next = await api<EventState>(eventStatePath(id)); if (token === sequence.current && selectedRef.current === id && !writing.current) { accept(next); setError(clearConnectionError); } }
    catch (err) {
      if (token !== sequence.current || selectedRef.current !== id) return;
      if (eventSessionExpired(err)) endSession();
      else setError(current => current && !current.startsWith('Connection issue: ') ? current : `Connection issue: ${(err as Error).message}`);
    }
  }, [accept, api, endSession]);
  useEffect(() => {
    if (expired || moved || tierChanged) return;
    const timer = setInterval(() => { setNow(Date.now()); if (!writing.current && !polling.current) { polling.current = true; void refresh(selectedRef.current).finally(() => { polling.current = false; }); } }, 3000);
    return () => { clearInterval(timer); sequence.current++; };
  }, [expired, moved, tierChanged, refresh]);
  function changeRound(round: EventRoundSummary) {
    if (expired || moved || tierChanged || !canOpen(round)) return;
    const { id } = round;
    if (id === selectedRef.current || writing.current) return;
    cache.current[selectedRef.current] = workRef.current; selectedRef.current = id; sequence.current++; setSelected(id);
    const next = cache.current[id] ?? blank(); workRef.current = next; setWork(next); setFile('html'); setNotice(''); setClueNotice(''); setTarget(''); setSymptom(''); void refresh(id);
  }
  async function mutate(operation: () => Promise<void>, reload = false) {
    if (expired || movedRef.current || tierChangedRef.current || writing.current) return; writing.current = true; sequence.current++; setBusy(true); setError('');
    try { await operation(); } catch (err) {
      if (eventSessionExpired(err)) { endSession(); return; }
      setError((err as Error).message); reload = true;
    }
    finally { writing.current = false; setBusy(false); }
    if (reload) await refresh(selectedRef.current);
  }
  const current = state.round.id === selected; const round = state.rounds.find(item => item.id === selected) ?? state.round;
  const driver = state.driverId === state.me.id; const locked = expired || moved || tierChanged || round.status !== 'open';
  const anyDirty = work.draft.dirty || Object.values(cache.current).some(item => item?.draft.dirty);
  const dirtyRounds = state.rounds.filter(item => item.id === selected ? work.draft.dirty : cache.current[item.id]?.draft.dirty);
  const time = clock.current.server + now - clock.current.local; const until = round.status === 'before-open' ? Date.parse(round.opensAt) : current ? Date.parse(state.round.locksAt) : time;
  const seconds = Math.max(0, Math.ceil((until - time) / 1000));
  const files = work.draft.files ?? { html: work.draft.code, css: '', js: '' };
  async function save() { await mutate(async () => { const sent = workRef.current.draft; const next = await api<EventState>('/api/draft', { expectedTeamId: initial.team.id, expectedTeamTier: state.team.tier, expectedRoundTier: round.tier, roundId: selected, expectedVersion: sent.baseVersion, files: sent.files }); setState(next); const draft = workRef.current.draft; updateWork({ ...workRef.current, draft: JSON.stringify(draft.files) === JSON.stringify(sent.files) ? reconcileDraft({ ...draft, dirty: false }, next.draft) : { ...draft, baseVersion: next.draft.version, conflict: false } }); setNotice(`Draft saved · version ${next.draft.version}.`); }); }
  async function submit(e: FormEvent) { e.preventDefault(); await mutate(async () => {
    const report = round.mode === 'identify' ? { location: work.report.location, symptom: work.report.symptom, expected: work.report.expected, actual: work.report.actual } : { cause: work.report.cause, fix: work.report.fix, prevention: work.report.prevention };
    const payload = eventSubmission(selected, round.mode, report, work.findings, driver ? files : state.draft.files ?? files);
    const text = JSON.stringify(payload); request.current = requestForPayload(request.current, text, () => crypto.randomUUID());
    const result = await api<Submission>('/api/submit', { ...payload, expectedTeamId: initial.team.id, expectedTeamTier: state.team.tier, expectedRoundTier: round.tier, requestId: request.current.key }); request.current = null; setNotice(`Submission recorded ${when(result.submittedAt)}.`);
  }, true); }
  async function clue() {
    await mutate(async () => {
      setClueNotice('');
      const result = await api<{ matched: boolean }>('/api/clues', { expectedTeamId: initial.team.id, expectedTeamTier: state.team.tier, expectedRoundTier: round.tier, roundId: selected, targetId: target, symptom });
      setClueNotice(result.matched ? 'Clue unlocked for your team.' : 'No clue matched. Check the symptom and location in the preview.');
    }, true);
  }
  const isIdentify = round.mode === 'identify';
  const isGuided = round.mode === 'guided';
  const tierOne = (round.tier ?? state.team.tier) === 1;
  const driverName = state.members.find(member => member.id === state.driverId)?.name ?? 'Unknown';
  const deadline = expired ? 'Session ended' : round.status === 'before-open' ? `Opens ${when(round.opensAt)}`
    : round.status === 'progress-locked' ? 'Finish the current problem set first'
    : round.status === 'locked' ? 'Submissions are closed'
    : current ? `Submissions close ${when(state.round.locksAt)}` : 'Loading deadline…';
  const handoff = driver && !expired && !moved && !tierChanged && <DriverHandoff teammates={state.members.filter(member => member.id !== state.me.id)}
    target={driverTarget} busy={busy} dirty={anyDirty} onTarget={setDriverTarget}
    dirtyMessage={<p>Save or resolve draft changes in {dirtyRounds.map((item, index) => <span key={item.id}>{index > 0 && ', '}{item.id === selected ? `Round ${item.id.slice(1)}` : <button type="button" className="secondary" disabled={busy || !canOpen(item)} onClick={() => changeRound(item)}>Round {item.id.slice(1)}</button>}</span>)} before passing control.</p>}
    onPass={() => void mutate(async () => { await api('/api/driver', { expectedTeamId: initial.team.id, participantId: driverTarget }); setDriverTarget(''); }, true)} />;
  const notesTitle = isGuided ? 'workspace-clues-title' : 'workspace-findings-title';
  const findings = round.mode !== 'code' && <section id={isGuided ? 'workspace-clues' : 'workspace-findings'}
    className={isGuided ? 'guide-section findings-panel' : 'card findings-panel'} aria-labelledby={notesTitle}>
    <div className="section-head">
      <h2 id={notesTitle}>{isGuided ? 'Clues' : 'Findings'}</h2>
      <span className="pill neutral">{isGuided ? `${state.round.unlockedClues.length} unlocked` : `${work.findings.length} of ${round.bugCount} recorded`}</span>
    </div>
    <p>{isGuided ? 'Match the location and symptom to unlock a clue.' : 'Record where the issue appears and what you observe.'}</p>
    <div className="finding-fields">
      <label>Location<select disabled={moved} value={target} onChange={event => { setTarget(event.target.value); setClueNotice(''); }}>
        <option value="">Choose a location</option>
        {state.round.targets?.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select></label>
      <label>Symptom<select disabled={moved} value={symptom} onChange={event => { setSymptom(event.target.value); setClueNotice(''); }}>
        <option value="">Choose a symptom</option>
        {state.round.symptoms?.map(item => <option key={item} value={item}>{item}</option>)}
      </select></label>
    </div>
    <div className="actions">{isIdentify
      ? <button type="button" disabled={!target || !symptom || locked || work.findings.length >= round.bugCount || work.findings.some(item => item.targetId === target && item.symptom === symptom)}
          onClick={() => updateWork({ ...work, findings: [...work.findings, { targetId: target, symptom }] })}>Add finding</button>
      : <button type="button" disabled={!target || !symptom || busy || locked} onClick={() => void clue()}>Check symptom</button>}</div>
    {isIdentify && work.findings.length > 0 && <ul className="finding-list">{work.findings.map(finding => <li key={`${finding.targetId}-${finding.symptom}`}>
      <div><strong>{state.round.targets?.find(item => item.id === finding.targetId)?.label ?? finding.targetId}</strong><p>{finding.symptom}</p></div>
      <button type="button" className="secondary" disabled={expired || moved} onClick={() => updateWork({ ...work, findings: work.findings.filter(item => item !== finding) })}>Remove</button>
    </li>)}</ul>}
    {isGuided && <>
      <p className="clue-feedback" role="status">{clueNotice}</p>
      {state.round.unlockedClues.length === 0
        ? <p className="clue-empty">No clues unlocked yet.</p>
        : <ul className="finding-list">{state.round.unlockedClues.map(item => <li key={`${item.targetId}-${item.symptom}`}>
          <div><strong>{state.round.targets?.find(target => target.id === item.targetId)?.label ?? item.targetId}</strong>
            {item.clue?.map(line => <p key={line}>{line}</p>)}</div>
        </li>)}</ul>}
    </>}
  </section>;
  const latest = state.round.latestSubmission;
  const gradedWork = isIdentify ? 'Findings' : 'Code';
  const nextRound = state.rounds[state.rounds.findIndex(item => item.id === selected) + 1];
  const showProblem = current && canOpen(round);
  const clues = <>
    {isGuided && showProblem ? findings : <section className="guide-section" aria-labelledby="workspace-clues-title">
      <h2 id="workspace-clues-title">Clues</h2>
      <p className="clue-empty">{!tierOne ? 'No guided clues for this tier.' : round.mode === 'identify'
        ? 'Guided clues open in Rounds 4 and 5.' : 'Clues appear when the problem set opens.'}</p>
    </section>}
    {tierOne && showProblem && <details className="guide-section learning-guide">
      <summary>Learning guide</summary>
      <ol className="learning-steps">{learningSteps[isGuided ? 'guided' : 'identify'].map(([title, detail]) => <li key={title}>
        <strong>{title}</strong><p>{detail}</p>
      </li>)}</ol>
    </details>}
  </>;

  return <WorkspaceFrame>
    <div role="status" aria-live="polite">{state.announcement && <p className="notice participant-announcement">{state.announcement.message}</p>}{state.tierAnnouncement && <p className="notice participant-announcement">{state.tierAnnouncement.message}</p>}</div>
    <div className="section-head page-heading">
      <div><h1>{round.title}</h1><p>Round {selected.slice(1)} · {state.team.label} · Tier {round.tier ?? state.team.tier}</p></div>
      <span className="pill">Driver: {driverName}{driver ? ' (you)' : ''}</span>
    </div>
    <WorkspaceBrief title={round.status === 'before-open' ? 'Upcoming case' : 'Case brief'}
      loading={!current} description={!current ? 'Loading selected round…' : round.status === 'before-open'
        ? 'The brief, preview, and report appear when this round opens.' : state.round.brief}
      timing={<>
        {!expired && current && (round.status === 'open' || round.status === 'before-open') && <strong className="round-clock">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </strong>}
        <span>{deadline}</span>
      </>} />
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {moved ? <div className="notice"><p role="alert">A facilitator moved you to another team. Copy any work you want to keep, then continue to your new team.</p><button type="button" onClick={() => window.location.reload()}>Continue to new team</button></div> : tierChanged ? <div className="notice"><p role="alert">Your assigned or effective round tier changed. This workspace is read-only so your current work stays available. Copy unsaved work, then reload to continue with the updated tier.</p><button type="button" onClick={() => window.location.reload()}>Reload with updated tier</button></div> : expired ? <div className="notice">
      <p role="alert">Your workshop session ended. Copy any unsaved work before joining again.</p>
      <button type="button" onClick={onRejoin}>Return to team sign-in</button>
    </div> : <ParticipantLeaderboard tier={state.team.tier} load={loadLeaderboard} />}
    <WorkspaceSidebar problemSets={<nav aria-label="Problem sets" className="problem-set-nav">
      {state.rounds.map(item => <button key={item.id} type="button" className="secondary"
        aria-current={selected === item.id ? 'step' : undefined} disabled={expired || moved || busy || !canOpen(item)}
        onClick={() => changeRound(item)}>
        <span className="problem-number"><span className="workspace-sr-only">Round </span>{item.id.slice(1)}</span>
        <span className="problem-name">
          <strong>{item.title}</strong>
          <span className="problem-status">Tier {item.tier ?? state.team.tier}</span>
          {(item.status === 'before-open' || item.status === 'progress-locked') && <span className="problem-status">Opens {sidebarTime.format(new Date(item.opensAt))} PHT</span>}
        </span>
        <span className={item.latestSubmission ? 'problem-status problem-submitted' : 'problem-status'}>
          {item.latestSubmission ? 'Submitted' : item.status === 'progress-locked' ? 'Submit prior rounds first' : item.status === 'before-open' ? 'Not open yet' : item.status === 'locked' ? 'Closed' : 'Current'}
        </span>
      </button>)}
    </nav>} clues={clues}>
      {showProblem && <WorkspaceModules key={selected} files={files}
        editor={run => <EditorPanel onRun={run} draft={work.draft} file={file} driver={driver} locked={locked} identify={isIdentify} busy={busy}
          version={state.draft.version} onFile={setFile}
          onEdit={value => updateWork({ ...work, draft: { ...work.draft, files: { ...files, [file]: value }, dirty: true } })}
          onSave={() => void save()} onRestore={() => { if (!moved) updateWork({ ...work, draft: reconcileDraft(blank().draft, state.draft) }); }}>
          {handoff}
        </EditorPanel>}
        findings={isIdentify ? findings : undefined}
        report={<><ReportPanel description={isIdentify ? 'Record what you observed and submit your findings. The report is ungraded.'
          : driver ? 'Your current code goes with this ungraded report.' : 'The team’s saved code goes with this ungraded report.'}
          status={latest ? <>Submitted {when(latest.submittedAt)} · {latest.status === 'graded' ? `${gradedWork} graded` : latest.status === 'failed' ? 'Grading failed' : 'Grading pending'}</> : undefined}
          replacementWarning="Submitting again replaces the accepted submission with a new timestamp and may reduce speed points."
          disabled={busy || locked} onSubmit={submit}>
          {(isIdentify ? ['location', 'symptom', 'expected', 'actual'] as const : ['cause', 'fix', 'prevention'] as const).map(field => <label key={field}>
            {reportLabels[field]}
            <textarea required readOnly={expired || moved} maxLength={2000} value={work.report[field]} onChange={event => updateWork({ ...work, report: { ...work.report, [field]: event.target.value } })} />
          </label>)}
        </ReportPanel>
        {latest && <section className="card next-round" aria-labelledby="next-round-title">
          {nextRound ? <>
            <div>
              <h2 id="next-round-title">Next round</h2>
              <p>{nextRound.title}{nextRound.status === 'before-open' && ` · Opens ${when(nextRound.opensAt)}`}</p>
            </div>
            <button type="button" disabled={expired || moved || busy || !canOpen(nextRound)} onClick={() => changeRound(nextRound)}>
              Continue to Round {nextRound.id.slice(1)}
            </button>
          </> : <h2 id="next-round-title">Final round submitted</h2>}
        </section>}
        </>} />}
    </WorkspaceSidebar>
  </WorkspaceFrame>;
}
