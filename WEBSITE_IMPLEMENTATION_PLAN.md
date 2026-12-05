# Debug Detectives website implementation plan

Use this plan to build, test, or rehearse the December 19 workshop. The organizer approved the event rules on December 2. All implementation checkboxes start open. Inspect the checkout before selecting a task, then record the change, the verification result, and anything the next agent needs.

The [phased build plan](docs/superpowers/plans/2026-12-02-debug-detectives-luna.md) defines the initial TechSTART design, subagent assignments, and phase gates.

**First playable milestone.** On a staging URL, two browsers join the same team, pass driver control, submit a real Tier 2 Round 1 fix with a Case Report, and see the server-scored result on the host dashboard. Implement that path before expanding to the other fourteen variants.

**Starting point.** This repository started with a README and an icon. The separate core repository is a reference for its editor, sandbox, lobby, and facilitator views. Its 45-minute timer, five-seat teams, private editors, and 1,000-point rubric differ from the event rules. [Reviewed core revision](https://github.com/jn-kye/debug-detectives-core/tree/aea0396d8f0d4db52bc96abcf3fce29c2375c8c3)

Content authors use the organizer's December 2 Gemini handoff and Hands-On Activity Plan for the exact exercises. Request the organizer copy when authoring a tier. Platform work can proceed from this document. Keep answers and private grader fixtures outside this public repository.

## Approved event behavior

- Event day is December 19. The hands-on window is 3:05–4:05 PM PHT (07:05–08:05 UTC). Round openings are 3:10, 3:17, 3:26, 3:37, and 3:49 PM. Round 5's speed window ends at 4:01 PM. Staff review results from 4:05–4:20 PM. The showcase runs from 4:20–4:45 PM.
- Expect 80?120 participants. Organizers handle attendance and tier placement outside the site. Scores of 1–5, 6–8, and 9–10 map to Tiers 1, 2, and 3. Teams have five to eight members. A unique team code selects the assigned team and tier. Participants enter a name and registration email. The site does not compare either with a roster.
- The lobby shows who has joined and is ready. The lobby driver can start the activity when at least four members have joined and everyone is ready. The facilitator can start a team with three ready members. A participant can join late with the same code while the team has room. The shared schedule controls when cases open, even if a team starts late.
- The five apps are KapeSTART POS, TechSTART To-Do, EventPass, IskoLib, and HatiPay. Each tier has 19 planted bugs, distributed 5/4/4/3/3. Tier 1 identifies symptoms in R1–R3 and unlocks guided fixes by identifying symptoms in R4–R5. Tiers 2–3 edit HTML, CSS, and vanilla JS in all five rounds. Tier 3 starter bugs produce incorrect behavior without syntax or console errors.
- One driver edits the shared draft at a time and can pass control. Teammates can inspect the preview and document findings. Each round requires an ungraded Case Report. For Tier 1 identification, collect the location, symptom, and expected versus actual behavior. For coding rounds, collect cause, fix, and prevention habit. Coding submissions also include a code snapshot. Rounds stay open after their speed windows. The last valid submission per team and round before the 4:05 PM lock replaces earlier submissions, including its timestamp.

The problem-set sidebar unlocks rounds in order for each team. The next set requires a recorded submission for the current set and its own scheduled opening time. Submitted sets remain available for review and revision through the event-wide submission deadline.

## Recommended architecture and ownership

Use one HTTPS site with a participant entry page, a team workspace, and authenticated host controls. A practical baseline is a React/TypeScript frontend served by a Node.js API on Azure App Service with Azure Database for PostgreSQL Flexible Server. Treat the Azure service, region, sizing, and budget as deployment decisions pending a subscription check and load evidence. Microsoft documents [App Service integration with Azure databases](https://learn.microsoft.com/en-us/azure/app-service/tutorial-connect-msi-azure-database).

Create the shared app and event rules once. Give content owners one tier pack each, with a stable contract for round IDs, starter HTML/CSS/JS, prompts, and optional clue IDs. Keep organizer-only answers, clue text, and grader checks in server-only assets. Keep the detailed planted-bug inventory out of public release material before the workshop. Use the upstream editor, preview, and visual patterns as references. Confirm reuse rights before copying upstream code. Replace upstream session slots, per-tier deployments, client grading and host passcode, private editors, and 1,000-point scoring.

Organize implementation around participant UI, host UI, server rules and data, tier content, and an isolated grading runner. Keep persistent workshop state in PostgreSQL. Start with team-scoped polling or an existing live transport if it meets the rehearsal load. Either way, reload the authoritative snapshot when reconnecting. Keep the API stateless across app restarts.

## Build order and acceptance

### 1. Establish one event and a staging environment

- [ ] Set up the application, build and test commands, and versioned DB migrations. Store schedule timestamps server-side in UTC and present them in PHT. Add an event configuration covering five round windows, score weights, and the final lock. Use a controllable clock for tests.
- [ ] Add event, team, participant session, draft, submission, grading result, and round penalty records. Keep submissions as immutable snapshots with a current valid version per team and round. Never depend on browser time or browser-supplied points.
- [ ] Build and deploy a staging slice with a real tier round. Confirm that users can reach the join page, workspace, and authenticated host page through the same URL. Keep demo and live data separate.

### 2. Implement enrollment, lobby, and driver ownership

- [ ] Give hosts a way to create teams, assign a tier, distribute a code privately, and revoke or replace a compromised code. Use random codes, rate-limit joins, and issue team-scoped sessions. Collect only the planned identity fields and keep emails, team codes, and reports off projected views.
- [ ] Claim seats atomically so concurrent joins cannot create a ninth member. Refresh and reconnect restore the same seat. Provide a host recovery action for a stale seat. Test the cap, ready state, three-person override, late joining, and separation between teams and tiers.
- [ ] Store driver ownership and draft version on the server. Transfer control atomically and reject saves from the previous driver or against a stale revision. Give the facilitator a recovery action if the driver disconnects. Test ownership transfer, concurrent saves, reload, and reconnect in separate browser sessions.

### 3. Build the three participant paths and all 15 exercises

- [ ] Ship a lobby, round selector, visible timer, preview, Case Report, and submission status. Before a round opens, show its start time. After it opens, let teams return to it until the event lock. Show what was last saved and submitted, and distinguish draft edits from a recorded submission.
- [ ] Tier 1 R1–R3 shows preview and symptom reporting. Give grading structured fields for the target and symptom so the ungraded prose isn't the accuracy input. Tier 1 R4–R5 unlocks each guided clue independently as the symptom is confirmed. Tiers 2–3 show the editor and console throughout.
- [ ] Run preview code in an isolated sandbox with bounded logging, network restrictions, and a recovery action for unresponsive previews. Keep starter, saved draft, and submitted snapshot distinct. Resetting the preview must not discard the saved draft.
- [ ] Author five starter variants per tier from Gemini's problem sets. For every listed bug, verify the intended symptom, that the reference fix passes, that alternate correct fixes can pass where applicable, and that one planted defect does not make later checks impossible to reach. Verify Tier 3 starters produce no unexpected console or syntax errors. Rehearse Round 1's five bugs and report in seven minutes.

### 4. Implement submission, grading, and ranking

- [ ] Accept a team submission only for an opened round before the server lock. Require the report and the applicable snapshot. Allow partial work. On a retry with the same request ID, return the existing submission timestamp. Invalid requests cannot replace earlier valid work. Define the cutoff as acceptance before 4:05 PM, with received submissions still eligible if grading finishes afterward.
- [ ] Grade each planted bug independently against organizer criteria. Use server-side rules for symptom matches and a separate restricted runner for submitted code. Keep the runner isolated from the API, credentials, private network, and persistent data, with execution and resource limits. Deliver clue text only after the server records the unlock. Do not include organizer checks or solutions in the client bundle.
- [ ] Keep the latest valid submission authoritative even if graders finish out of order. Do not award points for intermediate runs. Store grading status so a facilitator can distinguish pending, graded, and failed checks and retry failed jobs without changing submission time.
- [ ] Implement `accuracy = 0.8 × round weight × fraction correct` and `speed = 0.2 × round weight × fraction correct × clamp(1 − elapsed / speed window, 0, 1)`. Round score is accuracy plus speed minus that round's penalties, floored at zero. Use weights 10/15/20/25/30. Rank by total score and then total accuracy points before penalties. Share exact ties. Use a consistent precision for ranking and display.
- [ ] Test scoring boundaries. For Round 2's 15 points, three correct out of four at the halfway mark earns 10.125 before penalties. A fully correct submission after its speed window earns 12. An incorrect submission earns zero. Test replacement, duplicate requests, separate rounds, and the 4:05 PM cutoff. Count valid R1–R4 submissions, including partial work, toward the 80% team completion metric.

### 5. Give facilitators a rehearsal and event runbook

- [ ] Provide authenticated controls for team setup, ready overrides, driver recovery, and progress by tier. Show submitted versus graded status, the completion metric, and a projection-safe leaderboard. Keep a private export of scores and submission references so staff can reconcile the final results.
- [ ] Prepare the fallback form and a host-only intake path. Route fallback records through the same report, snapshot, and grading rules. Verify receipt times before granting speed points. Accuracy-only fallback is available when time cannot be verified. Record which submission is used and why. Agree on outage handling and eligibility before announcing the rules to participants.
- [ ] Rehearse December 10–11, using separate staging data. Exercise 250 simultaneous participant sessions with joins, draft saves, a burst near a round boundary, final submissions, reconnects, and host views. Record latency, errors, grading backlog, and any lost or duplicated submissions. Set explicit latency and backlog thresholds with Tech-Ed before the test. Confirm results can be prepared during the 15-minute review window.
- [ ] Before the event, assign staff for Azure, grading, facilitation, and fallback intake. Confirm Zoom capacity, run the browser flow on Chrome, Edge, and Firefox, verify the production release and health checks, and rehearse rollback without discarding accepted submissions. Switch to the fallback when the event lead determines the app cannot accept submissions reliably.

## Decisions to close before the dry run

| Decision | Suggested owner | What must be settled |
| --- | --- | --- |
| Azure subscription, region, budget, and sizing | Deployment lead | Confirm access, cost, staging and production resources, and capacity from rehearsal. |
| Penalty triggers and values | Workshop lead | Publish the rules before play. Preserve penalties on the round that incurred them even after a resubmission. |
| Report submission authority and fallback eligibility | Workshop lead and facilitator lead | Decide which team roles can submit and how staff validate deadlines when receipt times are missing. |
| Exercise checks and protected content | Tier owners | Approve reference fixes, test cases, hint text, and the release boundary for all 15 variants. |
| Data access and retention | Event lead | Decide who can view emails, reports, and snapshots, and when to remove or archive them. |

## Passing work to the next agent

Record which milestone and tier/round you touched, the commit or paths, and the exact command or user flow that passed. Identify whether the evidence came from local tests, two independent browser sessions, Azure staging, or a rehearsal with participants. Include failed or skipped checks with their reason. A successful build alone cannot establish multiplayer correctness, scoring fairness, or the capacity of the deployed site.
