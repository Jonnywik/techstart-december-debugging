import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { CodeFiles } from '../shared/event';
import { previewDocument, previewHeight, previewScale, previewWidth, readPreviewMessage, type PreviewElement, type PreviewLog } from './preview';

const tabs = [
  { id: 'editor', name: 'Editor' },
  { id: 'preview', name: 'Preview' },
  { id: 'report', name: 'Case Report' },
] as const;
type Tab = (typeof tabs)[number]['id'];

export function WorkspaceModules({ files, editor, findings, report }: {
  files: CodeFiles;
  editor: (run: () => void) => ReactNode;
  findings?: ReactNode;
  report: ReactNode;
}) {
  const [tab, setTab] = useState<Tab>('editor');
  const [preview, setPreview] = useState<{ document: string; revision: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [logs, setLogs] = useState<PreviewLog[]>([]);
  const [inspecting, setInspecting] = useState(false);
  const [element, setElement] = useState<PreviewElement | null>(null);
  const tabList = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const [paneSize, setPaneSize] = useState({ width: previewWidth, height: previewHeight });
  const [contentHeight, setContentHeight] = useState(previewHeight);
  const scale = previewScale(paneSize.width, paneSize.height, contentHeight);
  const errors = logs.filter(entry => entry.level === 'error').length;
  const consoleStatus = !preview ? 'Ready' : !loaded ? 'Running…' : errors
    ? `${errors} ${errors === 1 ? 'error' : 'errors'}`
    : `${logs.length} ${logs.length === 1 ? 'message' : 'messages'}`;

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const message = readPreviewMessage(event, frame.current?.contentWindow ?? null);
      if (message?.type === 'preview-log') setLogs(items => [...items, message].slice(-100));
      if (message?.type === 'preview-element' && inspecting) setElement(message);
      if (message?.type === 'preview-size') setContentHeight(message.height);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [inspecting]);

  useEffect(() => {
    if (!pane.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      // A hidden tab measures 0. Keep the last real size.
      if (width && height) setPaneSize({ width, height });
    });
    observer.observe(pane.current);
    return () => observer.disconnect();
  }, []);

  function selectTab(next: Tab) {
    setTab(next);
    tabList.current?.querySelector<HTMLButtonElement>(`#module-tab-${next}`)?.focus();
  }

  function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = tabs.findIndex(item => item.id === tab);
    const offset = event.key === 'ArrowLeft' ? -1 : 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + offset + tabs.length) % tabs.length;
    selectTab(tabs[next].id);
  }

  function clearOutput() {
    setLoaded(false);
    setContentHeight(previewHeight);
    setLogs([]);
    setElement(null);
    setInspecting(false);
  }

  function run() {
    clearOutput();
    setPreview(previous => ({ document: previewDocument(files), revision: (previous?.revision ?? 0) + 1 }));
    selectTab('preview');
  }

  function toggleInspector() {
    frame.current?.contentWindow?.postMessage({ type: 'preview-inspect', active: !inspecting }, '*');
    setInspecting(!inspecting);
  }

  return <div className="workspace-modules">
    <div className="module-nav">
      <div className="module-tabs" ref={tabList} role="tablist" aria-label="Workspace" onKeyDown={navigateTabs}>
        {tabs.map(item => <button key={item.id} type="button" role="tab" className="secondary"
          id={`module-tab-${item.id}`} aria-controls={`module-panel-${item.id}`}
          aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1}
          onClick={() => selectTab(item.id)}>{item.name}</button>)}
      </div>
    </div>
    <section id="module-panel-editor" role="tabpanel" aria-labelledby="module-tab-editor" hidden={tab !== 'editor'}
      onKeyDown={event => {
        if (event.ctrlKey && event.key === 'Enter' && !event.repeat && !event.nativeEvent.isComposing) {
          event.preventDefault();
          run();
        }
      }}>
      <div className="module-editor">
        {editor(run)}
        <details className="card console-panel">
          <summary>Console <span className="console-status" data-errors={errors > 0} role="status">{consoleStatus}</span></summary>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: The scrollable log needs keyboard scrolling and text selection. */}
          <div className="console" role="log" aria-label="Preview messages" tabIndex={0}>
            {logs.length ? logs.map((entry, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Logs are an ordered stream and may repeat.
              <div key={index} data-level={entry.level}><span>{entry.level}</span> {entry.text}</div>
            )) : 'Browser logs and errors appear here after you run the code.'}
          </div>
        </details>
      </div>
    </section>
    <section id="module-panel-preview" role="tabpanel" aria-labelledby="module-tab-preview" hidden={tab !== 'preview'}>
      <div className="card preview">
        {preview && <div className="section-head preview-toolbar">
          <h2>Preview</h2>
          <div className="actions">
            <button type="button" className="secondary" aria-pressed={inspecting} disabled={!loaded} onClick={toggleInspector}>Inspect</button>
            <button type="button" className="secondary" onClick={() => {
              clearOutput();
              setPreview(null);
              selectTab('preview');
            }}>Reset</button>
            <button type="button" disabled={!loaded} onClick={() => selectTab('report')}>Finish &amp; report</button>
          </div>
        </div>}
        <div className="preview-body">
          <div className="preview-canvas">
            <div className="preview-frame" ref={pane}>
              {preview
                ? <div className="preview-fit" style={{ width: previewWidth * scale, height: contentHeight * scale }}>
                  <iframe ref={frame} key={preview.revision} title="Isolated app preview" sandbox="allow-scripts"
                    referrerPolicy="no-referrer" srcDoc={preview.document} onLoad={() => setLoaded(true)}
                    style={{ width: previewWidth, height: contentHeight, transform: `scale(${scale})` }} />
                </div>
                : <div className="preview-empty"><p>Run the code to see what your app does.</p>
                  <button type="button" onClick={run}>Run preview</button></div>}
            </div>
            {preview && <p className="preview-width">Scaled to {Math.round(scale * 100)}% to fit</p>}
          </div>
          {(inspecting || element) && <section className="inspector-results" aria-label="Element inspector">
            {element ? <>
              <div>
                <h3>Element HTML</h3>
                <pre className="console">{element.html}</pre>
              </div>
              <div>
                <h3>Computed styles</h3>
                {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Computed styles overflow vertically and need keyboard scrolling. */}
                <pre className="console" tabIndex={0}>{element.styles}</pre>
              </div>
            </> : <p className="inspect-tip">Select an element in the preview to read its HTML and computed styles.</p>}
          </section>}
        </div>
      </div>
      {findings}
    </section>
    <section id="module-panel-report" role="tabpanel" aria-labelledby="module-tab-report" hidden={tab !== 'report'}>
      {report}
    </section>
  </div>;
}
