import type { CodeFiles } from '../shared/event';

const levels = ['log', 'info', 'warn', 'error', 'debug'] as const;
type LogLevel = (typeof levels)[number];
export type PreviewElement = { type: 'preview-element'; html: string; styles: string };
export type PreviewLog = { type: 'preview-log'; level: LogLevel; text: string };

export function readPreviewMessage({ source, origin, data }: Pick<MessageEvent, 'source' | 'origin' | 'data'>, frame: Window | null): PreviewElement | PreviewLog | null {
  if (!frame || source !== frame || origin !== 'null' || !data || typeof data !== 'object') return null;
  if (data.type === 'preview-log' && levels.includes(data.level) && typeof data.text === 'string') {
    return { type: data.type, level: data.level, text: data.text.slice(0, 500) };
  }
  if (data.type === 'preview-element' && typeof data.html === 'string' && typeof data.styles === 'string') {
    return { type: data.type, html: data.html.slice(0, 1200), styles: data.styles.slice(0, 2400) };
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

export function previewDocument(files: CodeFiles): string {
  const css = `<style>${files.css.replace(/<\/style/gi, '<\\/style')}</style>`;
  const js = `<script>${files.js.replace(/<\/script/gi, '<\\/script')}</script>`;
  const html = files.html.replace(/<link\b[^>]*href=["'](?:\.\/)?style\.css["'][^>]*>/i, css).replace(/<script\b[^>]*src=["'](?:\.\/)?script\.js["'][^>]*>\s*<\/script>/i, js);
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"><meta name="referrer" content="no-referrer">${bootstrap}${html}`;
}
