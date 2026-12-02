import type { CodeFiles } from '../shared/event';

export function previewDocument(files: CodeFiles): string {
  const bootstrap = `<script>(()=>{for(const level of ['log','info','warn','error']){console[level]=(...args)=>parent.postMessage({type:'preview-log',text:level+': '+args.map(x=>{try{return typeof x==='string'?x:JSON.stringify(x)}catch{return String(x)}}).join(' ').slice(0,500)},'*')}window.addEventListener('error',e=>console.error(e.message));window.addEventListener('unhandledrejection',e=>console.error(String(e.reason)));})();</script>`;
  const css = `<style>${files.css.replace(/<\/style/gi, '<\\/style')}</style>`;
  const js = `<script>${files.js.replace(/<\/script/gi, '<\\/script')}</script>`;
  const html = files.html.replace(/<link\b[^>]*href=["'](?:\.\/)?style\.css["'][^>]*>/i, css).replace(/<script\b[^>]*src=["'](?:\.\/)?script\.js["'][^>]*>\s*<\/script>/i, js);
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"><meta name="referrer" content="no-referrer">${bootstrap}${html}`;
}
