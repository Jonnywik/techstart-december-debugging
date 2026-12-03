import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { createApp } from './app.ts';
import { loadPilot, loadRound, preflightGrader } from './runner/index.ts';
import { ROUNDS, scheduleFrom, type Tier, type RoundId } from '../shared/rounds.ts';
import type { LoadedRound } from './runner/index.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.env.PORT ?? 5173);
const configuredSecret = process.env.DEBUG_HOST_SECRET;
const secret = configuredSecret || randomBytes(32).toString('hex');
const dev = process.argv.includes('--dev');
const pilotMode = process.argv.includes('--pilot');
const eventMode = process.argv.includes('--event');
if (eventMode && pilotMode) throw new Error('Choose either pilot or event mode');
const publicOrigin = process.env.EVENT_PUBLIC_ORIGIN;
if (publicOrigin !== undefined) {
  const parsed = URL.parse(publicOrigin);
  if (!eventMode || pilotMode || dev || !parsed || parsed.protocol !== 'https:' || parsed.origin !== publicOrigin || parsed.username || parsed.password) throw new Error('EVENT_PUBLIC_ORIGIN requires event mode and a canonical HTTPS origin');
  if (!configuredSecret?.trim() || configuredSecret.length > 256 || !process.env.DEBUG_DB_PATH?.trim() || process.env.DEBUG_DB_PATH === ':memory:') throw new Error('Hosted event requires DEBUG_HOST_SECRET and durable DEBUG_DB_PATH');
}
const profile = process.env.PILOT_SECCOMP_PROFILE || join(tmpdir(), 'techstart-playwright-v1.64.1-seccomp.json');
const event = eventMode ? { schedule: scheduleFrom(new Date(process.env.EVENT_R1_OPENS_AT || '2026-12-19T07:10:00Z')), packs: Object.fromEntries(await Promise.all(([1, 2, 3] as Tier[]).map(async tier => [tier, Object.fromEntries(await Promise.all(ROUNDS.map(async round => [round.id, await loadRound(tier, round.id, profile)])))]))) as Record<Tier, Record<RoundId, LoadedRound>>, clock: () => new Date() } : undefined;
const pilot = pilotMode ? await loadPilot(process.env.PILOT_OPENS_AT, process.env.PILOT_LOCKS_AT, process.env.PILOT_SECCOMP_PROFILE || join(tmpdir(), 'techstart-playwright-v1.64.1-seccomp.json')) : undefined;
if (eventMode || pilotMode) await preflightGrader(profile);
const vite = dev ? await (await import('vite')).createServer({
  server: {
    middlewareMode: true,
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private/**', '**/HANDS_ON_PLAN.md'] },
  },
  appType: 'spa',
}) : null;
const root = resolve('dist');
const app = createApp({ dbPath: process.env.DEBUG_DB_PATH || resolve(`private/runtime/${eventMode ? 'event' : pilotMode ? 'pilot' : 'demo'}.sqlite`), hostSecret: secret, publicOrigin, pilot, event, fallback: (req, res, pathName) => {
  let pathname: string;
  try {
    pathname = decodeURIComponent(pathName);
  } catch {
    res.writeHead(400);
    res.end('Invalid request path');
    return;
  }
  if (vite) return vite.middlewares(req, res, () => { res.statusCode = 404; res.end('Not found'); });
  const page = ['/', '/host', '/projection', '/privacy', '/terms'].includes(pathname) ? '/index.html' : pathname;
  const path = resolve(root, `.${page}`);
  if (!path.startsWith(root + sep)) { res.writeHead(403); return res.end(); }
  readFile(path).then(data => { const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }; res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' }); res.end(data); }).catch(() => { res.writeHead(404); res.end('Not found'); });
} });
app.listen(port, publicOrigin ? '0.0.0.0' : '127.0.0.1', () => {
  const base = publicOrigin || `http://127.0.0.1:${port}`;
  console.log(`${eventMode ? 'Event' : pilotMode ? 'Pilot' : 'Demo'}: ${base}/`);
  const localSecret = configuredSecret ? '' : ` (host login secret: ${secret})`;
  console.log(`Facilitator: ${base}/?host=1${localSecret}`);
});
