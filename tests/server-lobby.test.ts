import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createApp } from '../src/server/app.ts';

test('lobby profiles persist and reactions expire within their team', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'detectives-lobby-'));
  const dbPath = join(dir, 'lobby.sqlite');
  const app = createApp({ dbPath, hostSecret: 'test-host' });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const call = async (path: string, cookie?: string, body?: unknown) => {
    const response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { origin: base, 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const joinTeam = (name: string, code = 'TECHSTART-DEMO') => call('/api/join', undefined, { name, code, email: `${name}@example.test` });
  try {
    const host = await call('/api/host/login', undefined, { secret: 'test-host' });
    const other = await call('/api/host/teams', host.cookie, { label: 'Other', tier: 2 });
    const alice = await joinTeam('Alice');
    const bob = await joinTeam('Bob');
    const third = await joinTeam('Charlie');
    const outsider = await joinTeam('Dana', other.data.code);
    const profile = { nickname: '  Loop Scout  ', avatar: 'architect' };
    const update = (body: unknown) => call('/api/lobby/profile', alice.cookie, body);
    const react = (reaction: string) => call('/api/lobby/reaction', alice.cookie, { reaction });
    assert.equal((await call('/api/lobby/profile', undefined, profile)).status, 401);
    assert.equal((await update({ ...profile, nickname: 'x'.repeat(25) })).status, 400);
    assert.equal((await update({ ...profile, avatar: 'unknown' })).status, 400);
    assert.equal((await update(profile)).status, 200);
    assert.equal((await react('not-a-reaction')).status, 400);
    for (const reaction of ['happy', 'sad', 'crying', 'ready', 'angry', 'excited']) {
      assert.equal((await react(reaction)).status, 200, reaction);
    }
    const teammate = async () => (await call('/api/state', bob.cookie)).data.members.find(
      (member: { id: string }) => member.id === alice.data.me.id,
    );
    assert.deepEqual(await teammate(), { id: alice.data.me.id, name: 'Loop Scout', ready: false, nickname: 'Loop Scout', avatar: 'architect', reaction: 'excited' });
    assert.equal((await update({ ...profile, nickname: '' })).status, 200);
    assert.equal((await teammate()).name, 'Alice');
    assert.equal((await teammate()).reaction, 'excited');
    assert.equal((await update(profile)).status, 200);
    const hostView = await call('/api/host', host.cookie);
    assert.equal(hostView.data.teams.find((team: { id: string }) => team.id === 'demo').members[0].name, 'Alice');
    assert.equal((await call('/api/state', outsider.cookie)).data.members.length, 1);

    const db = new DatabaseSync(dbPath);
    try {
      db.prepare('UPDATE lobby_profiles SET reacted_at = ? WHERE participant_id = ?').run(Date.now() - 60_000, alice.data.me.id);
    } finally {
      db.close();
    }
    assert.equal((await teammate()).reaction, undefined);
    for (const player of [alice, bob, third]) assert.equal((await call('/api/ready', player.cookie, { ready: true })).status, 200);
    assert.equal((await react('happy')).status, 200);
    assert.equal((await call('/api/host/start', host.cookie, { teamId: 'demo' })).status, 200);
    assert.equal((await teammate()).nickname, 'Loop Scout');
    assert.equal((await teammate()).avatar, 'architect');
    assert.equal((await teammate()).reaction, undefined);
    assert.equal((await react('happy')).status, 409);
    assert.equal((await update(profile)).status, 409);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
