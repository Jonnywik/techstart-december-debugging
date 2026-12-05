import { useState, type FormEvent, type ReactNode } from 'react';
import type { CodeFiles, Participant } from '../shared/event';
import { CodeInput } from './CodeInput';
import type { LocalDraft } from './draft';
import { WorkshopBackdrop } from './WorkshopScreens';
import detective from './media/winter-detective.webp';

const sourceFiles = { html: 'index.html', css: 'style.css', js: 'script.js' };
type File = keyof CodeFiles;

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  return <main className="festive workspace-scene">
    <WorkshopBackdrop />
    <div className="page round-workspace">{children}</div>
  </main>;
}

export function WorkspaceSidebar({ problemSets, clues, children }: { problemSets: ReactNode; clues: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 801px)').matches);
  return <div className="module-layout" data-sidebar-open={open}>
    <div className="workspace-sidebar card">
      <div className="section-head">
        {open && <h2>Problem sets</h2>}
        <button type="button" className="secondary" aria-expanded={open} aria-controls="workspace-sidebar"
          aria-label={open ? 'Collapse problem sets and clues' : undefined} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Problem sets & clues'}
        </button>
      </div>
      <aside id="workspace-sidebar" aria-label="Problem sets and clues" hidden={!open}>
        {problemSets}
        {clues}
      </aside>
    </div>
    <div className="module-content">{children}</div>
  </div>;
}

export function WorkspaceBrief({ title, description, timing, loading }: {
  title: string;
  description?: string;
  timing: ReactNode;
  loading?: boolean;
}) {
  return <section className="workspace-intro" aria-labelledby="case-brief-title">
    <div className="workspace-brief-copy">
      <div className="case-mascot"><img src={detective} width="64" height="64" alt="" /></div>
      <div>
        <h2 id="case-brief-title">{title}</h2>
        <p role={loading ? 'status' : undefined}>{description}</p>
      </div>
    </div>
    <div className="case-timing">{timing}</div>
  </section>;
}

export function EditorPanel({ draft, file, driver, locked, identify, busy, version, onFile, onEdit, onRun, onSave, onRestore, children }: {
  draft: LocalDraft;
  file: File;
  driver: boolean;
  locked?: boolean;
  identify?: boolean;
  busy: boolean;
  version: number;
  onFile: (file: File) => void;
  onEdit: (value: string) => void;
  onRun: () => void;
  onSave: () => void;
  onRestore: () => void;
  children?: ReactNode;
}) {
  return <section id="workspace-editor" className="card editor" aria-labelledby="workspace-editor-title">
    <div className="section-head">
      <div className="editor-heading">
        <h2 id="workspace-editor-title">Shared editor</h2>
        {(!driver || locked || identify) && <span className="pill neutral">{locked ? 'Round locked' : identify ? 'Identify only' : 'View only'}</span>}
      </div>
      <div className="editor-run">
        <span className="run-shortcut"><kbd>Ctrl</kbd> + <kbd>Enter</kbd></span>
        <button type="button" aria-keyshortcuts="Control+Enter" onClick={onRun}>Run</button>
      </div>
    </div>
    <div className="editor-files">
      {draft.files ? <fieldset className="file-selector">
        <legend className="workspace-sr-only">Source file</legend>
        {(Object.keys(sourceFiles) as File[]).map(name => <button key={name} type="button" className="secondary" aria-pressed={file === name} onClick={() => onFile(name)}>{sourceFiles[name]}</button>)}
      </fieldset> : <span className="editor-file-name">{sourceFiles.html}</span>}
      <CodeInput key={draft.files ? file : 'html'} file={draft.files ? file : 'html'}
        value={draft.files ? draft.files[file] : draft.code} readOnly={!driver || Boolean(locked) || Boolean(identify)} onEdit={onEdit} />
    </div>
    <div className="editor-actions">
      <span className="draft-state" data-unsaved={draft.dirty}>{draft.dirty ? 'Unsaved changes' : `Saved version ${version}`}</span>
      {driver && !identify && <button type="button" className="secondary" disabled={busy || locked || !draft.dirty || draft.conflict} onClick={onSave}>Save draft</button>}
    </div>
    {draft.conflict && <p className="error" role="alert">
      The shared draft changed. Copy your edits before loading the saved version. <button type="button" className="secondary" onClick={onRestore}>Load saved draft</button>
    </p>}
    {children}
  </section>;
}

export function DriverHandoff({ teammates, target, busy, dirty, dirtyMessage, onTarget, onPass }: {
  teammates: Participant[];
  target: string;
  busy: boolean;
  dirty: boolean;
  dirtyMessage?: ReactNode;
  onTarget: (target: string) => void;
  onPass: () => void;
}) {
  if (!teammates.length) return null;
  return <details className="handoff">
    <summary>Change driver</summary>
    <div className="handoff-controls">
      <label>New driver<select value={target} onChange={event => onTarget(event.target.value)}>
        <option value="">Choose a teammate</option>
        {teammates.map(member => <option value={member.id} key={member.id}>{member.name}</option>)}
      </select></label>
      <button type="button" className="secondary" disabled={busy || !target || dirty} onClick={onPass}>Pass control</button>
    </div>
    {dirty && <div>{dirtyMessage ?? <p>Save or resolve your draft changes before passing control.</p>}</div>}
  </details>;
}

export function ReportPanel({ description, status, disabled, onSubmit, children, replacementWarning }: {
  description: string;
  status?: ReactNode;
  replacementWarning?: string;
  disabled: boolean;
  onSubmit: (event: FormEvent) => void;
  children: ReactNode;
}) {
  return <section id="workspace-report" className="card report" aria-labelledby="workspace-report-title">
    <div className="report-intro">
      <h2 id="workspace-report-title">Case Report</h2>
      <p>{description}</p>
      {status && <p className="report-status">{status}</p>}
    </div>
    <form onSubmit={onSubmit}>
      {children}
      {status && replacementWarning && <p>{replacementWarning}</p>}
      <button type="submit" className={status ? 'secondary' : undefined} disabled={disabled}>
        {status ? replacementWarning ? 'Replace submission' : 'Update report' : 'Submit Case Report'}
      </button>
    </form>
  </section>;
}
