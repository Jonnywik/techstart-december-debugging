import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { createApp } from './app.ts';
import { loadPilot } from './runner/index.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.env.PORT ?? 5173);
const configuredSecret = process.env.DEBUG_HOST_SECRET;
const secret = configuredSecret || randomBytes(32).toString('hex');
const dev = process.argv.includes('--dev');
const pilotMode = process.argv.includes('--pilot');
const pilot = pilotMode ? await loadPilot(process.env.PILOT_OPENS_AT, process.env.PILOT_LOCKS_AT, process.env.PILOT_SECCOMP_PROFILE || join(tmpdir(), 'techstart-playwright-v1.64.1-seccomp.json')) : undefined;
const vite = dev ? await (await import('vite')).createServer({
  server: {
    middlewareMode: true,
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private/**', '**/HANDS_ON_PLAN.md'] },
  },
  appType: 'spa',
}) : null;
const root = resolve('dist');
const app = createApp({ dbPath: process.env.DEBUG_DB_PATH || resolve(`private/runtime/${pilotMode ? 'pilot' : 'demo'}.sqlite`), hostSecret: secret, pilot, fallback: (req, res, pathName) => {
  let pathname: string;
  try {
    pathname = decodeURIComponent(pathName);
  } catch {
    res.writeHead(400);
    res.end('Invalid request path');
    return;
  }
  if (vite) return vite.middlewares(req, res, () => { res.statusCode = 404; res.end('Not found'); });
  const page = ['/', '/host', '/projection'].includes(pathname) ? '/index.html' : pathname;
  const path = resolve(root, `.${page}`);
  if (!path.startsWith(root + sep)) { res.writeHead(403); return res.end(); }
  readFile(path).then(data => { const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }; res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' }); res.end(data); }).catch(() => { res.writeHead(404); res.end('Not found'); });
} });
app.listen(port, '127.0.0.1', () => {
  const base = `http://127.0.0.1:${port}`;
  console.log(`${pilotMode ? 'Pilot' : 'Demo'}: ${base}/`);
  const localSecret = configuredSecret ? '' : ` (host login secret: ${secret})`;
  console.log(`Facilitator: ${base}/?host=1${localSecret}`);
});
