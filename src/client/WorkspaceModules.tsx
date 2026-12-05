import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { CodeFiles } from '../shared/event';
import { parsePreviewZoom, previewDocument, previewHeight, previewScale, previewWidth, readPreviewMessage, stepPreviewZoom, type PreviewElement, type PreviewLog } from './preview';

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
  const pane = useRef<HTMLElement>(null);
  const previewCard = useRef<HTMLDivElement>(null);
  const [paneSize, setPaneSize] = useState({ width: previewWidth, height: previewHeight });
  const [contentHeight, setContentHeight] = useState(previewHeight);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [zoomInput, setZoomInput] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [expandError, setExpandError] = useState('');
  const fit = previewScale(paneSize.width, paneSize.height, contentHeight);
  const scale = zoom === 'fit' ? fit : zoom / 100;
  const percent = zoom === 'fit' ? Math.round(fit * 100) : zoom;
  const enteredZoom = zoomInput === null ? undefined : parsePreviewZoom(zoomInput);
  const zoomIn = stepPreviewZoom(enteredZoom ?? percent, 'in');
  const zoomOut = stepPreviewZoom(enteredZoom ?? percent, 'out');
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

  useEffect(() => {
    const syncExpanded = () => setExpanded(document.fullscreenElement === previewCard.current);
    document.addEventListener('fullscreenchange', syncExpanded);
    return () => document.removeEventListener('fullscreenchange', syncExpanded);
  }, []);

  async function toggleExpanded() {
    setExpandError('');
    try {
      if (document.fullscreenElement === previewCard.current) await document.exitFullscreen();
      else await previewCard.current?.requestFullscreen();
    } catch {
      setExpandError('Could not change the preview size.');
    }
  }

  function selectTab(next: Tab) {
    if (next !== 'preview' && expanded) void toggleExpanded();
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
    setExpandError('');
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

  function commitZoom() {
    if (enteredZoom !== undefined) setZoom(enteredZoom);
    setZoomInput(null);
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
      <div className="card preview" ref={previewCard}>
        {preview && <div className="section-head preview-toolbar">
          <h2>Preview</h2>
          <div className="actions">
            <fieldset className="preview-zoom">
              <legend className="workspace-sr-only">Preview zoom</legend>
              <button type="button" className="secondary" aria-label="Zoom in" disabled={zoomIn === undefined}
                onClick={() => { if (zoomIn !== undefined) setZoom(zoomIn); }}>+</button>
              <div className="preview-zoom-value">
                <input type="number" inputMode="decimal" step="any" aria-label="Zoom percentage"
                  value={zoomInput ?? percent} onChange={event => setZoomInput(event.currentTarget.value)} onBlur={commitZoom}
                  onKeyDown={event => {
                    if (event.key === 'Enter') { event.preventDefault(); commitZoom(); }
                    if (event.key === 'Escape') setZoomInput(null);
                  }} />
                <span aria-hidden="true">%</span>
              </div>
              <button type="button" className="secondary" aria-label="Zoom out" disabled={zoomOut === undefined}
                onClick={() => { if (zoomOut !== undefined) setZoom(zoomOut); }}>−</button>
            </fieldset>
            <button type="button" className="secondary" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>Fit</button>
            {document.fullscreenEnabled && <button type="button" className="secondary" onClick={() => void toggleExpanded()}>
              {expanded ? 'Exit expanded view' : 'Expand preview'}
            </button>}
            <button type="button" className="secondary" aria-pressed={inspecting} disabled={!loaded} onClick={toggleInspector}>Inspect</button>
            <button type="button" className="secondary" onClick={() => {
              if (expanded) void toggleExpanded();
              clearOutput();
              setPreview(null);
              selectTab('preview');
            }}>Reset</button>
            <button type="button" disabled={!loaded} onClick={() => selectTab('report')}>Finish &amp; report</button>
          </div>
        </div>}
        {expandError && <p className="notice" role="status">{expandError}</p>}
        <div className="preview-body">
          <div className="preview-canvas">
            <section className="preview-frame" ref={pane} aria-label="App preview" tabIndex={preview ? 0 : undefined}>
              {preview
                ? <div className="preview-fit" style={{ width: previewWidth * scale, height: contentHeight * scale }}>
                  <iframe ref={frame} key={preview.revision} title="Isolated app preview" sandbox="allow-scripts"
                    referrerPolicy="no-referrer" srcDoc={preview.document} onLoad={() => setLoaded(true)}
                    style={{ width: previewWidth, height: contentHeight, transform: `scale(${scale})` }} />
                </div>
                : <div className="preview-empty"><p>Run the code to see what your app does.</p>
                  <button type="button" onClick={run}>Run preview</button></div>}
            </section>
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
