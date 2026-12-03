# Tier Content Integration Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove that the 15 redesigned problem apps (commit `2ab044f` on `tier3-problem-sets`) work end to end inside the Debug Detectives site: they load, preview, and grade the same way they do in the authoring harness, and they reach staging without leaking keys.

**Architecture:** The site already consumes the content. `loadRound()` in `src/server/runner/index.ts` reads `content/tierN/<folder>/` and `private/tierN/<folder>/key.json` (plus `guided-checks.json` for Tier 1 R4 and R5). `src/server/main.ts` loads all 15 packs in `--event` mode. The client renders the starter with `previewDocument()` in a `sandbox="allow-scripts"` srcdoc iframe, 1024px wide. The Docker grader (`src/server/runner/worker.mjs`) runs each check in a fresh 1024x768 Playwright page, in an isolated world. This plan closes the gaps between that path and the authoring checks: the grader's fonts, motion, and isolated world; the preview's height; validation gates; and how keys are delivered.

**Tech Stack:** Node 24 `node --test`, TypeScript, React 19 + Vite, Docker Desktop (Linux containers) with `techstart-grader:local` (Playwright 1.64.1), and the repo tools `tools/validate-tier.mjs` and `tools/build-check-harness.mjs`.

**Spec:** [WEBSITE_IMPLEMENTATION_PLAN.md](../../../WEBSITE_IMPLEMENTATION_PLAN.md) section 3 (all 15 exercises) and section 4 (grading), plus [content/CONTRACT.md](../../../content/CONTRACT.md).

## Global Constraints

- Each tier has 19 planted bugs, distributed 5/4/4/3/3 across `r1-kapestart-pos`, `r2-techstart-todo`, `r3-eventpass`, `r4-iskolib`, `r5-hatipay`.
- Answers, keys, `guided-checks.json`, and grader fixtures stay under the git-ignored `private/` and never enter the client bundle or the public repo.
- Checks test behavior. A check returns `true` only when its own bug is fixed, and alternate correct fixes must pass.
- Tier 3 starters throw no syntax or console errors. No starter throws at load.
- The grading viewport is 1024x768. The participant preview iframe is `width: 1024px` with height `clamp(22rem, 55vh, 36rem)` (310px on narrow screens).
- The preview CSP is `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:`. Content may use only inline SVG, CSS, and `data:` images.
- Another session owns `src/` and `tests/` and has uncommitted work there. Coordinate before editing those paths, and never commit that session's files as part of this plan.

## Review Focus

1. **Font metrics in the grader.** Linux Chromium in Docker lacks Windows fonts (Rockwell, Candara, Bahnschrift), so text-geometry checks (`t1-r4-b1` title clip, `t1-r5-b1` LIVE badge overlap) can flip. Task 1 runs the real grader; Task 2 pins fonts if it flips.
2. **Entrance animations during checks.** The grader evaluates checks right after `load`, while CSS entrance transforms may still be running, so geometry checks can read mid-animation boxes. Task 2 makes the grader request reduced motion, which every redesigned stylesheet honors.
3. **Isolated-world checks.** The worker runs checks in `Page.createIsolatedWorld`, so a check that reads page globals (`tasks`, `total`) silently returns false. None do today. Task 3 adds a gate that rejects `window.` and known script globals in checks.
4. **Tier 1 targets below the preview fold.** The redesigned headers are taller, and at 352–576px of preview height some Tier 1 targets (the KapeSTART total, the Place Order button) need scrolling. Task 4 measures every target and decides between a taller frame and scrolling.
5. **Keys missing on staging.** `loadRound()` throws when `private/.../key.json` is absent, so event mode fails to boot. Task 5 delivers keys out of band and adds a boot check.

---

### Task 1: Run the real grader against all 15 packs

**Files:**
- Test (existing, gated): `tests/server-runner.test.ts`, `tests/server-guided-runner.test.ts`

**Interfaces:**
- Consumes: `loadRound(tier, roundId, profile)` and `grade(files, checks, profile)` from `src/server/runner/index.ts`; image `techstart-grader:local`; seccomp profile at `%TEMP%/techstart-playwright-v1.64.1-seccomp.json` (present).
- Produces: a pass/fail table per check, which Task 2 consumes.

- [ ] **Step 1:** Start Docker Desktop in Linux-container mode. Run `docker version --format '{{.Server.Version}}'`. Expected: a version string, not `failed to connect`.
- [ ] **Step 2:** Run `npm run build` and `docker build -t techstart-grader:local src/server/runner`. Expected: both exit 0.
- [ ] **Step 3:** Run `TRUSTED_RUNNER_TEST=1 node --test tests/server-runner.test.ts tests/server-guided-runner.test.ts`. Expected: `fail 0`, `skipped 0`. Today, without the flag, 4 tests skip.
- [ ] **Step 4:** For any failure, record tier, round, bug id, and whether the starter scored a false pass or the reference fix scored a false fail. Hand the list to Task 2. Do not edit the content until Task 2 decides the fix.

### Task 2: Make grader results match the authoring harness

**Files:**
- Modify: `src/server/runner/worker.mjs` (the `browser.newPage({...})` options)
- Modify, only if Task 1 shows font flips: `src/server/runner/Dockerfile`
- Test: `tests/server-guided-runner.test.ts`

**Interfaces:**
- Consumes: the failure list from Task 1.
- Produces: a grader whose verdicts equal the harness matrix (the starter fails every check; each fix passes only its own check; all fixes pass all checks).

- [ ] **Step 1:** Add `reducedMotion: 'reduce'` to the `browser.newPage` options in `worker.mjs`, next to `viewport` and `serviceWorkers`. Every redesigned `style.css` turns off its motion under `prefers-reduced-motion: reduce`, so this freezes the entrance transforms before checks measure geometry.
- [ ] **Step 2:** Rebuild the image and rerun Task 1 Step 3. Expected: `fail 0`.
- [ ] **Step 3:** If a text-geometry check still fails only in Docker, install one metric-stable font family in the Dockerfile (`fonts-dejavu-core`, already in Debian) and give the affected round's stylesheet a fallback stack that ends in it. Rerun `node tools/validate-tier.mjs 1` (expected `0 failure(s)`) and Task 1 Step 3 (expected `fail 0`). Decision: fix the environment first. Change a check only when the bug's visible symptom is intact and the check measured the wrong thing.
- [ ] **Step 4:** Commit `worker.mjs` and, if changed, `Dockerfile` with message `fix: grade with reduced motion so checks read settled layout`.

### Task 3: Add a content gate to the app's test suite

**Files:**
- Create: `tests/server-content.test.ts`
- Modify: `package.json` (add a script)

**Interfaces:**
- Consumes: `node tools/validate-tier.mjs <tier>` (prints `Summary: 5 rounds checked; 0 failure(s)` on success) and `private/tierN/*/key.json`.
- Produces: `npm run check:content`. The check runs inside `npm test` whenever `private/` exists and skips otherwise, so a public CI run without keys stays green.

- [ ] **Step 1:** Write the tests:

```ts
const hasKeys = existsSync('private/tier1');
for (const tier of [1, 2, 3]) {
  test(`tier ${tier} content passes the contract validator`, { skip: !hasKeys }, () => {
    const out = execFileSync(process.execPath, ['tools/validate-tier.mjs', String(tier)], { encoding: 'utf8' });
    assert.match(out, /5 rounds checked; 0 failure\(s\)/);
  });
}
test('checks never read page globals (grader runs them in an isolated world)', { skip: !hasKeys }, () => {
  // every key.json check and guided-checks.json value
  for (const check of allChecks()) assert.doesNotMatch(check, /\bwindow\.|\b(tasks|prices|total|LIMIT|currentFilter|tip)\s*[=.(]/);
});
```

- [ ] **Step 2:** Run `node --test tests/server-content.test.ts`. Expected: 4 pass on a machine with `private/`. To prove the gate bites, temporarily add `window.x;` to one check and confirm a FAIL, then revert.
- [ ] **Step 3:** Add `"check:content": "node tools/validate-tier.mjs 1 && node tools/validate-tier.mjs 2 && node tools/validate-tier.mjs 3"` to `package.json` scripts. Run `npm test`. Expected: `fail 0`.
- [ ] **Step 4:** Commit `tests/server-content.test.ts` and `package.json` with message `test: gate tier content in npm test`.

### Task 4: Fit Tier 1 targets to the workspace preview

**Files:**
- Modify (decision-dependent): `src/client/style.css:552` (`.preview-frame` height) or the affected `content/tier1/<round>/style.css`
- Test: manual check in two browsers, recorded in the handoff

**Interfaces:**
- Consumes: `targets[].selector` from each `content/tier1/*/round.json`.
- Produces: every Tier 1 target visible in the preview, or reachable with one scroll and labeled in the brief.

- [ ] **Step 1:** Run `npm run dev`, join a Tier 1 team, and open each of R1–R5. For every target selector, run `frames[0].document.querySelector(sel).getBoundingClientRect().top` in the preview iframe's devtools console. Record which tops exceed the frame height (576px at 1080p, 352px at the clamp floor).
- [ ] **Step 2:** Decision: if any target sits more than one frame height down, raise `.preview-frame` to `height: clamp(28rem, 70vh, 48rem)` for Tier 1 only (the Tier 1 workspace already puts the preview first). Otherwise leave the CSS alone, because a single scroll is part of inspecting. Do not shrink the app headers, because that can disturb the planted layout bugs.
- [ ] **Step 3:** Re-run Step 1 at 1366x768 and 1920x1080. Expected: every target reachable. Rerun `node tools/validate-tier.mjs 1`. Expected: `0 failure(s)`.
- [ ] **Step 4:** Commit only the file you changed, with message `fix: keep Tier 1 targets reachable in the preview`.

### Task 5: Merge, deliver keys, and rehearse

**Files:**
- No source changes beyond a boot check, if one is missing: `src/server/main.ts` must fail fast with `Missing private key for tierN/<folder>` (owned by the website session).

**Interfaces:**
- Consumes: branches `tier1-problem-sets` (`f47ab6b`) → `tier2-problem-sets` (`98fa704`) → `tier3-problem-sets` (`2ab044f`, which contains both earlier branches plus the website pilot `1177521`); `tools/rehearse-event.mjs`.
- Produces: a staging deployment that boots `npm run event` with all 15 packs.

- [ ] **Step 1:** Once the website session commits its working tree, open one PR from `tier3-problem-sets` into `master`. Run `npm test` and `npm run check:content` on the merge result. Expected: `fail 0` and three `0 failure(s)` lines.
- [ ] **Step 2:** Copy `private/tier1..3/` to staging out of band (Azure Key Vault secret files or a locked-down App Service file share), never through git or the build artifact. Keep an encrypted offline backup; today the only copy of the keys is this laptop.
- [ ] **Step 3:** On staging, run `EVENT_R1_OPENS_AT=<now+2min UTC> DEBUG_DB_PATH=private/runtime/rehearsal.sqlite npm run event`. Expected: the server boots, and the host page lists 3 tiers × 5 rounds.
- [ ] **Step 4:** Run `node tools/rehearse-event.mjs`. Then, from two browsers, submit each tier's R1 reference fix and confirm the host dashboard shows 5/5. Record the evidence source (local, two browsers, or Azure staging), as the website plan's handoff rules require.
- [ ] **Step 5:** During the December 10–11 dry run, open the Tier 1 R4 and R5 previews on a Mac or Chromebook. Confirm the clipped title and the LIVE overlap are visible there, and record the result.

## Status (2026-12-03)

Evidence comes from local runs on Windows with Docker Desktop 29.10.1. None of it comes from Azure staging or a session with participants.

| Task | Result |
| --- | --- |
| 1. Real grader on 15 packs | Done. `TRUSTED_RUNNER_TEST=1 node --test tests/server-runner.test.ts tests/server-guided-runner.test.ts`: pass 7, fail 0, skipped 0, exit 0. |
| 2. Grader parity | Done in `3c744e1` (`reducedMotion: 'reduce'` in `worker.mjs`). Step 3 was not needed: no font flips in the Linux container. |
| 3. Content gate | Done in `f312b38`. `node --test tests/server-content.test.ts`: pass 5, fail 0, skipped 0. `npm test`: fail 0 (4 Docker-gated skips). |
| 4. Tier 1 targets in the preview | Measured at 1024x576 outside the app. The tallest page is 998px; no target starts below 1152px. Nine targets need one scroll at the largest frame. Per Step 2, the preview CSS is unchanged. At the 352px floor, the To-Do counter (top 784) and the EventPass Book button (top 751) need two scrolls. |
| 5. Merge, keys, rehearse | Local part done. `node tools/rehearse-event.mjs --smoke`: exit 0, errors 0, failed 0, missing 0, duplicate 0, persistence verified, but `provisionalPass: false`, because the `export` stage p95 is 2006ms against the 1000ms provisional target. `npm run event` booted all 15 packs on a spare port and served HTTP 200. Still open: Step 1 (PR to `master` after the website session commits), Step 2 (keys to staging; no staging exists yet), Step 3 on Azure, and Step 5 (Mac/Chromebook font check at the December 10–11 dry run). |

Next agent: the `export` p95 (grading 6 submissions through the serial Docker queue) is the only failing rehearsal number. Decide with Tech-Ed whether 1000ms applies to grade export, or whether the runner needs parallel workers, before the 250-session rehearsal.
