import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { CodeFiles, LeaderboardEntry, Participant } from '../shared/event.ts';
import { DRIVER_START_MINIMUM, isLobbyReaction, LOBBY_AVATARS, NICKNAME_LIMIT, REACTION_DURATION, type LobbyAvatar } from '../shared/lobby.ts';
import { roundPoints, scoreRound, scoreRoundOne } from './scoring.ts';
import { ROUNDS, type RoundId, type Tier, type scheduleFrom } from '../shared/rounds.ts';
import type { CheckVerdict, LoadedRound } from './runner/index.ts';

const starter = '<!-- Synthetic exercise: change the message to say Hello, detectives! -->\n<h1>Hello, detective!</h1>';
const token = () => randomBytes(32).toString('hex');
const validString = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const equal = (a: string, b: string) => { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

type Pilot = { title: string; brief: string; starter: CodeFiles; opensAt: Date; locksAt: Date; clock: () => Date; grade?: (files: CodeFiles) => Promise<number> };
type Event = { schedule: ReturnType<typeof scheduleFrom>; packs: Record<Tier, Record<RoundId, LoadedRound>>; clock: () => Date };
type EventOverviewTeam = { id: string; label: string; tier: Tier; rounds: { id: RoundId; tier: Tier; selected: { id: string; submittedAt: string; status: string; accuracy?: number; score?: number } | null; selectionReason: string; penalty: number }[]; completed: number; total: number; accuracy: number };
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
    CREATE TABLE IF NOT EXISTS event_grade_checks (submission_id TEXT PRIMARY KEY REFERENCES event_submissions(id), results TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_clues (team_id TEXT NOT NULL, round_id TEXT NOT NULL, criterion_id TEXT NOT NULL, PRIMARY KEY(team_id, round_id, criterion_id));
    CREATE TABLE IF NOT EXISTS event_fallbacks (submission_id TEXT PRIMARY KEY REFERENCES event_submissions(id), intake_at TEXT NOT NULL, verified INTEGER NOT NULL, reason TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_penalties (id TEXT PRIMARY KEY, team_id TEXT NOT NULL, round_id TEXT NOT NULL, amount REAL NOT NULL, reason TEXT NOT NULL, recorded_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS host_audit (id TEXT PRIMARY KEY, action TEXT NOT NULL, target TEXT NOT NULL, result TEXT NOT NULL, recorded_at TEXT NOT NULL, host_ref TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_incident (id INTEGER PRIMARY KEY CHECK(id = 1), active INTEGER NOT NULL, reason TEXT NOT NULL, recorded_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_publication (id INTEGER PRIMARY KEY CHECK(id = 1), published_at TEXT NOT NULL, reason TEXT NOT NULL, standings TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_penalty_reversals (id TEXT PRIMARY KEY, penalty_id TEXT NOT NULL UNIQUE, reason TEXT NOT NULL, reversed_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_submission_activity (id TEXT PRIMARY KEY, recorded_at TEXT NOT NULL, accepted INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS event_runner_signal (id INTEGER PRIMARY KEY CHECK(id = 1), status TEXT NOT NULL, observed_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_announcement (id INTEGER PRIMARY KEY CHECK(id = 1), message TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_tier_announcements (tier INTEGER PRIMARY KEY CHECK(tier IN (1, 2, 3)), message TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS event_round_tiers (team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE, round_id TEXT NOT NULL, tier INTEGER NOT NULL CHECK(tier IN (1, 2, 3)), PRIMARY KEY(team_id, round_id));
    CREATE INDEX IF NOT EXISTS event_submission_activity_at ON event_submission_activity(recorded_at);
    CREATE TABLE IF NOT EXISTS pilot_grades (submission_id TEXT PRIMARY KEY REFERENCES submissions(id), files TEXT NOT NULL, status TEXT NOT NULL, correct INTEGER, accuracy REAL, speed REAL, score REAL);`);
  const addColumn = (table: string, column: string, definition: string) => { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((row: any) => row.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`); };
  addColumn('event_submissions', 'receipt', 'TEXT');
  if (!options.event) db.prepare('INSERT OR IGNORE INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)').run('demo', 'TECHSTART-DEMO', 'Demo team', 2, starter);
  const statements = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  const prepare = (sql: string) => {
    let statement = statements.get(sql);
    if (!statement) { statement = db.prepare(sql); statements.set(sql, statement); }
    return statement;
  };
  const one = (sql: string, ...args: any[]): any => prepare(sql).get(...args);
  const all = (sql: string, ...args: any[]): any[] => prepare(sql).all(...args);
  const run = (sql: string, ...args: any[]) => prepare(sql).run(...args);
  const attempts = new Map<string, number[]>();
  const send = (res: ServerResponse, status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(data)); };
  const cookie = (req: IncomingMessage, name: string) => req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
  const participant = (req: IncomingMessage) => one("SELECT * FROM participants WHERE session = ? AND (? = 0 OR team_id != 'demo')", cookie(req, 'dd_session'), Number(Boolean(options.event)));
  const host = (req: IncomingMessage) => Boolean(one('SELECT session FROM hosts WHERE session = ?', cookie(req, 'dd_host'))) || equal((req.headers.authorization ?? '').replace(/^Bearer /, ''), options.hostSecret);
  const hostReference = (req: IncomingMessage) => createHash('sha256').update(cookie(req, 'dd_host') || 'bearer-host').digest('hex');
  const member = (p: any) => ({ id: p.id, name: p.name, ready: Boolean(p.ready) });
  const project = (s: any) => { if (!s) return null; const result = options.pilot && one('SELECT status, correct, accuracy, speed, score FROM pilot_grades WHERE submission_id = ?', s.id); return { id: s.id, submittedAt: s.submitted_at, status: result?.status ?? 'pending', ...(result?.status === 'graded' ? { correct: result.correct, accuracy: result.accuracy, speed: result.speed, score: result.score } : {}) }; };
  const selected = (teamId: string, roundId: string) => one(`SELECT s.*, f.verified, f.reason, f.intake_at FROM event_submissions s LEFT JOIN event_fallbacks f ON f.submission_id = s.id WHERE s.team_id = ? AND s.round_id = ? ORDER BY CASE WHEN f.verified = 0 THEN 0 ELSE 1 END DESC, s.submitted_at DESC, s.rowid DESC LIMIT 1`, teamId, roundId);
  const selectionReason = (row?: { verified?: number }) => {
    if (!row) return 'No eligible submission';
    return row.verified === 0 ? 'Staff eligible without verified time; no timed attempt exists' : 'Latest eligible receipt time';
  };
  const penalty = (teamId: string, roundId: string) => one('SELECT COALESCE(SUM(amount), 0) AS amount FROM event_penalties p WHERE team_id = ? AND round_id = ? AND NOT EXISTS (SELECT 1 FROM event_penalty_reversals r WHERE r.penalty_id = p.id)', teamId, roundId).amount as number;
  const receiptProject = (s: any): { submittedBy?: string; source?: string; draftVersion?: number } | undefined => { try { const r = s.receipt && JSON.parse(s.receipt); return r ? { submittedBy: r.submittedBy, source: r.source, ...(r.draftVersion === undefined ? {} : { draftVersion: r.draftVersion }) } : undefined; } catch { return undefined; } };
  const eventProject = (s: any) => s ? { id: s.id, submittedAt: s.submitted_at, status: s.status, ...(receiptProject(s) ? { receipt: receiptProject(s) } : {}), ...(s.status === 'graded' ? { correct: s.correct, accuracy: s.accuracy, speed: s.speed, score: roundPoints(Math.max(0, s.score - penalty(s.team_id, s.round_id))) } : {}) } : null;
  const eventMode = (tier: Tier, roundId: RoundId) => {
    const pack = options.event?.packs[tier][roundId];
    if (!pack) throw new Error('Event round pack is missing');
    return pack.public.mode;
  };
  const roundTiers = (teamId: string) => new Map<string, Tier>(all('SELECT round_id, tier FROM event_round_tiers WHERE team_id = ?', teamId).map(row => [row.round_id, row.tier as Tier]));
  const roundTier = (teamId: string, roundId: RoundId, assignedTier: Tier, pins?: Map<string, Tier>) => (pins ? pins.get(roundId) ?? assignedTier : one('SELECT tier FROM event_round_tiers WHERE team_id = ? AND round_id = ?', teamId, roundId)?.tier ?? assignedTier) as Tier;
  const latest = (teamId: string, roundId = 'r1') => options.event ? eventProject(selected(teamId, roundId)) : project(one('SELECT id, submitted_at FROM submissions WHERE team_id = ? AND round_id = ? ORDER BY rowid DESC LIMIT 1', teamId, 'r1'));
  const roundProgress = (teamId: string) => {
    const submitted = new Set(all('SELECT DISTINCT round_id FROM event_submissions WHERE team_id = ?', teamId).map(row => row.round_id));
    const activeRoundId = ROUNDS.find(round => !submitted.has(round.id))?.id ?? null;
    return { activeRoundId, canAccess: (id: RoundId) => id === activeRoundId || submitted.has(id) };
  };
  const roundBlocker = (team: any, roundId: RoundId, progress = roundProgress(team.id)) => {
    const event = options.event!; const round = event.schedule.rounds.find(r => r.id === roundId)!; const now = event.clock(); const { canAccess } = progress;
    return !team.started ? 'Team is in the lobby' : !team.driver_id ? 'No driver assigned' : !canAccess(roundId) ? 'Waiting for previous submission' : now < round.opensAt ? 'Waiting for scheduled opening' : now >= event.schedule.locksAt ? 'Submission cutoff passed' : undefined;
  };
  const eventGrade = (id: string) => {
    const event = options.event; if (!event || closed) return;
    const row = one('SELECT s.*, t.tier FROM event_submissions s JOIN teams t ON t.id = s.team_id WHERE s.id = ?', id);
    const pack = event.packs[roundTier(row.team_id, row.round_id as RoundId, row.tier as Tier)][row.round_id as RoundId];
    Promise.resolve().then(async () => {
      const snapshot = JSON.parse(row.snapshot);
      if (pack.public.mode === 'identify') {
        const matches = new Set((snapshot as { targetId: string; symptom: string }[]).map(x => pack.private.match(x.targetId, x.symptom)?.id));
        return pack.private.criteria.map(({ id }): CheckVerdict => matches.has(id) ? 'passed' : 'incorrect');
      }
      return pack.private.gradeChecks ? pack.private.gradeChecks(snapshot) : pack.private.grade(snapshot);
    }).then(verdicts => {
      if (closed) return;
      const checks = typeof verdicts === 'number' ? null : verdicts;
      const correct = typeof verdicts === 'number' ? verdicts : verdicts.filter(verdict => verdict === 'passed').length;
      const opensAt = event.schedule.rounds.find(r => r.id === row.round_id)!.opensAt;
      const result = scoreRound(row.round_id, correct, opensAt, new Date(row.submitted_at));
      if (one('SELECT verified FROM event_fallbacks WHERE submission_id = ?', id)?.verified === 0) { result.speed = 0; result.score = result.accuracy; }
      const failed = checks?.includes('error');
      db.exec('BEGIN');
      try {
        if (checks) run('INSERT OR REPLACE INTO event_grade_checks VALUES (?, ?)', id, JSON.stringify(checks.map((status, index) => ({ number: index + 1, label: pack.private.criteria[index]?.title, status }))));
        else run('DELETE FROM event_grade_checks WHERE submission_id = ?', id);
        run('UPDATE event_submissions SET status = ?, correct = ?, accuracy = ?, speed = ?, score = ? WHERE id = ?',
          failed ? 'failed' : 'graded', failed ? null : correct, failed ? null : result.accuracy, failed ? null : result.speed, failed ? null : result.score, id);
        if (pack.public.mode !== 'identify' && checks) run("INSERT INTO event_runner_signal VALUES (1, 'online', ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, observed_at = excluded.observed_at", event.clock().toISOString());
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }).catch(() => { if (!closed) { run('UPDATE event_submissions SET status = ? WHERE id = ?', 'failed', id); if (pack.public.mode !== 'identify') run("INSERT INTO event_runner_signal VALUES (1, 'offline', ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, observed_at = excluded.observed_at", event.clock().toISOString()); } });
  };
  const validFiles = (files: any): files is CodeFiles => files && typeof files === 'object' && ['html', 'css', 'js'].every(key => typeof files[key] === 'string' && files[key].length <= 100000);
  const validEventSubmission = (body: any, pack: LoadedRound) => {
    const identify = pack.public.mode === 'identify';
    return validString(body.requestId, 100) && body.report && (identify ? ['location', 'symptom', 'expected', 'actual'] : ['cause', 'fix', 'prevention']).every(k => validString(body.report[k], 2000)) && (identify ? Array.isArray(body.findings) && body.findings.length <= pack.public.bugCount && body.findings.every((x: any) => x && validString(x.targetId, 200) && validString(x.symptom, 500)) : validFiles(body.files));
  };
  const eventOverview = (tier?: number): EventOverviewTeam[] => all("SELECT id, label, tier FROM teams WHERE id != 'demo' AND (? IS NULL OR tier = ?)", tier ?? null, tier ?? null).map(t => {
    const pins = roundTiers(t.id);
    const rounds = ROUNDS.map(r => { const row = selected(t.id, r.id); return { id: r.id, tier: roundTier(t.id, r.id, t.tier as Tier, pins), selected: eventProject(row), selectionReason: selectionReason(row), penalty: penalty(t.id, r.id) }; });
    const completed = rounds.slice(0, 4).filter(r => r.selected).length;
    return { ...t, rounds, completed, total: roundPoints(rounds.reduce((sum, r) => sum + (r.selected?.score ?? 0), 0)), accuracy: roundPoints(rounds.reduce((sum, r) => sum + (r.selected?.accuracy ?? 0), 0)) };
  });
  const hostRound = (round: EventOverviewTeam['rounds'][number]) => {
    const attempt = round.selected;
    const row = attempt && attempt.status !== 'pending' && one('SELECT results FROM event_grade_checks WHERE submission_id = ?', attempt.id);
    return row ? { ...round, checks: JSON.parse(row.results) } : round;
  };
  const eventStandings = (overview: ReturnType<typeof eventOverview>, tier?: number): LeaderboardEntry[] => {
    const teams = overview.sort((a, b) => a.tier - b.tier || b.total - a.total || b.accuracy - a.accuracy);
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
      return { label: team.label, tier: team.tier, rank, score: team.total, completed: team.rounds.filter(round => round.selected).length,
        ...(tier === undefined ? {} : { driverAvatar: avatars.get(team.id) ?? 'debugger' as const }) };
    });
  };
  const eventLeaderboard = (tier?: number): LeaderboardEntry[] => eventStandings(eventOverview(tier), tier);
  const recordHostAudit = (req: IncomingMessage, action: string, target: string, result: unknown) => run('INSERT INTO host_audit (id, action, target, result, recorded_at, host_ref) VALUES (?, ?, ?, ?, ?, ?)', randomUUID(), action, target, JSON.stringify(result), options.event?.clock().toISOString() ?? new Date().toISOString(), hostReference(req));
  const recordActivity = (accepted: boolean, at: Date) => { try { run('DELETE FROM event_submission_activity WHERE recorded_at < ?', new Date(at.getTime() - 5 * 60_000).toISOString()); run('INSERT INTO event_submission_activity VALUES (?, ?, ?)', randomUUID(), at.toISOString(), Number(accepted)); } catch { /* telemetry must not reject a valid submission */ } };
  const eventIncident = () => { const row = one('SELECT active, reason, recorded_at FROM event_incident WHERE id = 1'); return row ? { active: Boolean(row.active), reason: row.reason, at: row.recorded_at } : { active: false, reason: '', at: null }; };
  const announcement = () => { const row = one('SELECT message, updated_at FROM event_announcement WHERE id = 1'); return row ? { message: row.message, updatedAt: row.updated_at } : null; };
  const tierAnnouncement = (tier: Tier) => { const row = one('SELECT message, updated_at FROM event_tier_announcements WHERE tier = ?', tier); return row ? { message: row.message, updatedAt: row.updated_at } : null; };
  const tierAnnouncements = () => Object.fromEntries(all('SELECT tier, message, updated_at FROM event_tier_announcements').map(row => [row.tier, { message: row.message, updatedAt: row.updated_at }]));
  const reassignDriver = (teamId: string, departedId: string) => run('UPDATE teams SET driver_id = (SELECT id FROM participants WHERE team_id = ? ORDER BY rowid LIMIT 1) WHERE id = ? AND driver_id = ?', teamId, teamId, departedId);
  const eventHealth = () => {
    const now = options.event!.clock(); const cutoff = new Date(now.getTime() - 5 * 60_000).toISOString();
    const activity = one('SELECT COALESCE(SUM(accepted), 0) AS successful, COUNT(*) - COALESCE(SUM(accepted), 0) AS rejected FROM event_submission_activity WHERE recorded_at >= ?', cutoff);
    const queue = one("SELECT COUNT(*) AS pending, MIN(submitted_at) AS oldest FROM event_submissions WHERE status = 'pending'");
    const signal = one('SELECT status, observed_at FROM event_runner_signal WHERE id = 1');
    return { submissions5m: { successful: activity.successful, rejected: activity.rejected }, queue: { pending: queue.pending, oldestPendingAt: queue.oldest ?? null }, runner: signal ? { status: now.getTime() - new Date(signal.observed_at).getTime() > 5 * 60_000 ? 'stale' : signal.status, observedAt: signal.observed_at } : { status: 'unknown', observedAt: null } };
  };
  type BulkAudit = { action: 'start' | 'retry'; recordedAt: string; hostRef: string };
  const recordBulkAudit = (audit: BulkAudit | undefined, target: string, result: { status: string; message: string }) => {
    if (audit) run('INSERT INTO host_audit (id, action, target, result, recorded_at, host_ref) VALUES (?, ?, ?, ?, ?, ?)', randomUUID(), audit.action, target, JSON.stringify(result), audit.recordedAt, audit.hostRef);
  };
  const startEventTeam = (id: string, audit?: BulkAudit) => {
    if (id === 'demo') return { status: 'skipped' as const, message: 'Demo team cannot be started in event mode' };
    db.exec('BEGIN IMMEDIATE');
    try {
      const team = one('SELECT started FROM teams WHERE id = ?', id);
      let result: { status: 'success' | 'skipped' | 'failed'; message: string };
      if (!team) result = { status: 'failed', message: 'Team not found' };
      else if (team.started) result = { status: 'skipped', message: 'Team already started' };
      else if (one('SELECT COUNT(*) AS n FROM participants WHERE team_id = ? AND ready = 1', id).n < 3) result = { status: 'skipped', message: 'Three ready members required' };
      else {
        run('UPDATE teams SET started = 1 WHERE id = ? AND started = 0', id);
        result = { status: 'success', message: 'Team started' };
      }
      recordBulkAudit(audit, id, result);
      db.exec('COMMIT');
      return result;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const claimEventRetry = (id: string, selectedOnly: boolean, audit?: BulkAudit) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = one("SELECT id, team_id, round_id, status FROM event_submissions WHERE id = ? AND team_id != 'demo'", id);
      let result: { status: 'success' | 'skipped' | 'failed'; message: string };
      if (!row) result = { status: 'failed', message: 'Submission not found' };
      else if (selectedOnly && selected(row.team_id, row.round_id)?.id !== id) result = { status: 'skipped', message: 'Submission is no longer selected' };
      else if (row.status !== 'failed') result = { status: 'skipped', message: 'Submission is not failed' };
      else {
        const update = run("UPDATE event_submissions SET status = 'pending' WHERE id = ? AND status = 'failed'", id);
        if (Number(update.changes) === 1) run('DELETE FROM event_grade_checks WHERE submission_id = ?', id);
        result = Number(update.changes) === 1 ? { status: 'success', message: 'Retry queued' } : { status: 'skipped', message: 'Submission was already claimed' };
      }
      recordBulkAudit(audit, id, result);
      db.exec('COMMIT');
      if (result.status === 'success') eventGrade(id);
      return result;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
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
    const pins = roundTiers(t.id);
    const roundId = requestedRound ?? activeRoundId ?? ROUNDS[ROUNDS.length - 1].id;
    const rounds = event.schedule.rounds.map(r => {
      const tier = roundTier(t.id, r.id, t.tier as Tier, pins); const pack = event.packs[tier][r.id];
      const status = !canAccess(r.id) ? 'progress-locked' : now < r.opensAt ? 'before-open' : now >= event.schedule.locksAt ? 'locked' : 'open';
      const draftVersion = one('SELECT version FROM event_drafts WHERE team_id = ? AND round_id = ?', t.id, r.id)?.version ?? 0;
      return { id: r.id, title: pack.public.app, mode: pack.public.mode, tier, bugCount: pack.public.bugCount, opensAt: r.opensAt.toISOString(), status, latestSubmission: latest(t.id, r.id), blocker: roundBlocker(t, r.id), draftVersion };
    });
    const summary = rounds.find(r => r.id === roundId)!; const pack = event.packs[summary.tier][roundId];
    const opened = summary.status === 'open' || summary.status === 'locked';
    const saved = opened && one('SELECT * FROM event_drafts WHERE team_id = ? AND round_id = ?', t.id, roundId);
    const unlocked = opened ? all('SELECT criterion_id FROM event_clues WHERE team_id = ? AND round_id = ?', t.id, roundId).map(x => { const c = pack.private.criteria.find(c => c.id === x.criterion_id)!; return { targetId: c.targetId, symptom: c.symptom, clue: c.clue }; }) : [];
    return { demo: false, exercise: pack.public.app, serverTime: now.toISOString(), activeRoundId, team: { id: t.id, label: t.label, tier: t.tier, started: Boolean(t.started) }, me, members, driverId: t.driver_id, draft: { version: saved?.version ?? 0, code: '', ...(opened ? { files: saved ? JSON.parse(saved.files) : pack.public.starter } : {}) }, round: { ...summary, open: summary.status === 'open', locksAt: event.schedule.locksAt.toISOString(), ...(opened ? { brief: pack.public.brief, starter: pack.public.starter, targets: pack.public.targets, symptoms: pack.public.symptoms } : {}), unlockedClues: unlocked }, rounds, latestSubmission: summary.latestSubmission, announcement: announcement(), tierAnnouncement: tierAnnouncement(t.tier as Tier) };
  } const pilot = t.tier === 2 ? options.pilot : undefined; const saved = pilot && one('SELECT files FROM pilot_drafts WHERE team_id = ?', t.id); const now = pilot ? pilot.clock() : new Date(); return { demo: true, exercise: pilot ? pilot.title : 'Synthetic practice exercise — submissions are recorded and pending; no live grading.', team: { label: t.label, tier: t.tier, started: Boolean(t.started) }, me, members, driverId: t.driver_id, draft: { version: t.version, code: t.draft, ...(pilot ? { files: saved ? JSON.parse(saved.files) : pilot.starter } : {}) }, round: { id: 'r1', open: pilot ? now >= pilot.opensAt && now < pilot.locksAt : true, ...(pilot ? { status: now < pilot.opensAt ? 'before-open' : now >= pilot.locksAt ? 'locked' : 'open', opensAt: pilot.opensAt.toISOString(), locksAt: pilot.locksAt.toISOString(), title: pilot.title, brief: pilot.brief, starter: pilot.starter } : {}) }, latestSubmission: latest(t.id), announcement: announcement(), tierAnnouncement: tierAnnouncement(t.tier as Tier) }; };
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
      const limit = ['/api/draft', '/api/submit', '/api/host/fallback'].includes(path) ? 2 * 1024 * 1024 : 131072;
      const chunks: Buffer[] = []; let size = 0;
      try { for await (const chunk of req) { const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); size += bytes.length; if (size > limit) return send(res, 413, { error: 'Request too large' }); chunks.push(bytes); } body = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); } catch { return send(res, 400, { error: 'Invalid JSON' }); }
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
        if (!validString(body.label, 80) || (![1, 2, 3].includes(body.tier)) || (options.pilot && body.tier !== 2)) return send(res, 400, { error: 'Invalid team details' });
        const id = randomUUID(), code = randomBytes(12).toString('hex');
        run('INSERT INTO teams (id, code, label, tier, draft) VALUES (?, ?, ?, ?, ?)', id, code, body.label.trim(), body.tier, starter);
        return send(res, 200, { id, code });
      }
      if (options.event && path === '/api/host/attempts' && req.method === 'GET') {
        const teamId = requestUrl.searchParams.get('teamId'), roundId = requestUrl.searchParams.get('roundId');
        if (!validString(teamId, 100) || !one("SELECT id FROM teams WHERE id = ? AND id != 'demo'", teamId) || (roundId !== null && !ROUNDS.some(r => r.id === roundId))) return send(res, 400, { error: 'Invalid team or round' });
        const rows = all(`SELECT s.id, s.round_id, s.submitted_at, s.status, s.receipt, f.verified, r.results
          FROM event_submissions s LEFT JOIN event_fallbacks f ON f.submission_id = s.id
          LEFT JOIN event_grade_checks r ON r.submission_id = s.id
          WHERE s.team_id = ? AND (? IS NULL OR s.round_id = ?) ORDER BY s.rowid`, teamId, roundId, roundId);
        const attempts = rows.map(s => { const meta: { submittedBy?: string; source?: string; draftVersion?: number } = receiptProject(s) ?? {}; const current = selected(teamId, s.round_id); return { id: s.id, submittedAt: s.submitted_at, status: s.status, ...(meta.submittedBy ? { submittedBy: meta.submittedBy } : {}), ...(meta.source ? { source: meta.source } : {}), ...(meta.draftVersion === undefined ? {} : { draftVersion: meta.draftVersion }), selected: current?.id === s.id, ...(current?.id === s.id ? { selectionReason: selectionReason(current) } : {}), ...(s.verified === null ? {} : { verified: Boolean(s.verified) }), ...(s.results ? { checks: JSON.parse(s.results) } : {}) }; });
        const penalties = all(`SELECT p.id, p.amount, p.reason, p.recorded_at, r.reversed_at, r.reason AS reversal_reason FROM event_penalties p LEFT JOIN event_penalty_reversals r ON r.penalty_id = p.id WHERE p.team_id = ? AND (? IS NULL OR p.round_id = ?) ORDER BY p.rowid`, teamId, roundId, roundId).map(p => ({ id: p.id, amount: p.amount, reason: p.reason, ...(p.reversed_at ? { reversedAt: p.reversed_at, reversalReason: p.reversal_reason } : {}) }));
        return send(res, 200, { attempts, penalties });
      }
      if (path === '/api/host/team-update' && req.method === 'POST') {
        if (!validString(body.teamId, 100) || !validString(body.label, 80) || ![1, 2, 3].includes(body.tier) || !validString(body.reason, 2000)) return send(res, 400, { error: 'Invalid team update' });
        if (options.pilot && body.tier !== 2) return send(res, 400, { error: 'Pilot tier is fixed' });
        const team = one(`SELECT id, tier, started FROM teams WHERE id = ? ${options.event ? "AND id != 'demo'" : ''}`, body.teamId);
        if (!team) return send(res, 404, { error: 'Team not found' });
        const changedTier = Number(team.tier) !== body.tier;
        const at = options.event?.clock() ?? new Date();
        if (options.event && changedTier && at >= options.event.schedule.locksAt) return send(res, 409, { error: 'Event cutoff has passed' });
        db.exec('BEGIN IMMEDIATE');
        try {
          const current = one('SELECT tier FROM teams WHERE id = ?', body.teamId);
          if (!current) { db.exec('ROLLBACK'); return send(res, 404, { error: 'Team not found' }); }
          if (options.event && Number(current.tier) !== body.tier && at >= options.event.schedule.locksAt) { db.exec('ROLLBACK'); return send(res, 409, { error: 'Event cutoff has passed' }); }
          if (options.event && Number(current.tier) !== body.tier) run(`INSERT OR IGNORE INTO event_round_tiers (team_id, round_id, tier) SELECT ?, round_id, ? FROM (SELECT round_id FROM event_drafts WHERE team_id = ? UNION SELECT round_id FROM event_clues WHERE team_id = ? UNION SELECT round_id FROM event_submissions WHERE team_id = ?)`, body.teamId, current.tier, body.teamId, body.teamId, body.teamId);
          run('UPDATE teams SET label = ?, tier = ? WHERE id = ?', body.label.trim(), body.tier, body.teamId);
          recordHostAudit(req, 'team-update', body.teamId, { label: body.label.trim(), previousTier: current.tier, newTier: body.tier, reason: body.reason.trim() });
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        return send(res, 200, { ok: true });
      }
      if (options.event && path === '/api/host/incident' && req.method === 'POST') {
        if (typeof body.active !== 'boolean' || !validString(body.reason, 2000)) return send(res, 400, { error: 'Invalid incident update' });
        const at = options.event.clock().toISOString();
        run('INSERT INTO event_incident (id, active, reason, recorded_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET active = excluded.active, reason = excluded.reason, recorded_at = excluded.recorded_at', Number(body.active), body.reason.trim(), at);
        recordHostAudit(req, 'incident', 'event', { active: body.active, reason: body.reason.trim() });
        return send(res, 200, { active: body.active, reason: body.reason.trim(), at });
      }
      if (options.event && path === '/api/host/penalty-reverse' && req.method === 'POST') {
        if (!validString(body.penaltyId, 100) || !validString(body.reason, 2000)) return send(res, 400, { error: 'Invalid penalty reversal' });
        const penaltyRow = one('SELECT id FROM event_penalties WHERE id = ?', body.penaltyId);
        if (!penaltyRow) return send(res, 404, { error: 'Penalty not found' });
        if (one('SELECT 1 AS yes FROM event_penalty_reversals WHERE penalty_id = ?', body.penaltyId)) return send(res, 409, { error: 'Penalty already reversed' });
        const at = options.event.clock().toISOString();
        run('INSERT INTO event_penalty_reversals VALUES (?, ?, ?, ?)', randomUUID(), body.penaltyId, body.reason.trim(), at);
        recordHostAudit(req, 'penalty-reverse', body.penaltyId, { reason: body.reason.trim() });
        return send(res, 200, { reversedAt: at });
      }
      if (options.event && path === '/api/host/publish' && req.method === 'POST') {
        if (!validString(body.reason, 2000)) return send(res, 400, { error: 'A publication reason is required' });
        const now = options.event.clock();
        if (now < options.event.schedule.locksAt) return send(res, 409, { error: 'Event cutoff has not passed' });
        if (eventIncident().active) return send(res, 409, { error: 'Resolve the active incident before publishing' });
        if (eventOverview().some(team => team.rounds.some(round => round.selected && ['pending', 'failed'].includes(round.selected.status)))) return send(res, 409, { error: 'Selected grades are unresolved' });
        const publishedAt = now.toISOString(), standings = eventStandings(eventOverview());
        run('INSERT INTO event_publication (id, published_at, reason, standings) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET published_at = excluded.published_at, reason = excluded.reason, standings = excluded.standings', publishedAt, body.reason.trim(), JSON.stringify(standings));
        recordHostAudit(req, 'publish', 'event', { reason: body.reason.trim(), publishedAt });
        return send(res, 200, { publishedAt, standings });
      }
      if (options.event && path === '/api/host/fallback' && req.method === 'POST') {
        if (!validString(body.teamId, 100)) return send(res, 400, { error: 'Invalid team' });
        const team = one('SELECT * FROM teams WHERE id = ?', body.teamId); const round = options.event.schedule.rounds.find(r => r.id === body.roundId);
        if (!team || !round || !validString(body.requestId, 100) || typeof body.verified !== 'boolean' || !validString(body.reason, 2000) || (!body.verified && body.eligible !== true) || (body.expectedRoundTier !== undefined && ![1, 2, 3].includes(body.expectedRoundTier))) return send(res, 400, { error: 'Invalid fallback intake' });
        const old = one('SELECT * FROM event_submissions WHERE team_id = ? AND round_id = ? AND request_id = ?', team.id, round.id, body.requestId);
        if (old) { const chosen = selected(team.id, round.id); return send(res, 200, { ...eventProject(old), selectedId: chosen?.id, selectionReason: selectionReason(chosen) }); }
        const tier = roundTier(team.id, round.id, team.tier as Tier); const pack = options.event.packs[tier][round.id];
        if (body.expectedRoundTier !== undefined && body.expectedRoundTier !== tier) return send(res, 409, { error: 'Round tier changed. Reload to continue.' });
        if (!validEventSubmission(body, pack)) return send(res, 400, { error: 'Invalid fallback intake' });
        const now = options.event.clock(); const receipt = body.verified && typeof body.receivedAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(body.receivedAt) ? new Date(body.receivedAt) : null;
        if (now < round.opensAt) return send(res, 409, { error: 'Round has not opened' });
        if (body.verified && (!receipt || !Number.isFinite(receipt.getTime()) || receipt < round.opensAt || receipt >= options.event.schedule.locksAt || receipt > now)) return send(res, 409, { error: 'Receipt outside eligible window' });
        const id = randomUUID(), submittedAt = (receipt || now).toISOString();
        db.exec('BEGIN'); try {
          run('INSERT INTO event_submissions (id, team_id, round_id, request_id, report, snapshot, submitted_at, status, receipt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, team.id, round.id, body.requestId, JSON.stringify(body.report), JSON.stringify(pack.public.mode === 'identify' ? body.findings : body.files), submittedAt, 'pending', JSON.stringify({ submittedBy: 'Facilitator fallback', source: 'fallback' }));
          run('INSERT INTO event_fallbacks VALUES (?, ?, ?, ?)', id, now.toISOString(), Number(body.verified), body.reason.trim()); db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        eventGrade(id); const chosen = selected(team.id, round.id); return send(res, 200, { id, submittedAt, status: 'pending', selectedId: chosen.id, selectionReason: selectionReason(chosen) });
      }
      if (options.event && path === '/api/host/penalty' && req.method === 'POST') {
        if (!Number.isSafeInteger(body.amount) || body.amount < 1) return send(res, 400, { error: 'Enter a positive whole number of penalty points' });
        if (!validString(body.teamId, 100) || !one('SELECT id FROM teams WHERE id = ?', body.teamId) || !ROUNDS.some(r => r.id === body.roundId) || !validString(body.reason, 2000)) return send(res, 400, { error: 'Invalid penalty' });
        run('INSERT INTO event_penalties VALUES (?, ?, ?, ?, ?, ?)', randomUUID(), body.teamId, body.roundId, body.amount, body.reason.trim(), options.event.clock().toISOString()); return send(res, 200, { ok: true });
      }
      if (options.event && path === '/api/host/export' && req.method === 'GET') return send(res, 200, { teams: eventOverview().map(t => ({ ...t, rounds: t.rounds.map(hostRound), attempts: all('SELECT s.id, s.round_id, s.request_id, s.submitted_at, s.status, s.receipt, f.intake_at, f.verified, f.reason FROM event_submissions s LEFT JOIN event_fallbacks f ON f.submission_id = s.id WHERE s.team_id = ? ORDER BY s.rowid', t.id), penalties: all('SELECT p.*, r.reversed_at, r.reason AS reversal_reason FROM event_penalties p LEFT JOIN event_penalty_reversals r ON r.penalty_id = p.id WHERE p.team_id = ?', t.id) })), audit: all('SELECT action, target, result, recorded_at AS recordedAt FROM host_audit ORDER BY rowid') });
      if (options.event && path === '/api/host/regrade' && req.method === 'POST') {
        const { tier, roundId } = body;
        if (![1, 2, 3].includes(tier) || !ROUNDS.some(round => round.id === roundId)) return send(res, 400, { error: 'Choose a valid tier and round' });
        const queued: string[] = [];
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const team of all("SELECT id, tier FROM teams WHERE id != 'demo'")) {
            const attempt = selected(team.id, roundId);
            if (!attempt || attempt.status === 'pending' || roundTier(team.id, roundId, team.tier as Tier) !== tier) continue;
            run("UPDATE event_submissions SET status = 'pending' WHERE id = ?", attempt.id);
            run('DELETE FROM event_grade_checks WHERE submission_id = ?', attempt.id);
            queued.push(attempt.id);
          }
          run('INSERT INTO host_audit (id, action, target, result, recorded_at, host_ref) VALUES (?, ?, ?, ?, ?, ?)',
            randomUUID(), 'regrade', `tier ${tier}, round ${roundId}`, JSON.stringify({ queued }), options.event.clock().toISOString(), hostReference(req));
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        for (const id of queued) eventGrade(id);
        return send(res, 200, { queued: queued.length });
      }
      if (options.event && path === '/api/host/bulk' && req.method === 'POST') {
        if (!['start', 'retry'].includes(body.action) || !Array.isArray(body.ids) || body.ids.length > 500 || !body.ids.every((id: unknown) => validString(id, 100))) return send(res, 400, { error: 'Invalid bulk action' });
        const ids = [...new Set(body.ids as string[])];
        const audit = { action: body.action as 'start' | 'retry', recordedAt: options.event.clock().toISOString(), hostRef: hostReference(req) };
        const results = ids.map(id => {
          const outcome = body.action === 'start' ? startEventTeam(id, audit) : claimEventRetry(id, true, audit);
          return { id, ...outcome };
        });
        return send(res, 200, { results });
      }
      if (path === '/api/host/projection' && req.method === 'GET') {
        if (options.event) { const publication = one('SELECT published_at, standings FROM event_publication WHERE id = 1'); const publishedStandings = publication ? JSON.parse(publication.standings) : undefined; return send(res, 200, { eventMode: true, publishedAt: publication?.published_at ?? null, ...(publication ? { publishedStandings, teams: publishedStandings } : { teams: eventLeaderboard() }) }); }
        return send(res, 200, { teams: all('SELECT id, label, tier FROM teams').map(t => { const submission = latest(t.id); return { label: t.label, tier: t.tier, result: submission ? { status: submission.status, ...(submission.status === 'graded' ? { score: submission.score } : {}) } : null }; }) });
      }
      if (path === '/api/host/code' && req.method === 'GET') {
        const teamId = requestUrl.searchParams.get('teamId');
        if (!validString(teamId, 100) || (options.event && teamId === 'demo')) return send(res, 400, { error: 'Invalid team' });
        const team = one('SELECT code FROM teams WHERE id = ?', teamId);
        return team ? send(res, 200, { code: team.code }) : send(res, 404, { error: 'Team not found' });
      }
      if (path === '/api/host/code' && req.method === 'POST') {
        if (!validString(body.teamId, 100) || !one('SELECT id FROM teams WHERE id = ?', body.teamId)) return send(res, 400, { error: 'Invalid team' });
        const code = randomBytes(12).toString('hex'); run('UPDATE teams SET code = ? WHERE id = ?', code, body.teamId); return send(res, 200, { code });
      }
      if (path === '/api/host/team-delete' && req.method === 'POST') {
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        if (!validString(body.teamId, 100) || body.teamId === 'demo' || !validString(reason, 2000)) return send(res, 400, { error: 'Invalid team deletion' });
        const team = one('SELECT label, started FROM teams WHERE id = ?', body.teamId);
        if (!team) return send(res, 400, { error: 'Invalid team' });
        if (team.started) return send(res, 409, { error: 'Team has started' });
        if (one('SELECT 1 AS yes FROM event_submissions WHERE team_id = ? LIMIT 1', body.teamId) || one('SELECT 1 AS yes FROM submissions WHERE team_id = ? LIMIT 1', body.teamId)) return send(res, 409, { error: 'Team has submissions' });
        db.exec('BEGIN IMMEDIATE');
        try {
          run('DELETE FROM lobby_profiles WHERE participant_id IN (SELECT id FROM participants WHERE team_id = ?)', body.teamId);
          run('DELETE FROM participants WHERE team_id = ?', body.teamId);
          run('DELETE FROM event_drafts WHERE team_id = ?', body.teamId);
          run('DELETE FROM pilot_drafts WHERE team_id = ?', body.teamId);
          run('DELETE FROM event_clues WHERE team_id = ?', body.teamId);
          run('DELETE FROM event_penalty_reversals WHERE penalty_id IN (SELECT id FROM event_penalties WHERE team_id = ?)', body.teamId);
          run('DELETE FROM event_penalties WHERE team_id = ?', body.teamId);
          run('DELETE FROM teams WHERE id = ?', body.teamId);
          recordHostAudit(req, 'team-delete', body.teamId, { label: team.label, reason });
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        return send(res, 200, { ok: true });
      }
      if (path === '/api/host/logout' && req.method === 'POST') {
        recordHostAudit(req, 'logout', 'host', {});
        run('DELETE FROM hosts WHERE session = ?', cookie(req, 'dd_host'));
        res.setHeader('Set-Cookie', `dd_host=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${options.publicOrigin ? '; Secure' : ''}`);
        return send(res, 200, { ok: true });
      }
      if (path === '/api/host/announcement' && req.method === 'POST') {
        if (typeof body.message !== 'string' || body.message.trim().length > 280 || (body.tier !== undefined && ![1, 2, 3].includes(body.tier))) return send(res, 400, { error: 'Announcement must be 280 characters or fewer and use a valid tier' });
        const message = body.message.trim(); const at = (options.event?.clock() ?? new Date()).toISOString();
        if (body.tier !== undefined) {
          if (message) run('INSERT INTO event_tier_announcements (tier, message, updated_at) VALUES (?, ?, ?) ON CONFLICT(tier) DO UPDATE SET message = excluded.message, updated_at = excluded.updated_at', body.tier, message, at);
          else run('DELETE FROM event_tier_announcements WHERE tier = ?', body.tier);
          const notice = tierAnnouncement(body.tier as Tier);
          recordHostAudit(req, 'announcement', `tier ${body.tier}`, { tier: body.tier, message });
          return send(res, 200, { ok: true, tierAnnouncement: notice });
        }
        if (message) run('INSERT INTO event_announcement (id, message, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET message = excluded.message, updated_at = excluded.updated_at', message, at);
        else run('DELETE FROM event_announcement WHERE id = 1');
        recordHostAudit(req, 'announcement', 'event', { message });
        return send(res, 200, { ok: true, announcement: announcement() });
      }
      if (path === '/api/host/move' && req.method === 'POST') {
        if (!validString(body.participantId, 100) || !validString(body.fromTeamId, 100) || !validString(body.toTeamId, 100)) return send(res, 400, { error: 'Invalid move' });
        const mover = one('SELECT id, name FROM participants WHERE id = ? AND team_id = ?', body.participantId, body.fromTeamId);
        if (!mover) return send(res, 400, { error: 'Participant is not on the source team' });
        if (body.toTeamId === body.fromTeamId || body.toTeamId === 'demo' || !one('SELECT id FROM teams WHERE id = ?', body.toTeamId)) return send(res, 400, { error: 'Invalid destination team' });
        db.exec('BEGIN IMMEDIATE');
        try {
          if (one('SELECT COUNT(*) AS n FROM participants WHERE team_id = ?', body.toTeamId).n >= 8) { db.exec('ROLLBACK'); return send(res, 409, { error: 'Team is full' }); }
          const source = one('SELECT started, driver_id FROM teams WHERE id = ?', body.fromTeamId);
          if (source.started && source.driver_id === mover.id) { db.exec('ROLLBACK'); return send(res, 409, { error: 'Assign another driver first' }); }
          run('UPDATE participants SET team_id = ?, ready = 0 WHERE id = ?', body.toTeamId, mover.id);
          reassignDriver(body.fromTeamId, mover.id);
          run('UPDATE teams SET driver_id = COALESCE(driver_id, ?) WHERE id = ?', mover.id, body.toTeamId);
          recordHostAudit(req, 'member-move', body.fromTeamId, { participantId: mover.id, name: mover.name, toTeamId: body.toTeamId });
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        return send(res, 200, { ok: true });
      }
      if (options.event && path === '/api/host/submission' && req.method === 'GET') {
        const id = requestUrl.searchParams.get('id');
        if (!validString(id, 100)) return send(res, 400, { error: 'Invalid submission' });
        const row = one("SELECT s.*, t.tier AS team_tier FROM event_submissions s JOIN teams t ON t.id = s.team_id WHERE s.id = ? AND s.team_id != 'demo'", id);
        if (!row) return send(res, 404, { error: 'Submission not found' });
        return send(res, 200, { id: row.id, teamId: row.team_id, roundId: row.round_id, tier: roundTier(row.team_id, row.round_id as RoundId, row.team_tier as Tier), submittedAt: row.submitted_at, status: row.status, report: JSON.parse(row.report), snapshot: JSON.parse(row.snapshot) });
      }
      if (path === '/api/host/audit' && req.method === 'GET') {
        const teamId = requestUrl.searchParams.get('teamId');
        if (teamId !== null && !validString(teamId, 100)) return send(res, 400, { error: 'Invalid team' });
        const columns = 'SELECT action, target, result, recorded_at FROM host_audit';
        const rows = teamId === null ? all(`${columns} ORDER BY rowid DESC LIMIT 200`)
          : all(`${columns} WHERE target = ? OR target IN (SELECT id FROM event_submissions WHERE team_id = ?) OR target IN (SELECT id FROM event_penalties WHERE team_id = ?) OR target IN (SELECT id FROM submissions WHERE team_id = ?) OR json_extract(result, '$.toTeamId') = ? ORDER BY rowid DESC LIMIT 200`, teamId, teamId, teamId, teamId, teamId);
        return send(res, 200, { entries: rows.map(row => ({ action: row.action, target: row.target, result: JSON.parse(row.result), recordedAt: row.recorded_at })) });
      }
      if ((path === '/api/host/seat' || path === '/api/host/driver') && req.method === 'POST') {
        if (!validString(body.teamId, 100) || !validString(body.participantId, 100) || !one('SELECT id FROM participants WHERE id = ? AND team_id = ?', body.participantId, body.teamId)) return send(res, 400, { error: 'Invalid teammate' });
        const seated = one('SELECT name FROM participants WHERE id = ?', body.participantId);
        db.exec('BEGIN IMMEDIATE');
        try {
          if (path === '/api/host/driver') run('UPDATE teams SET driver_id = ? WHERE id = ?', body.participantId, body.teamId);
          else {
            run('DELETE FROM participants WHERE id = ? AND team_id = ?', body.participantId, body.teamId);
            reassignDriver(body.teamId, body.participantId);
          }
          const driverId = one('SELECT driver_id FROM teams WHERE id = ?', body.teamId).driver_id ?? null;
          recordHostAudit(req, path === '/api/host/driver' ? 'driver-assign' : 'seat-remove', body.teamId, { participantId: body.participantId, name: seated.name, driverId });
          db.exec('COMMIT');
          return send(res, 200, { ok: true, driverId });
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      }
      if (path === '/api/host' && req.method === 'GET') {
        const overview = options.event ? eventOverview() : null;
        const byTeam = new Map(overview?.map(team => [team.id, team]));
        const teams = all("SELECT id, label, tier, started, driver_id FROM teams WHERE (? = 0 OR id != 'demo')", Number(Boolean(options.event))).map(t => {
          const progress = options.event ? roundProgress(t.id) : undefined;
          return {
          id: t.id, label: t.label, tier: t.tier, ...(options.pilot ? { fixedTier: true } : {}), started: Boolean(t.started), driverId: t.driver_id,
          members: all('SELECT id, name, ready FROM participants WHERE team_id = ?', t.id).map(member),
          latestSubmission: latest(t.id),
          ...(overview ? { rounds: byTeam.get(t.id)?.rounds.map(round => ({ ...hostRound(round), mode: eventMode(round.tier, round.id), draftVersion: one('SELECT version FROM event_drafts WHERE team_id = ? AND round_id = ?', t.id, round.id)?.version ?? 0, blocker: roundBlocker(t, round.id, progress) })) } : {}),
          };
        });
        const completion = overview ? { teams: overview.length, completed: overview.filter(team => team.completed === 4).length } : undefined;
        if (options.event) {
          const selectedSubmissions = (overview ?? []).flatMap(team => team.rounds.flatMap(round => round.selected ? [round.selected] : []));
          const pending = selectedSubmissions.filter(submission => submission.status === 'pending');
          const failed = selectedSubmissions.filter(submission => submission.status === 'failed');
          const publication = one('SELECT published_at, standings FROM event_publication WHERE id = 1');
          const eventStatus = {
            serverTime: options.event.clock().toISOString(),
            locksAt: options.event.schedule.locksAt.toISOString(),
            rounds: options.event.schedule.rounds.map(round => ({ id: round.id, opensAt: round.opensAt.toISOString() })),
            grading: { pending: pending.length, failed: failed.length, oldestPendingAt: pending.map(submission => submission.submittedAt).sort()[0] ?? null },
            health: eventHealth(), incident: eventIncident(), publishedAt: publication?.published_at ?? null,
          };
          return send(res, 200, { demo: false, teams, completion, standings: eventStandings(overview ?? []), ...(publication ? { publishedStandings: JSON.parse(publication.standings) } : {}), event: eventStatus, announcement: announcement(), tierAnnouncements: tierAnnouncements() });
        }
        return send(res, 200, { demo: true, teams, announcement: announcement(), tierAnnouncements: tierAnnouncements() });
      }
      if (path === '/api/host/start' && req.method === 'POST') {
        const id = body.teamId ?? 'demo';
        if (!validString(id, 100)) return send(res, 400, { error: 'Invalid team' });
        if (body.override === true) {
          const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
          if (!validString(reason, 2000)) return send(res, 400, { error: 'A reason is required' });
          db.exec('BEGIN IMMEDIATE');
          try {
            const team = one('SELECT started FROM teams WHERE id = ?', id);
            if (!team) { db.exec('ROLLBACK'); return send(res, 400, { error: 'Invalid team' }); }
            if (team.started) { db.exec('ROLLBACK'); return send(res, 200, { ok: true }); }
            const first = one('SELECT id FROM participants WHERE team_id = ? ORDER BY rowid LIMIT 1', id);
            if (!first) { db.exec('ROLLBACK'); return send(res, 409, { error: 'Team has no members' }); }
            run('UPDATE teams SET started = 1, driver_id = COALESCE(driver_id, ?) WHERE id = ?', first.id, id);
            recordHostAudit(req, 'start-override', id, { reason });
            db.exec('COMMIT');
          } catch (error) { db.exec('ROLLBACK'); throw error; }
          return send(res, 200, { ok: true });
        }
        if (options.event) {
          const result = startEventTeam(id, { action: 'start', recordedAt: options.event.clock().toISOString(), hostRef: hostReference(req) });
          if (result.status === 'failed' || result.status === 'skipped') return send(res, result.message === 'Team already started' ? 200 : result.message === 'Three ready members required' ? 409 : 400, result.message === 'Team already started' ? { ok: true } : { error: result.message });
          return send(res, 200, { ok: true });
        }
        if (!one('SELECT id FROM teams WHERE id = ?', id)) return send(res, 400, { error: 'Invalid team' });
        if (one('SELECT COUNT(*) AS n FROM participants WHERE team_id = ? AND ready = 1', id).n < 3) return send(res, 409, { error: 'Three ready members required' });
        run('UPDATE teams SET started = 1 WHERE id = ?', id); return send(res, 200, { ok: true });
      }
      if (path === '/api/host/retry' && req.method === 'POST') {
        if (!validString(body.submissionId, 100)) return send(res, 400, { error: 'Invalid submission' });
        if (options.event) {
          const result = claimEventRetry(body.submissionId, false, { action: 'retry', recordedAt: options.event.clock().toISOString(), hostRef: hostReference(req) });
          return result.status === 'success' ? send(res, 200, { ok: true }) : send(res, 409, { error: result.message === 'Submission not found' ? 'Submission cannot be retried' : result.message });
        }
        const row = one('SELECT status FROM pilot_grades WHERE submission_id = ?', body.submissionId);
        if (!options.pilot?.grade || row?.status !== 'failed') return send(res, 409, { error: 'Submission cannot be retried' });
        run('UPDATE pilot_grades SET status = ? WHERE submission_id = ?', 'pending', body.submissionId); grade(body.submissionId); return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Not found' });
    }
    const p = participant(req); if (!p) return send(res, 401, { error: 'Join first' });
    const t = one('SELECT * FROM teams WHERE id = ?', p.team_id);
    const lobbyStart = req.method === 'POST' && path === '/api/lobby/start';
    const roundWrite = req.method === 'POST' && ['/api/draft', '/api/submit', '/api/clues'].includes(path);
    if (options.event && (lobbyStart || roundWrite || (req.method === 'POST' && path === '/api/driver')) && body.expectedTeamId !== undefined && body.expectedTeamId !== t.id) return send(res, 409, { error: 'Your team has changed. Reload to continue.' });
    if (lobbyStart) {
      if (t.driver_id !== p.id) return send(res, 403, { error: 'Only the lobby driver can start the activity' });
      const started = run(`UPDATE teams SET started = 1 WHERE id = ? AND driver_id = ? AND started = 0
        AND (SELECT COUNT(*) FROM participants WHERE team_id = teams.id) >= ?
        AND NOT EXISTS (SELECT 1 FROM participants WHERE team_id = teams.id AND ready != 1)`, t.id, p.id, DRIVER_START_MINIMUM);
      if (Number(started.changes) === 0 && !one('SELECT started FROM teams WHERE id = ?', t.id)?.started) {
        return send(res, 409, { error: `At least ${DRIVER_START_MINIMUM} members must join and everyone must be ready` });
      }
      return send(res, 200, state(p));
    }
    const eventWriteRound = roundWrite ? options.event?.schedule.rounds.find(r => r.id === body.roundId) : undefined;
    if (roundWrite) {
      const { expectedTeamTier, expectedRoundTier } = body;
      if (expectedTeamTier !== undefined && ![1, 2, 3].includes(expectedTeamTier)) return send(res, 400, { error: 'Invalid expected team tier' });
      if (expectedRoundTier !== undefined && ![1, 2, 3].includes(expectedRoundTier)) return send(res, 400, { error: 'Invalid expected round tier' });
      const staleTeam = expectedTeamTier !== undefined && expectedTeamTier !== t.tier;
      const staleRound = eventWriteRound && expectedRoundTier !== undefined && expectedRoundTier !== roundTier(t.id, eventWriteRound.id, t.tier as Tier);
      if (staleTeam || staleRound) {
        if (path === '/api/submit' && validString(body.requestId, 100)) {
          if (eventWriteRound) {
            const existing = one('SELECT * FROM event_submissions WHERE team_id = ? AND round_id = ? AND request_id = ?', t.id, eventWriteRound.id, body.requestId);
            if (existing) return send(res, 200, eventProject(existing));
          } else if (!options.event && body.roundId === 'r1') {
            const existing = one('SELECT id, submitted_at FROM submissions WHERE team_id = ? AND request_id = ?', t.id, body.requestId);
            if (existing) return send(res, 200, project(existing));
          }
        }
        return send(res, 409, { error: staleTeam ? 'Your team tier has changed. Reload to continue.' : 'Your round tier has changed. Reload to continue.' });
      }
    }
    if (options.event && path === '/api/leaderboard' && req.method === 'GET') {
      if (!t.started) return send(res, 409, { error: 'Team has not started' });
      const live = eventLeaderboard(t.tier);
      const publication = one('SELECT standings FROM event_publication WHERE id = 1');
      if (!publication) return send(res, 200, { teams: live.map(team => ({ ...team, score: Math.round(team.score) })) });
      const published = (JSON.parse(publication.standings) as LeaderboardEntry[]).filter(team => team.tier === t.tier);
      const teams = published.map(team => {
        const matches = live.filter(entry => entry.label === team.label);
        const unique = published.filter(entry => entry.label === team.label).length === 1;
        return { ...team, score: Math.round(team.score), driverAvatar: unique && matches.length === 1 ? matches[0].driverAvatar : 'debugger' as const };
      });
      return send(res, 200, { teams });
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
    if (options.event && roundWrite) {
      const event = options.event; const round = eventWriteRound;
      const rejected = () => recordActivity(false, event.clock());
      if (!round) { if (path === '/api/submit') rejected(); return send(res, 400, { error: 'Invalid round' }); }
      const roundId = round.id; const pack = event.packs[roundTier(t.id, roundId, t.tier as Tier)][roundId]; const now = event.clock();
      if (!t.started) { if (path === '/api/submit') rejected(); return send(res, 409, { error: 'Team has not started' }); }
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
      if (!validEventSubmission(body, pack)) { rejected(); return send(res, 400, { error: 'Invalid submission' }); }
      const old = one('SELECT * FROM event_submissions WHERE team_id = ? AND round_id = ? AND request_id = ?', t.id, roundId, body.requestId); if (old) return send(res, 200, eventProject(old));
      if (lockReason) { rejected(); return send(res, 409, { error: lockReason }); }
      const id = randomUUID(); const submittedAt = now.toISOString();
      const saved = one('SELECT files, version FROM event_drafts WHERE team_id = ? AND round_id = ?', t.id, roundId);
      const snapshot = identify ? body.findings : t.driver_id === p.id ? body.files : saved ? JSON.parse(saved.files) : pack.public.starter;
      const source = identify ? 'findings' : t.driver_id === p.id ? 'editor' : saved ? 'saved-draft' : 'starter';
      const receipt = { submittedBy: p.name, source, ...(source === 'editor' || source === 'saved-draft' ? { draftVersion: saved?.version ?? 0 } : {}) };
      run('INSERT INTO event_submissions (id, team_id, round_id, request_id, report, snapshot, submitted_at, status, receipt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, t.id, roundId, body.requestId, JSON.stringify(report), JSON.stringify(snapshot), submittedAt, 'pending', JSON.stringify(receipt));
      recordActivity(true, now);
      eventGrade(id); return send(res, 200, { id, submittedAt, status: 'pending', receipt });
    }
    if (path === '/api/ready' && req.method === 'POST') { if (typeof body.ready !== 'boolean') return send(res, 400, { error: 'Invalid ready state' }); run('UPDATE participants SET ready = ? WHERE id = ?', Number(body.ready), p.id); return send(res, 200, state(one('SELECT * FROM participants WHERE id = ?', p.id))); }
    if (path === '/api/driver' && req.method === 'POST') { if (t.driver_id !== p.id) return send(res, 403, { error: 'Only the driver can transfer control' }); if (!t.started) return send(res, 409, { error: 'Driver control can be passed after the activity starts' }); if (!validString(body.participantId, 100) || !one('SELECT id FROM participants WHERE id = ? AND team_id = ?', body.participantId, t.id)) return send(res, 400, { error: 'Invalid teammate' }); run('UPDATE teams SET driver_id = ? WHERE id = ?', body.participantId, t.id); return send(res, 200, state(p)); }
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
