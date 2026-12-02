import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { CodeFiles } from '../shared/event.ts';
import { scoreRoundOne } from './scoring.ts';

const starter = '<!-- Synthetic exercise: change the message to say Hello, detectives! -->\n<h1>Hello, detective!</h1>';
const token = () => randomBytes(32).toString('hex');
const validString = (value: unknown, max: number) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const equal = (a: string, b: string) => { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

type Pilot = { title: string; brief: string; starter: CodeFiles; opensAt: Date; locksAt: Date; clock: () => Date; grade?: (files: CodeFiles) => Promise<number> };
type Options = { dbPath: string; hostSecret: string; pilot?: Pilot; fallback?: (req: IncomingMessage, res: ServerResponse, path: string) => void };
export function createApp(options: Options) {
  if (!options.hostSecret) throw new Error('Host secret is required');
  mkdirSync(dirname(options.dbPath), { recursive: true });
  const db = new DatabaseSync(options.dbPath);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS teams (id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, label TEXT NOT NULL, tier INTEGER NOT NULL, started INTEGER NOT NULL DEFAULT 0, driver_id TEXT, draft TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS participants (id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id), name TEXT NOT NULL, email TEXT NOT NULL, ready INTEGER NOT NULL DEFAULT 0, session TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS submissions (id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id), round_id TEXT NOT NULL, request_id TEXT NOT NULL, report TEXT NOT NULL, code TEXT NOT NULL, submitted_at TEXT NOT NULL, UNIQUE(team_id, request_id));
    CREATE TABLE IF NOT EXISTS hosts (session TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS pilot_drafts (team_id TEXT PRIMARY KEY REFERENCES teams(id), files TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pilot_grades (submission_id TEXT PRIMARY KEY REFERENCES submissions(id), files TEXT NOT NULL, status TEXT NOT NULL, correct INTEGER, accuracy REAL, speed REAL, score REAL);`);
  db.prepare('INSERT OR IGNORE INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)').run('demo', 'TECHSTART-DEMO', 'Demo team', 2, starter);
  const one = (sql: string, ...args: any[]): any => db.prepare(sql).get(...args);
  const all = (sql: string, ...args: any[]): any[] => db.prepare(sql).all(...args);
  const run = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);
  const attempts = new Map<string, number[]>();
  const send = (res: ServerResponse, status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(data)); };
  const cookie = (req: IncomingMessage, name: string) => req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
  const participant = (req: IncomingMessage) => one('SELECT * FROM participants WHERE session = ?', cookie(req, 'dd_session'));
  const host = (req: IncomingMessage) => Boolean(one('SELECT session FROM hosts WHERE session = ?', cookie(req, 'dd_host'))) || equal((req.headers.authorization ?? '').replace(/^Bearer /, ''), options.hostSecret);
  const member = (p: any) => ({ id: p.id, name: p.name, ready: Boolean(p.ready) });
  const project = (s: any) => { if (!s) return null; const result = options.pilot && one('SELECT status, correct, accuracy, speed, score FROM pilot_grades WHERE submission_id = ?', s.id); return { id: s.id, submittedAt: s.submitted_at, status: result?.status ?? 'pending', ...(result?.status === 'graded' ? { correct: result.correct, accuracy: result.accuracy, speed: result.speed, score: result.score } : {}) }; };
  const latest = (teamId: string) => project(one('SELECT id, submitted_at FROM submissions WHERE team_id = ? AND round_id = ? ORDER BY rowid DESC LIMIT 1', teamId, 'r1'));
  const validFiles = (files: any): files is CodeFiles => files && typeof files === 'object' && ['html', 'css', 'js'].every(key => typeof files[key] === 'string' && files[key].length <= 100000);
  let closed = false;
  const grade = (id: string) => {
    const pilot = options.pilot; if (!pilot?.grade || closed) return;
    const row = one('SELECT g.files, s.submitted_at FROM pilot_grades g JOIN submissions s ON s.id = g.submission_id WHERE s.id = ?', id);
    const runGrade = pilot.grade;
    Promise.resolve().then(() => { if (closed) return null; return runGrade(JSON.parse(row.files)); }).then(correct => {
      if (correct === null || closed) return;
      const result = scoreRoundOne(correct, pilot.opensAt, new Date(row.submitted_at));
      if (!closed) run('UPDATE pilot_grades SET status = ?, correct = ?, accuracy = ?, speed = ?, score = ? WHERE submission_id = ?', 'graded', correct, result.accuracy, result.speed, result.score, id);
    }).catch(() => { if (!closed) run('UPDATE pilot_grades SET status = ? WHERE submission_id = ?', 'failed', id); });
  };
  if (options.pilot?.grade) for (const row of all("SELECT submission_id FROM pilot_grades WHERE status = 'pending'")) grade(row.submission_id);
  const state = (p: any) => { const t = one('SELECT * FROM teams WHERE id = ?', p.team_id); const pilot = t.tier === 2 ? options.pilot : undefined; const saved = pilot && one('SELECT files FROM pilot_drafts WHERE team_id = ?', t.id); const now = pilot ? pilot.clock() : new Date(); return { demo: true, exercise: pilot ? pilot.title : 'Synthetic practice exercise — submissions are recorded and pending; no live grading.', team: { label: t.label, tier: t.tier, started: Boolean(t.started) }, me: member(p), members: all('SELECT id, name, ready FROM participants WHERE team_id = ? ORDER BY rowid', t.id).map(member), driverId: t.driver_id, draft: { version: t.version, code: t.draft, ...(pilot ? { files: saved ? JSON.parse(saved.files) : pilot.starter } : {}) }, round: { id: 'r1', open: pilot ? now >= pilot.opensAt && now < pilot.locksAt : true, ...(pilot ? { status: now < pilot.opensAt ? 'before-open' : now >= pilot.locksAt ? 'locked' : 'open', opensAt: pilot.opensAt.toISOString(), locksAt: pilot.locksAt.toISOString(), title: pilot.title, brief: pilot.brief, starter: pilot.starter } : {}) }, latestSubmission: latest(t.id) }; };
  const app = createServer(async (req, res) => {
    const hostHeader = req.headers.host ?? '';
    if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(hostHeader)) return send(res, 403, { error: 'Loopback host required' });
    const requestUrl = URL.parse(req.url ?? '/', 'http://localhost');
    if (!requestUrl) return send(res, 400, { error: 'Invalid request URL' });
    const path = requestUrl.pathname;
    if (!path.startsWith('/api/')) { if (options.fallback) return options.fallback(req, res, path); return send(res, 404, { error: 'Not found' }); }
    if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    if (req.method === 'POST') {
      const origin = req.headers.origin;
      if (!origin || origin !== `http://${req.headers.host}` || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) return send(res, 403, { error: 'Invalid origin or content type' });
    }
    let body: any = {};
    if (req.method === 'POST') {
      let raw = ''; try { for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 131072) return send(res, 413, { error: 'Request too large' }); } body = JSON.parse(raw); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); } catch { return send(res, 400, { error: 'Invalid JSON' }); }
    }
    if (path === '/api/join' && req.method === 'POST') {
      const ip = req.socket.remoteAddress ?? ''; const now = Date.now(); const recent = (attempts.get(ip) ?? []).filter(t => now - t < 60000); recent.push(now); attempts.set(ip, recent);
      if (recent.length > 60) return send(res, 429, { error: 'Too many attempts' });
      if (!validString(body.code, 100) || !validString(body.name, 80) || !validString(body.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) return send(res, 400, { error: 'Invalid join details' });
      const existing = participant(req); if (existing) return send(res, 200, state(existing));
      const id = randomUUID(), session = token();
      db.exec('BEGIN IMMEDIATE');
      try {
        const team = one('SELECT * FROM teams WHERE code = ?', body.code.trim());
        if (!team) { db.exec('ROLLBACK'); return send(res, 404, { error: 'Team not found' }); }
        if (one('SELECT COUNT(*) AS n FROM participants WHERE team_id = ?', team.id).n >= 8) { db.exec('ROLLBACK'); return send(res, 409, { error: 'Team is full' }); }
        run('INSERT INTO participants (id, team_id, name, email, session) VALUES (?, ?, ?, ?, ?)', id, team.id, body.name.trim(), body.email.trim(), session);
        if (!team.driver_id) run('UPDATE teams SET driver_id = ? WHERE id = ?', id, team.id);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      res.setHeader('Set-Cookie', `dd_session=${session}; HttpOnly; SameSite=Strict; Path=/`); return send(res, 200, state(one('SELECT * FROM participants WHERE id = ?', id)));
    }
    if (path === '/api/host/login' && req.method === 'POST') { const key = `host:${req.socket.remoteAddress ?? ''}`; const now = Date.now(); const recent = (attempts.get(key) ?? []).filter(t => now - t < 60000); recent.push(now); attempts.set(key, recent); if (recent.length > 10) return send(res, 429, { error: 'Too many attempts' }); if (!validString(body.secret, 256) || !equal(body.secret, options.hostSecret)) return send(res, 401, { error: 'Unauthorized' }); const session = token(); run('INSERT INTO hosts VALUES (?)', session); res.setHeader('Set-Cookie', `dd_host=${session}; HttpOnly; SameSite=Strict; Path=/`); return send(res, 200, { ok: true }); }
    if (path.startsWith('/api/host')) {
      if (!host(req)) return send(res, 401, { error: 'Unauthorized' });
      if (path === '/api/host/teams' && req.method === 'POST') {
        if (!validString(body.label, 80) || body.tier !== 2) return send(res, 400, { error: 'Invalid team details' });
        const id = randomUUID(), code = randomBytes(12).toString('hex');
        run('INSERT INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)', id, code, body.label.trim(), 2, starter);
        return send(res, 200, { id, code });
      }
      if (path === '/api/host/projection' && req.method === 'GET') return send(res, 200, { teams: all('SELECT id, label, tier FROM teams').map(t => { const submission = latest(t.id); return { label: t.label, tier: t.tier, result: submission ? { status: submission.status, ...(submission.status === 'graded' ? { score: submission.score } : {}) } : null }; }) });
      if (path === '/api/host/code' && req.method === 'POST') {
        if (!validString(body.teamId, 100) || !one('SELECT id FROM teams WHERE id = ?', body.teamId)) return send(res, 400, { error: 'Invalid team' });
        const code = randomBytes(12).toString('hex'); run('UPDATE teams SET code = ? WHERE id = ?', code, body.teamId); return send(res, 200, { code });
      }
      if ((path === '/api/host/seat' || path === '/api/host/driver') && req.method === 'POST') {
        if (!validString(body.teamId, 100) || !validString(body.participantId, 100) || !one('SELECT id FROM participants WHERE id = ? AND team_id = ?', body.participantId, body.teamId)) return send(res, 400, { error: 'Invalid teammate' });
        db.exec('BEGIN IMMEDIATE');
        try {
          if (path === '/api/host/driver') run('UPDATE teams SET driver_id = ? WHERE id = ?', body.participantId, body.teamId);
          else {
            run('DELETE FROM participants WHERE id = ? AND team_id = ?', body.participantId, body.teamId);
            run('UPDATE teams SET driver_id = (SELECT id FROM participants WHERE team_id = ? ORDER BY rowid LIMIT 1) WHERE id = ? AND driver_id = ?', body.teamId, body.teamId, body.participantId);
          }
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        return send(res, 200, { ok: true });
      }
      if (path === '/api/host' && req.method === 'GET') return send(res, 200, { demo: true, teams: all('SELECT id, label, tier, started, driver_id FROM teams').map(t => ({ id: t.id, label: t.label, tier: t.tier, started: Boolean(t.started), driverId: t.driver_id, members: all('SELECT id, name, ready FROM participants WHERE team_id = ?', t.id).map(member), latestSubmission: latest(t.id) })) });
      if (path === '/api/host/start' && req.method === 'POST') { const id = body.teamId ?? 'demo'; if (!validString(id, 100) || !one('SELECT id FROM teams WHERE id = ?', id)) return send(res, 400, { error: 'Invalid team' }); if (one('SELECT COUNT(*) AS n FROM participants WHERE team_id = ? AND ready = 1', id).n < 3) return send(res, 409, { error: 'Three ready members required' }); run('UPDATE teams SET started = 1 WHERE id = ?', id); return send(res, 200, { ok: true }); }
      if (path === '/api/host/retry' && req.method === 'POST') { if (!validString(body.submissionId, 100)) return send(res, 400, { error: 'Invalid submission' }); const row = one('SELECT status FROM pilot_grades WHERE submission_id = ?', body.submissionId); if (!options.pilot?.grade || row?.status !== 'failed') return send(res, 409, { error: 'Submission cannot be retried' }); run('UPDATE pilot_grades SET status = ? WHERE submission_id = ?', 'pending', body.submissionId); grade(body.submissionId); return send(res, 200, { ok: true }); }
      return send(res, 404, { error: 'Not found' });
    }
    const p = participant(req); if (!p) return send(res, 401, { error: 'Join first' });
    const t = one('SELECT * FROM teams WHERE id = ?', p.team_id);
    if (path === '/api/state' && req.method === 'GET') return send(res, 200, state(p));
    if (path === '/api/ready' && req.method === 'POST') { if (typeof body.ready !== 'boolean') return send(res, 400, { error: 'Invalid ready state' }); run('UPDATE participants SET ready = ? WHERE id = ?', Number(body.ready), p.id); return send(res, 200, state(one('SELECT * FROM participants WHERE id = ?', p.id))); }
    if (path === '/api/driver' && req.method === 'POST') { if (t.driver_id !== p.id) return send(res, 403, { error: 'Only the driver can transfer control' }); if (!validString(body.participantId, 100) || !one('SELECT id FROM participants WHERE id = ? AND team_id = ?', body.participantId, t.id)) return send(res, 400, { error: 'Invalid teammate' }); run('UPDATE teams SET driver_id = ? WHERE id = ?', body.participantId, t.id); return send(res, 200, state(p)); }
    if (path === '/api/draft' && req.method === 'POST') { if (!t.started) return send(res, 409, { error: 'Team has not started' }); if (t.driver_id !== p.id) return send(res, 403, { error: 'Only the driver can save' }); const pilot = options.pilot && t.tier === 2; if (!Number.isSafeInteger(body.expectedVersion) || (pilot ? !validFiles(body.files) : typeof body.code !== 'string' || body.code.length > 100000)) return send(res, 400, { error: 'Invalid draft' }); if (t.version !== body.expectedVersion) return send(res, 409, { error: 'Stale draft', state: state(p) }); if (pilot) { run('INSERT INTO pilot_drafts VALUES (?, ?) ON CONFLICT(team_id) DO UPDATE SET files = excluded.files', t.id, JSON.stringify(body.files)); run('UPDATE teams SET version = version + 1 WHERE id = ?', t.id); } else run('UPDATE teams SET draft = ?, version = version + 1 WHERE id = ?', body.code, t.id); return send(res, 200, state(p)); }
    if (path === '/api/submit' && req.method === 'POST') {
      if (!t.started) return send(res, 409, { error: 'Team has not started' });
      const pilot = t.tier === 2 ? options.pilot : undefined;
      if (!validString(body.requestId, 100) || body.roundId !== 'r1' || (pilot ? !validFiles(body.files) : typeof body.code !== 'string' || body.code.length > 100000) || !body.report || !validString(body.report.cause, 2000) || !validString(body.report.fix, 2000) || !validString(body.report.prevention, 2000)) return send(res, 400, { error: 'Invalid submission' });
      const old = one('SELECT id, submitted_at FROM submissions WHERE team_id = ? AND request_id = ?', t.id, body.requestId); if (old) return send(res, 200, project(old));
      const now = pilot ? pilot.clock() : new Date(); if (pilot && (now < pilot.opensAt || now >= pilot.locksAt)) return send(res, 409, { error: 'Round is closed' });
      const id = randomUUID(), submittedAt = now.toISOString();
      db.exec('BEGIN'); try { run('INSERT INTO submissions VALUES (?, ?, ?, ?, ?, ?, ?)', id, t.id, 'r1', body.requestId, JSON.stringify(body.report), pilot ? '' : body.code, submittedAt); if (pilot) run('INSERT INTO pilot_grades (submission_id, files, status) VALUES (?, ?, ?)', id, JSON.stringify(body.files), 'pending'); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; }
      if (pilot) grade(id); return send(res, 200, { id, submittedAt, status: 'pending' });
    }
    return send(res, 404, { error: 'Not found' });
  });
  return { listen: app.listen.bind(app), close: () => { closed = true; db.close(); } };
}
