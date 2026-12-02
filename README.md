<img src="assets/icon.svg" width="64" height="64" alt="">

# TechSTART December Debugging

For website development and rehearsal, start with the [website implementation plan](WEBSITE_IMPLEMENTATION_PLAN.md).

## Local demo

Run `npm install` and `npm run dev` with Node.js 26. For the built site, run `npm run build` followed by `npm start`.

Open http://127.0.0.1:5173/ and join with `TECHSTART-DEMO` and test participant details. Use three independent browser sessions to mark three teammates ready. Open http://127.0.0.1:5173/?host=1, sign in with the facilitator secret printed in the server terminal, and start the team.

This loopback demo persists to local SQLite. Round 1 uses a synthetic starter, and accepted reports appear as grading pending. Run `npm test` for the local workflow checks.

Created in [T3 Code](https://t3.codes).
# Local authored pilot

Build the frontend and the isolated grader with `npm run build` and `docker build -t techstart-grader:local src/server/runner`. Docker Desktop must be running Linux containers. Place the verified Playwright v1.64.1 seccomp profile at `%TEMP%/techstart-playwright-v1.64.1-seccomp.json`, or set `PILOT_SECCOMP_PROFILE` to its path. The runner verifies its SHA-256 before each job.

In PowerShell, set `$env:PILOT_OPENS_AT='2026-12-19T07:10:00Z'` and `$env:PILOT_LOCKS_AT='2026-12-19T08:05:00Z'`, then run `npm run pilot`. Set these UTC timestamps for the rehearsal when running outside the event. The pilot uses `private/runtime/pilot.sqlite`; `DEBUG_DB_PATH` overrides it. The normal `npm run dev` and `npm start` remain synthetic. Keep the private organizer key in its existing `private/tier2/r1-kapestart-pos/key.json` location. The trusted local fixture check is `$env:TRUSTED_RUNNER_TEST='1'; node --test tests/server-runner.test.ts`.
