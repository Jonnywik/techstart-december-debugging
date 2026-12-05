<img src="assets/icon.svg" width="64" height="64" alt="">

# TechSTART December Debugging

For website development and rehearsal, start with the [website implementation plan](WEBSITE_IMPLEMENTATION_PLAN.md).

See the [Hands-On Activity Plan](HANDS_ON_PLAN.md) for the 60-minute workshop, Azure hosting, and tier problem sets.

## Local demo

Run `npm install` and `npm run dev` with Node.js 26. For the built site, run `npm run build` followed by `npm start`.

Open http://127.0.0.1:5173/ and join with `TECHSTART-DEMO` and test participant details. Use three independent browser sessions to mark three teammates ready. Open http://127.0.0.1:5173/?host=1, sign in with the facilitator secret printed in the server terminal, and start the team.

This loopback demo persists to local SQLite. Round 1 uses a synthetic starter, and accepted reports appear as grading pending. Run `npm test` for the local workflow checks.

Created in [T3 Code](https://t3.codes).
# Local authored pilot

Build the frontend and the isolated grader with `npm run build` and `docker build -t techstart-grader:local src/server/runner`. Docker Desktop must be running Linux containers. Place the verified Playwright v1.64.1 seccomp profile at `%TEMP%/techstart-playwright-v1.64.1-seccomp.json`, or set `PILOT_SECCOMP_PROFILE` to its path. The runner verifies its SHA-256 before each job.

In PowerShell, set `$env:PILOT_OPENS_AT='2026-12-19T07:10:00Z'` and `$env:PILOT_LOCKS_AT='2026-12-19T08:05:00Z'`, then run `npm run pilot`. Set these UTC timestamps for the rehearsal when running outside the event. The pilot uses `private/runtime/pilot.sqlite`; `DEBUG_DB_PATH` overrides it. The normal `npm run dev` and `npm start` remain synthetic. Keep the private organizer key in its existing `private/tier2/r1-kapestart-pos/key.json` location. The trusted local fixture check is `$env:TRUSTED_RUNNER_TEST='1'; node --test tests/server-runner.test.ts`.

## Local all-tier event

Build the app and Docker grader as above. Use the organizer's private keys for all 15 exercises and the private `guided-checks.json` files for Tier 1 Rounds 4 and 5. Run `npm run event`. It uses the December 19 schedule and stores state in `private/runtime/event.sqlite` by default. For a local rehearsal, set `EVENT_R1_OPENS_AT` to a UTC timestamp and use a separate database through `DEBUG_DB_PATH`. Rounds open relative to Round 1 and lock 55 minutes after it opens.

Use `/host` to create teams, start a team with three ready members, record eligible fallback work or penalties, and export private results. Use `/projection` from the signed-in facilitator session to show the per-tier leaderboard. The standard `npm test` suite runs without organizer files. Set `TRUSTED_RUNNER_TEST=1` for the private exercise and Docker grading checks.

New grades include per-bug verdicts in the facilitator's round details and private export. After correcting an organizer check, restart the event process to load the updated pack. In Event controls, regrade the affected tier and round. Regrading uses each team's selected submission and its original timestamp.

Rebuild the Docker grader after updating the worker. The opt-in To-Do grading matrix also requires the organizer's `private/tier3/r2-techstart-todo/grading-fixtures.json`. This file is only needed for testing.

Run `node tools/rehearse-event.mjs --smoke` for 12 sessions or `node tools/rehearse-event.mjs` for 250. The rehearsal uses a temporary SQLite database, loopback HTTP, and real Docker grading. It reports grading and restart results and exits nonzero when a provisional target fails.

### Facilitator recovery rehearsal

Download the [offline intake worksheet](public/facilitator-offline-intake.txt) before opening the event. Agree on a staff-controlled backup channel independent of the site. The event lead declares fallback and confirms time evidence or accuracy-only eligibility. The scheduled cutoff and speed windows still apply.

1. Have one team submit, then disconnect it before it sees the response. Use the team's submission history to confirm what the server accepted.
2. Disconnect a driver after saving. Use the round details to check the saved version, assign another driver, and compare the draft when the team reconnects.
3. Declare a rehearsal outage near cutoff, collect one backup submission, and enter it through Fallback intake on recovery. Confirm the selected receipt and resolve the incident.
4. Reverse an erroneous rehearsal penalty with a reason. After cutoff, review pending and failed grades, publish a standings snapshot, then open the projection and verify it shows the reviewed results.

## Hosted event

Set `EVENT_PUBLIC_ORIGIN` to the exact canonical HTTPS origin, for example `https://event.example.org`, and set `DEBUG_HOST_SECRET` and `DEBUG_DB_PATH` to a private secret and a persistent event database file. Run `npm run event` behind an HTTPS reverse proxy that preserves the public Host header and forwards traffic to the Node server. The app binds to all interfaces in this mode, so restrict direct access to the Node port to the proxy. Forwarded headers do not establish the request origin. The host secret is not printed in hosted mode. Use one app instance with an event-specific SQLite database on a durable local filesystem. The planned shared PostgreSQL deployment remains separate work.
