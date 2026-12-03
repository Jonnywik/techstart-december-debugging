import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { CodeFiles, LeaderboardEntry, Participant } from '../shared/event.ts';
import { isLobbyReaction, LOBBY_AVATARS, NICKNAME_LIMIT, REACTION_DURATION, type LobbyAvatar } from '../shared/lobby.ts';
import { roundPoints, scoreRound, scoreRoundOne } from './scoring.ts';
import { ROUNDS, type RoundId, type Tier, type scheduleFrom } from '../shared/rounds.ts';
import type { LoadedRound } from './runner/index.ts';

const starter = '<!-- Synthetic exercise: change the message to say Hello, detectives! -->\n<h1>Hello, detective!</h1>';
const token = () => randomBytes(32).toString('hex');
const validString = (value: unknown, max: number) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const equal = (a: string, b: string) => { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

type Pilot = { title: string; brief: string; starter: CodeFiles; opensAt: Date; locksAt: Date; clock: () => Date; grade?: (files: CodeFiles) => Promise<number> };
type Event = { schedule: ReturnType<typeof scheduleFrom>; packs: Record<Tier, Record<RoundId, LoadedRound>>; clock: () => Date };
type Options = { event?: Event; dbPath: string; hostSecret: string; publicOrigin?: string; pilot?: Pilot; fallback?: (req: IncomingMessage, res: ServerResponse, path: string) => void };
export function createApp(options: Options) {
  if (!options.hostSecret) throw new Error('Host secret is required');
  if (options.publicOrigin) {
    const origin = URL.parse(options.publicOrigin);
    if (!options.event || options.pilot || !origin || origin.protocol !== 'https:' || origin.origin !== options.publicOrigin || origin.username || origin.password) throw new Error('Public origin must be a canonical HTTPS origin in event mode');
  }
  mkdirSync(dirname(options.dbPath), { recursive: true });
  const db = new DatabaseSync(options.dbPath);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS teams (id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, label TEXT NOT NULL, tier INTEGER NOT NULL, started INTEGER NOT NULL DEFAULT 0, driver_id TEXT, draft TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS participants (id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id), name TEXT NOT NULL, email TEXT NOT NULL, ready INTEGER NOT NULL DEFAULT 0, session TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS lobby_profiles (participant_id TEXT PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE, nickname TEXT, avatar TEXT, reaction TEXT, reacted_at INTEGER);
    CREATE TABLE IF NOT EXISTS submissions (id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id), round_id TEXT NOT NULL, request_id TEXT NOT NULL, report TEXT NOT NULL, code TEXT NOT NULL, submitted_at TEXT NOT NULL, UNIQUE(team_id, request_id));
    CREATE TABLE IF NOT EXISTS hosts (session TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS pilot_drafts (team_id TEXT PRIMARY KEY REFERENCES teams(id), files TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_drafts (team_id TEXT NOT NULL, round_id TEXT NOT NULL, version INTEGER NOT NULL, files TEXT NOT NULL, PRIMARY KEY(team_id, round_id));
    CREATE TABLE IF NOT EXISTS event_submissions (id TEXT PRIMARY KEY, team_id TEXT NOT NULL, round_id TEXT NOT NULL, request_id TEXT NOT NULL, report TEXT NOT NULL, snapshot TEXT NOT NULL, submitted_at TEXT NOT NULL, status TEXT NOT NULL, correct INTEGER, accuracy REAL, speed REAL, score REAL, UNIQUE(team_id, round_id, request_id));
    CREATE TABLE IF NOT EXISTS event_clues (team_id TEXT NOT NULL, round_id TEXT NOT NULL, criterion_id TEXT NOT NULL, PRIMARY KEY(team_id, round_id, criterion_id));
    CREATE TABLE IF NOT EXISTS event_fallbacks (submission_id TEXT PRIMARY KEY REFERENCES event_submissions(id), intake_at TEXT NOT NULL, verified INTEGER NOT NULL, reason TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_penalties (id TEXT PRIMARY KEY, team_id TEXT NOT NULL, round_id TEXT NOT NULL, amount REAL NOT NULL, reason TEXT NOT NULL, recorded_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pilot_grades (submission_id TEXT PRIMARY KEY REFERENCES submissions(id), files TEXT NOT NULL, status TEXT NOT NULL, correct INTEGER, accuracy REAL, speed REAL, score REAL);`);
  if (!options.event) db.prepare('INSERT OR IGNORE INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)').run('demo', 'TECHSTART-DEMO', 'Demo team', 2, starter);
  const one = (sql: string, ...args: any[]): any => db.prepare(sql).get(...args);
  const all = (sql: string, ...args: any[]): any[] => db.prepare(sql).all(...args);
  const run = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);
  const attempts = new Map<string, number[]>();
  const send = (res: ServerResponse, status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(data)); };
  const cookie = (req: IncomingMessage, name: string) => req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
  const participant = (req: IncomingMessage) => one("SELECT * FROM participants WHERE session = ? AND (? = 0 OR team_id != 'demo')", cookie(req, 'dd_session'), Number(Boolean(options.event)));
  const host = (req: IncomingMessage) => Boolean(one('SELECT session FROM hosts WHERE session = ?', cookie(req, 'dd_host'))) || equal((req.headers.authorization ?? '').replace(/^Bearer /, ''), options.hostSecret);
  const member = (p: any) => ({ id: p.id, name: p.name, ready: Boolean(p.ready) });
  const project = (s: any) => { if (!s) return null; const result = options.pilot && one('SELECT status, correct, accuracy, speed, score FROM pilot_grades WHERE submission_id = ?', s.id); return { id: s.id, submittedAt: s.submitted_at, status: result?.status ?? 'pending', ...(result?.status === 'graded' ? { correct: result.correct, accuracy: result.accuracy, speed: result.speed, score: result.score } : {}) }; };
  const selected = (teamId: string, roundId: string) => one(`SELECT s.*, f.verified, f.reason, f.intake_at FROM event_submissions s LEFT JOIN event_fallbacks f ON f.submission_id = s.id WHERE s.team_id = ? AND s.round_id = ? ORDER BY CASE WHEN f.verified = 0 THEN 0 ELSE 1 END DESC, s.submitted_at DESC, s.rowid DESC LIMIT 1`, teamId, roundId);
  const selectionReason = (row?: { verified?: number }) => {
    if (!row) return 'No eligible submission';
    return row.verified === 0 ? 'Staff eligible without verified time; no timed attempt exists' : 'Latest eligible receipt time';
  };
  const penalty = (teamId: string, roundId: string) => one('SELECT COALESCE(SUM(amount), 0) AS amount FROM event_penalties WHERE team_id = ? AND round_id = ?', teamId, roundId).amount as number;
  const eventProject = (s: any) => s ? { id: s.id, submittedAt: s.submitted_at, status: s.status, ...(s.status === 'graded' ? { correct: s.correct, accuracy: s.accuracy, speed: s.speed, score: roundPoints(Math.max(0, s.score - penalty(s.team_id, s.round_id))) } : {}) } : null;
  const latest = (teamId: string, roundId = 'r1') => options.event ? eventProject(selected(teamId, roundId)) : project(one('SELECT id, submitted_at FROM submissions WHERE team_id = ? AND round_id = ? ORDER BY rowid DESC LIMIT 1', teamId, 'r1'));
  const roundProgress = (teamId: string) => {
    const submitted = new Set(all('SELECT DISTINCT round_id FROM event_submissions WHERE team_id = ?', teamId).map(row => row.round_id));
    const activeRoundId = ROUNDS.find(round => !submitted.has(round.id))?.id ?? null;
    return { activeRoundId, canAccess: (id: RoundId) => id === activeRoundId || submitted.has(id) };
  };
  const eventGrade = (id: string) => {
    const event = options.event; if (!event || closed) return;
    const row = one('SELECT s.*, t.tier FROM event_submissions s JOIN teams t ON t.id = s.team_id WHERE s.id = ?', id);
    const pack = event.packs[row.tier as Tier][row.round_id as RoundId];
    Promise.resolve().then(() => pack.public.mode === 'identify' ? new Set((JSON.parse(row.snapshot) as { targetId: string; symptom: string }[]).map(x => pack.private.match(x.targetId, x.symptom)?.id).filter(Boolean)).size : pack.private.grade(JSON.parse(row.snapshot))).then(correct => {
      if (closed) return;
      const opensAt = event.schedule.rounds.find(r => r.id === row.round_id)!.opensAt;
      const result = scoreRound(row.round_id, correct, opensAt, new Date(row.submitted_at));
      if (one('SELECT verified FROM event_fallbacks WHERE submission_id = ?', id)?.verified === 0) { result.speed = 0; result.score = result.accuracy; }
      run('UPDATE event_submissions SET status = ?, correct = ?, accuracy = ?, speed = ?, score = ? WHERE id = ?', 'graded', correct, result.accuracy, result.speed, result.score, id);
    }).catch(() => { if (!closed) run('UPDATE event_submissions SET status = ? WHERE id = ?', 'failed', id); });
  };
  const validFiles = (files: any): files is CodeFiles => files && typeof files === 'object' && ['html', 'css', 'js'].every(key => typeof files[key] === 'string' && files[key].length <= 100000);
  const validEventSubmission = (body: any, pack: LoadedRound) => {
    const identify = pack.public.mode === 'identify';
    return validString(body.requestId, 100) && body.report && (identify ? ['location', 'symptom', 'expected', 'actual'] : ['cause', 'fix', 'prevention']).every(k => validString(body.report[k], 2000)) && (identify ? Array.isArray(body.findings) && body.findings.length <= pack.public.bugCount && body.findings.every((x: any) => x && validString(x.targetId, 200) && validString(x.symptom, 500)) : validFiles(body.files));
  };
  const eventOverview = (tier?: number) => all("SELECT id, label, tier FROM teams WHERE id != 'demo' AND (? IS NULL OR tier = ?)", tier ?? null, tier ?? null).map(t => {
    const rounds = ROUNDS.map(r => { const row = selected(t.id, r.id); return { id: r.id, selected: eventProject(row), selectionReason: selectionReason(row), penalty: penalty(t.id, r.id) }; });
    const completed = rounds.slice(0, 4).filter(r => r.selected).length;
    return { ...t, rounds, completed, total: roundPoints(rounds.reduce((sum, r) => sum + (r.selected?.score ?? 0), 0)), accuracy: roundPoints(rounds.reduce((sum, r) => sum + (r.selected?.accuracy ?? 0), 0)) };
  });
  const eventLeaderboard = (tier?: number): LeaderboardEntry[] => {
    const teams = eventOverview(tier).sort((a, b) => a.tier - b.tier || b.total - a.total || b.accuracy - a.accuracy);
    const avatars = new Map<string, LobbyAvatar>();
    if (tier !== undefined) {
      for (const row of all('SELECT t.id, p.avatar FROM teams t JOIN lobby_profiles p ON p.participant_id = t.driver_id WHERE t.tier = ?', tier)) {
        if (LOBBY_AVATARS.includes(row.avatar)) avatars.set(row.id, row.avatar);
      }
    }
    let previous: typeof teams[number] | undefined;
    let rank = 0;
    let index = 0;
    return teams.map(team => {
      index = previous?.tier === team.tier ? index + 1 : 1;
      if (!previous || previous.tier !== team.tier || previous.total !== team.total || previous.accuracy !== team.accuracy) rank = index;
      previous = team;
      return { label: team.label, tier: team.tier, rank, score: team.total, completed: team.completed,
        ...(tier === undefined ? {} : { driverAvatar: avatars.get(team.id) ?? 'debugger' as const }) };
    });
  };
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
  if (options.event) for (const row of all("SELECT id FROM event_submissions WHERE status = 'pending' AND team_id != 'demo'")) eventGrade(row.id);
  if (options.pilot?.grade) for (const row of all("SELECT submission_id FROM pilot_grades WHERE status = 'pending'")) grade(row.submission_id);
  const state = (p: any, requestedRound?: RoundId): any => {
    const t = one('SELECT * FROM teams WHERE id = ?', p.team_id);
    const cutoff = Date.now() - REACTION_DURATION;
    const members = all(`SELECT p.id, p.name, p.ready, l.nickname, l.avatar, l.reaction, l.reacted_at
      FROM participants p LEFT JOIN lobby_profiles l ON l.participant_id = p.id WHERE p.team_id = ? ORDER BY p.rowid`, t.id)
      .map((row): Participant => ({
        ...member(row),
        name: row.nickname ?? row.name,
        nickname: row.nickname ?? undefined,
        avatar: row.avatar ?? undefined,
        reaction: !t.started && row.reacted_at > cutoff && isLobbyReaction(row.reaction) ? row.reaction : undefined,
      }));
    const me = members.find(entry => entry.id === p.id) ?? member(p);
    if (options.event) {
    const event = options.event; const now = event.clock();
    const { activeRoundId, canAccess } = roundProgress(t.id);
    const roundId = requestedRound ?? activeRoundId ?? ROUNDS[ROUNDS.length - 1].id;
    const rounds = event.schedule.rounds.map(r => {
      const pack = event.packs[t.tier as Tier][r.id];
      const status = !canAccess(r.id) ? 'progress-locked' : now < r.opensAt ? 'before-open' : now >= event.schedule.locksAt ? 'locked' : 'open';
      return { id: r.id, title: pack.public.app, mode: pack.public.mode, bugCount: pack.public.bugCount, opensAt: r.opensAt.toISOString(), status, latestSubmission: latest(t.id, r.id) };
    });
    const summary = rounds.find(r => r.id === roundId)!; const pack = event.packs[t.tier as Tier][roundId];
    const opened = summary.status === 'open' || summary.status === 'locked';
    const saved = opened && one('SELECT * FROM event_drafts WHERE team_id = ? AND round_id = ?', t.id, roundId);
    const unlocked = opened ? all('SELECT criterion_id FROM event_clues WHERE team_id = ? AND round_id = ?', t.id, roundId).map(x => { const c = pack.private.criteria.find(c => c.id === x.criterion_id)!; return { targetId: c.targetId, symptom: c.symptom, clue: c.clue }; }) : [];
    return { demo: false, exercise: pack.public.app, serverTime: now.toISOString(), activeRoundId, team: { label: t.label, tier: t.tier, started: Boolean(t.started) }, me, members, driverId: t.driver_id, draft: { version: saved?.version ?? 0, code: '', ...(opened ? { files: saved ? JSON.parse(saved.files) : pack.public.starter } : {}) }, round: { ...summary, open: summary.status === 'open', locksAt: event.schedule.locksAt.toISOString(), ...(opened ? { brief: pack.public.brief, starter: pack.public.starter, targets: pack.public.targets, symptoms: pack.public.symptoms } : {}), unlockedClues: unlocked }, rounds, latestSubmission: summary.latestSubmission };
  } const pilot = t.tier === 2 ? options.pilot : undefined; const saved = pilot && one('SELECT files FROM pilot_drafts WHERE team_id = ?', t.id); const now = pilot ? pilot.clock() : new Date(); return { demo: true, exercise: pilot ? pilot.title : 'Synthetic practice exercise — submissions are recorded and pending; no live grading.', team: { label: t.label, tier: t.tier, started: Boolean(t.started) }, me, members, driverId: t.driver_id, draft: { version: t.version, code: t.draft, ...(pilot ? { files: saved ? JSON.parse(saved.files) : pilot.starter } : {}) }, round: { id: 'r1', open: pilot ? now >= pilot.opensAt && now < pilot.locksAt : true, ...(pilot ? { status: now < pilot.opensAt ? 'before-open' : now >= pilot.locksAt ? 'locked' : 'open', opensAt: pilot.opensAt.toISOString(), locksAt: pilot.locksAt.toISOString(), title: pilot.title, brief: pilot.brief, starter: pilot.starter } : {}) }, latestSubmission: latest(t.id) }; };
  const app = createServer(async (req, res) => {
    const hostHeader = req.headers.host ?? '';
    if (options.publicOrigin ? hostHeader !== new URL(options.publicOrigin).host : !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(hostHeader)) return send(res, 403, { error: 'Invalid host' });
    const requestUrl = URL.parse(req.url ?? '/', 'http://localhost');
    if (!requestUrl) return send(res, 400, { error: 'Invalid request URL' });
    const path = requestUrl.pathname;
    if (!path.startsWith('/api/')) { if (options.fallback) return options.fallback(req, res, path); return send(res, 404, { error: 'Not found' }); }
    if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    if (req.method === 'POST') {
      const origin = req.headers.origin;
      if (!origin || origin !== (options.publicOrigin ?? `http://${req.headers.host}`) || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) return send(res, 403, { error: 'Invalid origin or content type' });
    }
    let body: any = {};
    if (req.method === 'POST') {
      let raw = ''; try { for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 131072) return send(res, 413, { error: 'Request too large' }); } body = JSON.parse(raw); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); } catch { return send(res, 400, { error: 'Invalid JSON' }); }
    }
    if (path === '/api/join' && req.method === 'POST') {
      const ip = req.socket.remoteAddress ?? ''; const now = Date.now(); const recent = (attempts.get(ip) ?? []).filter(t => now - t < 60000);
      if (recent.length >= 60) return send(res, 429, { error: 'Too many attempts' });
      const failed = (status: number, error: string) => { recent.push(now); attempts.set(ip, recent); return send(res, status, { error }); };
      if (!validString(body.code, 100) || !validString(body.name, 80) || !validString(body.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) return failed(400, 'Invalid join details');
      const existing = participant(req); if (existing) return send(res, 200, state(existing));
      const id = randomUUID(), session = token();
      db.exec('BEGIN IMMEDIATE');
      try {
        const team = one('SELECT * FROM teams WHERE code = ?', body.code.trim());
        if (!team || (options.event && team.id === 'demo')) { db.exec('ROLLBACK'); return failed(404, 'Team not found'); }
        if (one('SELECT COUNT(*) AS n FROM participants WHERE team_id = ?', team.id).n >= 8) { db.exec('ROLLBACK'); return failed(409, 'Team is full'); }
        run('INSERT INTO participants (id, team_id, name, email, session) VALUES (?, ?, ?, ?, ?)', id, team.id, body.name.trim(), body.email.trim(), session);
        if (!team.driver_id) run('UPDATE teams SET driver_id = ? WHERE id = ?', id, team.id);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      res.setHeader('Set-Cookie', `dd_session=${session}; HttpOnly; SameSite=Strict; Path=/${options.publicOrigin ? '; Secure' : ''}`); return send(res, 200, state(one('SELECT * FROM participants WHERE id = ?', id)));
    }
    if (path === '/api/host/login' && req.method === 'POST') { const key = `host:${req.socket.remoteAddress ?? ''}`; const now = Date.now(); const recent = (attempts.get(key) ?? []).filter(t => now - t < 60000); recent.push(now); attempts.set(key, recent); if (recent.length > 10) return send(res, 429, { error: 'Too many attempts' }); if (!validString(body.secret, 256) || !equal(body.secret, options.hostSecret)) return send(res, 401, { error: 'Unauthorized' }); const session = token(); run('INSERT INTO hosts VALUES (?)', session); res.setHeader('Set-Cookie', `dd_host=${session}; HttpOnly; SameSite=Strict; Path=/${options.publicOrigin ? '; Secure' : ''}`); return send(res, 200, { ok: true }); }
    if (path.startsWith('/api/host')) {
      if (!host(req)) return send(res, 401, { error: 'Unauthorized' });
      if (options.event && (body.teamId === 'demo' || (path === '/api/host/start' && body.teamId == null))) return send(res, 400, { error: 'Invalid team' });
      if (path === '/api/host/teams' && req.method === 'POST') {
        if (!validString(body.label, 80) || (options.event ? ![1, 2, 3].includes(body.tier) : body.tier !== 2)) return send(res, 400, { error: 'Invalid team details' });
        const id = randomUUID(), code = randomBytes(12).toString('hex');
        run('INSERT INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)', id, code, body.label.trim(), body.tier, starter);
        return send(res, 200, { id, code });
      }
      if (options.event && path === '/api/host/fallback' && req.method === 'POST') {
        if (!validString(body.teamId, 100)) return send(res, 400, { error: 'Invalid team' });
        const team = one('SELECT * FROM teams WHERE id = ?', body.teamId); const round = options.event.schedule.rounds.find(r => r.id === body.roundId);
        if (!team || !round || typeof body.verified !== 'boolean' || !validString(body.reason, 2000) || (!body.verified && body.eligible !== true) || !validEventSubmission(body, options.event.packs[team.tier as Tier][round.id])) return send(res, 400, { error: 'Invalid fallback intake' });
        const old = one('SELECT * FROM event_submissions WHERE team_id = ? AND round_id = ? AND request_id = ?', team.id, round.id, body.requestId);
        if (old) { const chosen = selected(team.id, round.id); return send(res, 200, { ...eventProject(old), selectedId: chosen?.id, selectionReason: selectionReason(chosen) }); }
        const now = options.event.clock(); const receipt = body.verified && typeof body.receivedAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(body.receivedAt) ? new Date(body.receivedAt) : null;
        if (now < round.opensAt) return send(res, 409, { error: 'Round has not opened' });
        if (body.verified && (!receipt || !Number.isFinite(receipt.getTime()) || receipt < round.opensAt || receipt >= options.event.schedule.locksAt || receipt > now)) return send(res, 409, { error: 'Receipt outside eligible window' });
        const id = randomUUID(), submittedAt = (receipt || now).toISOString(); const pack = options.event.packs[team.tier as Tier][round.id];
        db.exec('BEGIN'); try {
          run('INSERT INTO event_submissions (id, team_id, round_id, request_id, report, snapshot, submitted_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, team.id, round.id, body.requestId, JSON.stringify(body.report), JSON.stringify(pack.public.mode === 'identify' ? body.findings : body.files), submittedAt, 'pending');
          run('INSERT INTO event_fallbacks VALUES (?, ?, ?, ?)', id, now.toISOString(), Number(body.verified), body.reason.trim()); db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        eventGrade(id); const chosen = selected(team.id, round.id); return send(res, 200, { id, submittedAt, status: 'pending', selectedId: chosen.id, selectionReason: selectionReason(chosen) });
      }
      if (options.event && path === '/api/host/penalty' && req.method === 'POST') {
        if (!validString(body.teamId, 100) || !one('SELECT id FROM teams WHERE id = ?', body.teamId) || !ROUNDS.some(r => r.id === body.roundId) || typeof body.amount !== 'number' || !Number.isFinite(body.amount) || body.amount <= 0 || !validString(body.reason, 2000)) return send(res, 400, { error: 'Invalid penalty' });
        run('INSERT INTO event_penalties VALUES (?, ?, ?, ?, ?, ?)', randomUUID(), body.teamId, body.roundId, body.amount, body.reason.trim(), options.event.clock().toISOString()); return send(res, 200, { ok: true });
      }
      if (options.event && path === '/api/host/export' && req.method === 'GET') return send(res, 200, { teams: eventOverview().map(t => ({ ...t, attempts: all('SELECT s.id, s.round_id, s.request_id, s.submitted_at, s.status, f.intake_at, f.verified, f.reason FROM event_submissions s LEFT JOIN event_fallbacks f ON f.submission_id = s.id WHERE s.team_id = ? ORDER BY s.rowid', t.id), penalties: all('SELECT * FROM event_penalties WHERE team_id = ?', t.id) })) });
      if (path === '/api/host/projection' && req.method === 'GET') {
        if (options.event) return send(res, 200, { teams: eventLeaderboard() });
        return send(res, 200, { teams: all('SELECT id, label, tier FROM teams').map(t => { const submission = latest(t.id); return { label: t.label, tier: t.tier, result: submission ? { status: submission.status, ...(submission.status === 'graded' ? { score: submission.score } : {}) } : null }; }) });
      }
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
      if (path === '/api/host' && req.method === 'GET') {
        const overview = options.event ? eventOverview() : null;
        const byTeam = new Map(overview?.map(team => [team.id, team]));
        const teams = all("SELECT id, label, tier, started, driver_id FROM teams WHERE (? = 0 OR id != 'demo')", Number(Boolean(options.event))).map(t => ({
          id: t.id, label: t.label, tier: t.tier, started: Boolean(t.started), driverId: t.driver_id,
          members: all('SELECT id, name, ready FROM participants WHERE team_id = ?', t.id).map(member),
          latestSubmission: latest(t.id),
          ...(overview ? { rounds: byTeam.get(t.id)?.rounds } : {}),
        }));
        const completion = overview ? { teams: overview.length, completed: overview.filter(team => team.completed === 4).length } : undefined;
        return send(res, 200, { demo: !options.event, teams, ...(completion ? { completion } : {}) });
      }
      if (path === '/api/host/start' && req.method === 'POST') { const id = body.teamId ?? 'demo'; if (!validString(id, 100) || !one('SELECT id FROM teams WHERE id = ?', id)) return send(res, 400, { error: 'Invalid team' }); if (one('SELECT COUNT(*) AS n FROM participants WHERE team_id = ? AND ready = 1', id).n < 3) return send(res, 409, { error: 'Three ready members required' }); run('UPDATE teams SET started = 1 WHERE id = ?', id); return send(res, 200, { ok: true }); }
      if (path === '/api/host/retry' && req.method === 'POST') { if (!validString(body.submissionId, 100)) return send(res, 400, { error: 'Invalid submission' }); if (options.event) { const row = one("SELECT status FROM event_submissions WHERE id = ? AND team_id != 'demo'", body.submissionId); if (row?.status !== 'failed') return send(res, 409, { error: 'Submission cannot be retried' }); run('UPDATE event_submissions SET status = ? WHERE id = ?', 'pending', body.submissionId); eventGrade(body.submissionId); return send(res, 200, { ok: true }); } const row = one('SELECT status FROM pilot_grades WHERE submission_id = ?', body.submissionId); if (!options.pilot?.grade || row?.status !== 'failed') return send(res, 409, { error: 'Submission cannot be retried' }); run('UPDATE pilot_grades SET status = ? WHERE submission_id = ?', 'pending', body.submissionId); grade(body.submissionId); return send(res, 200, { ok: true }); }
      return send(res, 404, { error: 'Not found' });
    }
    const p = participant(req); if (!p) return send(res, 401, { error: 'Join first' });
    const t = one('SELECT * FROM teams WHERE id = ?', p.team_id);
    if (options.event && path === '/api/leaderboard' && req.method === 'GET') {
      if (!t.started) return send(res, 409, { error: 'Team has not started' });
      return send(res, 200, { teams: eventLeaderboard(t.tier) });
    }
    if (path === '/api/state' && req.method === 'GET') { const id = requestUrl.searchParams.get('roundId'); if (options.event && id !== null && !ROUNDS.some(r => r.id === id)) return send(res, 400, { error: 'Invalid round' }); return send(res, 200, state(p, (id ?? undefined) as RoundId | undefined)); }
    if (req.method === 'POST' && (path === '/api/lobby/profile' || path === '/api/lobby/reaction')) {
      if (t.started) return send(res, 409, { error: 'The pre-activity room is closed.' });
      if (path === '/api/lobby/profile') {
        const { nickname, avatar } = body;
        if (typeof nickname !== 'string' || nickname.length > NICKNAME_LIMIT || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(nickname) || !LOBBY_AVATARS.includes(avatar)) {
          return send(res, 400, { error: 'Choose a valid avatar and a nickname of up to 24 characters.' });
        }
        run(`INSERT INTO lobby_profiles (participant_id, nickname, avatar) VALUES (?, ?, ?)
          ON CONFLICT(participant_id) DO UPDATE SET nickname = excluded.nickname, avatar = excluded.avatar`, p.id, nickname.trim() || null, avatar);
      } else {
        const { reaction } = body;
        if (!isLobbyReaction(reaction)) return send(res, 400, { error: 'Choose a reaction from the list.' });
        run(`INSERT INTO lobby_profiles (participant_id, reaction, reacted_at) VALUES (?, ?, ?)
          ON CONFLICT(participant_id) DO UPDATE SET reaction = excluded.reaction, reacted_at = excluded.reacted_at`, p.id, reaction, Date.now());
      }
      return send(res, 200, state(p));
    }
    if (options.event && req.method === 'POST' && ['/api/draft', '/api/submit', '/api/clues'].includes(path)) {
      const event = options.event; const round = event.schedule.rounds.find(r => r.id === body.roundId);
      if (!round) return send(res, 400, { error: 'Invalid round' });
      const roundId = round.id; const pack = event.packs[t.tier as Tier][roundId]; const now = event.clock();
      if (!t.started) return send(res, 409, { error: 'Team has not started' });
      const lockReason = !roundProgress(t.id).canAccess(roundId) ? 'Finish the current problem set first'
        : now < round.opensAt || now >= event.schedule.locksAt ? 'Round is closed' : null;
      if (path === '/api/draft') {
        if (t.driver_id !== p.id) return send(res, 403, { error: 'Only the driver can save' });
        if (!Number.isSafeInteger(body.expectedVersion) || !validFiles(body.files)) return send(res, 400, { error: 'Invalid draft' });
        if (lockReason) return send(res, 409, { error: lockReason });
        const saved = one('SELECT version FROM event_drafts WHERE team_id = ? AND round_id = ?', t.id, roundId);
        if ((saved?.version ?? 0) !== body.expectedVersion) return send(res, 409, { error: 'Stale draft', state: state(p, roundId) });
        run('INSERT INTO event_drafts VALUES (?, ?, ?, ?) ON CONFLICT(team_id, round_id) DO UPDATE SET version = excluded.version, files = excluded.files', t.id, roundId, body.expectedVersion + 1, JSON.stringify(body.files));
        return send(res, 200, state(p, roundId));
      }
      if (path === '/api/clues') {
        if (pack.public.mode !== 'guided' || !validString(body.targetId, 200) || !validString(body.symptom, 500)) return send(res, 400, { error: 'Invalid clue request' });
        if (lockReason) return send(res, 409, { error: lockReason });
        const key = `clue:${p.id}`; const recent = (attempts.get(key) ?? []).filter(x => Date.now() - x < 60000); recent.push(Date.now()); attempts.set(key, recent); if (recent.length > 60) return send(res, 429, { error: 'Too many attempts' });
        const match = pack.private.match(body.targetId, body.symptom); if (match) run('INSERT OR IGNORE INTO event_clues VALUES (?, ?, ?)', t.id, roundId, match.id);
        return send(res, 200, { matched: Boolean(match), unlockedClues: state(p, roundId).round.unlockedClues });
      }
      const report = body.report; const identify = pack.public.mode === 'identify';
      if (!validEventSubmission(body, pack)) return send(res, 400, { error: 'Invalid submission' });
      const old = one('SELECT * FROM event_submissions WHERE team_id = ? AND round_id = ? AND request_id = ?', t.id, roundId, body.requestId); if (old) return send(res, 200, eventProject(old));
      if (lockReason) return send(res, 409, { error: lockReason });
      const id = randomUUID(); const submittedAt = now.toISOString();
      const saved = !identify && t.driver_id !== p.id ? one('SELECT files FROM event_drafts WHERE team_id = ? AND round_id = ?', t.id, roundId) : null;
      const snapshot = identify ? body.findings : t.driver_id === p.id ? body.files : saved ? JSON.parse(saved.files) : pack.public.starter;
      run('INSERT INTO event_submissions (id, team_id, round_id, request_id, report, snapshot, submitted_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, t.id, roundId, body.requestId, JSON.stringify(report), JSON.stringify(snapshot), submittedAt, 'pending');
      eventGrade(id); return send(res, 200, { id, submittedAt, status: 'pending' });
    }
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
