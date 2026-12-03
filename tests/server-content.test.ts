import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const hasKeys = existsSync('private/tier1');

// The grader runs checks in an isolated world, where page script globals are invisible.
// Flag `window.` and bare reads of known script globals; skip DOM lookups such as '#total' or data-tip=.
function readsPageGlobal(check: string): boolean {
  return /\bwindow\.|(?<![-#.'"\w$])(tasks|prices|total|LIMIT|currentFilter|tip)\s*[=.(]/.test(check);
}

function allChecks(): string[] {
  const checks: string[] = [];
  for (const tier of [1, 2, 3]) {
    const dir = join('private', `tier${tier}`);
    for (const round of readdirSync(dir)) {
      const keyPath = join(dir, round, 'key.json');
      if (!existsSync(keyPath)) continue;
      const key = JSON.parse(readFileSync(keyPath, 'utf8'));
      for (const bug of key.bugs ?? []) {
        if (typeof bug.check === 'string') checks.push(bug.check);
      }
    }
  }
  for (const guided of ['private/tier1/r4-iskolib/guided-checks.json', 'private/tier1/r5-hatipay/guided-checks.json']) {
    checks.push(...Object.values(JSON.parse(readFileSync(guided, 'utf8')) as Record<string, string>));
  }
  return checks;
}

for (const tier of [1, 2, 3]) {
  test(`tier ${tier} content passes the contract validator`, { skip: !hasKeys }, () => {
    const out = execFileSync(process.execPath, ['tools/validate-tier.mjs', String(tier)], { encoding: 'utf8' });
    assert.match(out, /5 rounds checked; 0 failure\(s\)/);
  });
}

test('no check reads page script globals', { skip: !hasKeys }, () => {
  const flagged = allChecks().filter(readsPageGlobal).length;
  assert.equal(flagged, 0, `${flagged} check(s) read page script globals`);
});

test('the page-global matcher flags global reads and ignores DOM lookups', () => {
  assert.equal(readsPageGlobal('return tasks.length > 0;'), true);
  assert.equal(readsPageGlobal('return window.total === 5;'), true);
  assert.equal(readsPageGlobal("document.querySelector('#total')"), false);
});
