import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server/app.ts';

test('large valid code survives split UTF-8 chunks while request limits remain bounded', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'request-size-'));
  const dbPath = join(dir, 'event.sqlite');
  const files = { html: 'é'.repeat(99999), css: '\u0000'.repeat(99999), js: '界'.repeat(99999) };
  const app = createApp({ dbPath, hostSecret: 'secret', pilot: { title: '', brief: '', starter: files, opensAt: new Date(0), locksAt: new Date('2100-01-01'), clock: () => new Date(), grade: async () => 1 } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); app.close(); rmSync(dir, { recursive: true, force: true }); });
  const joinResponse = await fetch(`${base}/api/join`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ code: 'TECHSTART-DEMO', name: 'Player', email: 'player@example.test' }) });
  const cookie = joinResponse.headers.get('set-cookie')!.split(';')[0];
  const joined = await joinResponse.json() as any;
  const db = new DatabaseSync(dbPath);
  db.prepare('UPDATE teams SET started = 1, driver_id = ? WHERE id = ?').run(joined.me.id, 'demo');
  db.close();
  const payload = Buffer.from(JSON.stringify({ expectedVersion: 0, files }));
  const split = payload.indexOf(Buffer.from('é')) + 1;
  const saved = await new Promise<{ status: number; data: any }>((resolve, reject) => {
    const req = request(`${base}/api/draft`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json', cookie } }, res => {
      const chunks: Buffer[] = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => resolve({ status: res.statusCode!, data: JSON.parse(Buffer.concat(chunks).toString()) }));
    });
    req.on('error', reject); req.write(payload.subarray(0, split)); setImmediate(() => req.end(payload.subarray(split)));
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.draft.files, files);
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { origin: base, 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
  const submitted = await post('/api/submit', { requestId: 'large', roundId: 'r1', files, report: { cause: 'cause', fix: 'fix', prevention: 'prevention' } });
  assert.equal(submitted.status, 200);
  const submissionId = ((await submitted.json()) as { id: string }).id;
  const stored = new DatabaseSync(dbPath);
  const snapshot = stored.prepare('SELECT files FROM pilot_grades WHERE submission_id = ?').get(submissionId) as { files: string };
  stored.close();
  assert.deepEqual(JSON.parse(snapshot.files), files);
  assert.equal((await post('/api/ready', { ready: true, padding: 'x'.repeat(131072) })).status, 413);
  assert.equal((await post('/api/draft', { expectedVersion: 1, files: { ...files, html: 'x'.repeat(100001) } })).status, 400);
  assert.equal((await post('/api/draft', { padding: 'x'.repeat(2 * 1024 * 1024) })).status, 413);
});
