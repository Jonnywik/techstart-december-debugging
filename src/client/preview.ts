import type { CodeFiles } from '../shared/event';

const levels = ['log', 'info', 'warn', 'error', 'debug'] as const;
type LogLevel = (typeof levels)[number];
export type PreviewElement = { type: 'preview-element'; html: string; styles: string };
export type PreviewLog = { type: 'preview-log'; level: LogLevel; text: string };
export type PreviewSize = { type: 'preview-size'; height: number };

// The grader's viewport. Preview zoom scales the rendered frame without changing its layout width.
export const previewWidth = 1024;
export const previewHeight = 768;
const minZoom = 25;
const maxZoom = 200;
const zoomLevels = [minZoom, 50, 75, 100, 125, 150, maxZoom];

export function previewScale(paneWidth: number, paneHeight: number, contentHeight: number): number {
  return Math.min(1, paneWidth / previewWidth, paneHeight / contentHeight);
}

export function stepPreviewZoom(percent: number, direction: 'in' | 'out'): number | undefined {
  return direction === 'in' ? zoomLevels.find(level => level > percent) : zoomLevels.filter(level => level < percent).at(-1);
}

export function parsePreviewZoom(input: string): number | undefined {
  const percent = Number(input);
  if (!input.trim() || !Number.isFinite(percent)) return undefined;
  return Math.max(minZoom, Math.min(maxZoom, percent));
}

export function readPreviewMessage({ source, origin, data }: Pick<MessageEvent, 'source' | 'origin' | 'data'>, frame: Window | null): PreviewElement | PreviewLog | PreviewSize | null {
  if (!frame || source !== frame || origin !== 'null' || !data || typeof data !== 'object') return null;
  if (data.type === 'preview-log' && levels.includes(data.level) && typeof data.text === 'string') {
    return { type: data.type, level: data.level, text: data.text.slice(0, 500) };
  }
  if (data.type === 'preview-element' && typeof data.html === 'string' && typeof data.styles === 'string') {
    return { type: data.type, html: data.html.slice(0, 1200), styles: data.styles.slice(0, 2400) };
  }
  if (data.type === 'preview-size' && Number.isFinite(data.height)) {
    return { type: data.type, height: Math.min(4000, Math.max(200, data.height)) };
  }
  return null;
}

const bootstrap = String.raw`<script>(() => {
  const send = (message) => parent.postMessage(message, '*');
  for (const level of ${JSON.stringify(levels)}) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      original(...args);
      const text = args.map(value => {
        if (typeof value === 'string') return value;
        if (value instanceof Error) return value.stack || value.message;
        try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
      }).join(' ');
      send({ type: 'preview-log', level, text: text.slice(0, 500) });
    };
  }
  addEventListener('error', event => console.error(event.message || 'A preview resource failed to load.'), true);
  addEventListener('unhandledrejection', event => console.error(event.reason));

  let pending;
  let height;
  let resized = false;
  const measure = () => {
    const px = value => parseFloat(value) || 0;
    let bottom = 0;
    for (const child of document.body.children) {
      const style = getComputedStyle(child);
      if (style.position === 'absolute' || style.position === 'fixed' || !child.getClientRects().length) continue;
      bottom = Math.max(bottom, child.getBoundingClientRect().bottom + px(style.marginBottom));
    }
    const body = getComputedStyle(document.body);
    return Math.max(${previewHeight}, Math.ceil(bottom + scrollY + px(body.paddingBottom) + px(body.borderBottomWidth) + px(body.marginBottom)));
  };
  const report = () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      const next = measure();
      // The parent resizes the frame after a report. A resize only moves the baseline, so it can never cause another report.
      if (next !== height && !(resized && height !== undefined)) send({ type: 'preview-size', height: next });
      height = next;
      resized = false;
    });
  };
  addEventListener('resize', () => { resized = true; report(); });
  addEventListener('load', () => {
    const observer = new ResizeObserver(report);
    observer.observe(document.body);
    observer.observe(document.documentElement);
    report();
  });

  let inspecting = false;
  let outline;
  const hideOutline = () => { outline?.remove(); };
  addEventListener('message', event => {
    if (event.source !== parent || event.data?.type !== 'preview-inspect') return;
    inspecting = event.data.active === true;
    if (!inspecting) hideOutline();
  });
  addEventListener('pointerover', event => {
    if (!inspecting || !(event.target instanceof Element)) return;
    if (!outline) outline = document.createElement('div');
    const { x, y, width, height } = event.target.getBoundingClientRect();
    outline.style.cssText = 'pointer-events:none;position:fixed;z-index:2147483647;box-sizing:border-box;outline:2px solid #007cba;background:#0097df18;';
    Object.assign(outline.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' });
    if (!outline.isConnected) document.documentElement.append(outline);
  }, true);
  addEventListener('scroll', hideOutline, true);
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    addEventListener(type, event => {
      if (!inspecting || !(event.target instanceof Element)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (type !== 'click') return;
      const node = event.target;
      const computed = getComputedStyle(node);
      const properties = ['display', 'position', 'width', 'height', 'margin', 'padding', 'background-color',
        'color', 'font-family', 'font-size', 'font-weight', 'line-height', 'border-radius', 'visibility', 'opacity'];
      send({ type: 'preview-element', html: node.cloneNode(false).outerHTML.slice(0, 1200),
        styles: properties.map(name => name + ': ' + computed.getPropertyValue(name) + ';').join('\n') });
    }, true);
  }
})();</script>`;

const cssString = /"(?:\\[\s\S]|[^"\\])*(?:"|$)|'(?:\\[\s\S]|[^'\\])*(?:'|$)/;
const viewportCss = new RegExp([
  /\/\*[\s\S]*?(?:\*\/|$)/.source,
  String.raw`\burl\((?:${cssString.source}|\\[\s\S]|[^)"'\\])*(?:\)|$)`,
  cssString.source,
  /(?:--|-?[_a-z])[\w-]*/.source,
  /(?<![\w.])(\d*\.?\d+)[dsl]?vh(?![\w-])/.source,
].join('|'), 'gi');

export function previewDocument(files: CodeFiles): string {
  // vh is pinned to the 768px viewport: the frame grows to show the whole app, and the layout must not grow with it.
  const pinned = files.css.replace(viewportCss, (text, value) => value === undefined ? text : `${Number(value) * previewHeight / 100}px`);
  const css = `<style>${pinned.replace(/<\/style/gi, '<\\/style')}</style>`;
  const js = `<script>${files.js.replace(/<\/script/gi, '<\\/script')}</script>`;
  const html = files.html.replace(/<link\b[^>]*href=["'](?:\.\/)?style\.css["'][^>]*>/i, () => css).replace(/<script\b[^>]*src=["'](?:\.\/)?script\.js["'][^>]*>\s*<\/script>/i, () => js);
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"><meta name="referrer" content="no-referrer"><style>html{scrollbar-width:none}</style>${bootstrap}${html}`;
}
