import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { request } from 'node:http';
import { createApp } from '../src/server/app.ts';
import type { LoadedRound } from '../src/server/runner/index.ts';
import { ROUNDS, scheduleFrom, type RoundId } from '../src/shared/rounds.ts';

test('hosted event isolates demo data and permits a shared-IP join burst', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hosted-'));
  const dbPath = join(dir, 'event.sqlite');
  const demo = createApp({ dbPath, hostSecret: 'secret' });
  demo.close();
  const db = new DatabaseSync(dbPath);
  db.prepare('INSERT INTO participants VALUES (?, ?, ?, ?, ?, ?)').run('legacy', 'demo', 'Legacy', 'legacy@example.test', 0, 'legacy-session');
  db.close();
  const starter = { html: '', css: '', js: '' };
  const rounds = Object.fromEntries(ROUNDS.map((round, index) => {
    const pack: LoadedRound = {
      public: { id: round.id, app: round.id, tier: 2, round: index + 1, mode: 'code', bugCount: round.bugCount, brief: '', starter },
      private: { criteria: [], match: () => undefined, grade: async () => 0 },
    };
    return [round.id, pack];
  })) as Record<RoundId, LoadedRound>;
  const packs = { 1: rounds, 2: rounds, 3: rounds };
  const app = createApp({ dbPath, hostSecret: 'secret', publicOrigin: 'https://event.example.test', event: { schedule: scheduleFrom(new Date('2026-12-19T07:10:00Z')), packs, clock: () => new Date() } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  const call = (path: string, body?: unknown, headers: Record<string, string> = {}) => new Promise<{ status: number; cookie: string; body: string }>((resolve, reject) => {
    const req = request(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { host: 'event.example.test', ...(body === undefined ? {} : { origin: 'https://event.example.test', 'content-type': 'application/json' }), ...headers } }, res => {
      let raw = ''; res.on('data', chunk => { raw += chunk; }); res.on('end', () => resolve({ status: res.statusCode ?? 0, cookie: res.headers['set-cookie']?.[0] ?? '', body: raw }));
    });
    req.on('error', reject); req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  try {
    assert.equal((await call('/api/state', undefined, { cookie: 'dd_session=legacy-session' })).status, 401);
    assert.equal((await call('/api/join', { code: 'TECHSTART-DEMO', name: 'Legacy', email: 'legacy@example.test' })).status, 404);
    const host = await call('/api/host', undefined, { authorization: 'Bearer secret' });
    assert.deepEqual(JSON.parse(host.body).teams, []);
    assert.equal((await call('/api/host', undefined, { host: 'wrong.example.test', 'x-forwarded-host': 'event.example.test' })).status, 403);
    assert.equal((await call('/api/join', {}, { origin: 'https://wrong.example.test' })).status, 403);
    for (let team = 0; team < 9; team++) {
      const created = await call('/api/host/teams', { label: `Team ${team}`, tier: 2 }, { authorization: 'Bearer secret' });
      const { code } = JSON.parse(created.body) as { code: string };
      for (let seat = 0; seat < 8; seat++) {
        const response = await call('/api/join', { code, name: `Member ${seat}`, email: `member${seat}@example.test` });
        assert.equal(response.status, 200);
        assert.match(response.cookie, /; Secure/);
      }
      assert.equal((await call('/api/join', { code, name: 'Extra member', email: 'extra@example.test' })).status, 409);
    }
    const login = await call('/api/host/login', { secret: 'secret' });
    assert.match(login.cookie, /; Secure/);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); app.close(); rmSync(dir, { recursive: true, force: true }); }
});
