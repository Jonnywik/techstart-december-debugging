# Debug Detectives phased implementation plan

> Use the T3 `orchestrate` and `t3-agent-mesh` skills. Terra owns implementation. Luna or Hydrogen independently verifies, reviews, and diagnoses failures. Phase and task checkboxes track implementation.

**Goal.** Deliver one browser-based TechSTART workshop site for participants and facilitators by December 19, 2026.

**Architecture.** Build one React and TypeScript frontend with a Node.js API, PostgreSQL for persistent event state, and an isolated code runner. Start with team-scoped polling and a fresh server snapshot on reconnect. Use Azure staging for the pilot and load rehearsal. Select the Azure region, capacity, and host sign-in configuration with the deployment lead.

**Specification.** Use the [approved website plan](../../../WEBSITE_IMPLEMENTATION_PLAN.md) for event rules and acceptance. Use the organizer-approved December 2 handoff and Hands-On Activity Plan for exercise authoring. Use Obsidian's `Projects/TechSTART/TechSTART.md` and `Projects/TechSTART/TechSTART December - Debug Detectives.md` for workshop identity, audience, and teaching flow.

## Review of the existing plan

- The checkout contains the implementation plan, README, and an icon as tracked project assets. Phase 1 establishes the application and test commands.
- The Obsidian December note documents the earlier CodePen workflow, teams of five or six, and a 75-minute block. The repo plan records the approved website flow, teams of five to eight, and a 3:05–4:05 PM PHT hands-on window followed by a 15-minute staff review. Use those approved values in the site and reconcile facilitator copy before rehearsal.
- The build order needs a dependency change. The first playable round requires a small lobby, editor, submission and scoring path, and host view. Build those together for Tier 2 Round 1 before filling out the other fourteen variants.
- The local Hands-On Activity Plan contains the detailed planted-bug inventory. Keep it in organizer-controlled material and use fabricated defects for public test fixtures. Follow the local tier content contract at `content/CONTRACT.md` for participant-safe starters in `content/` and organizer keys under ignored `private/`. Confirm upstream reuse rights before copying any components.

## Initial design

Use **TechSTART by START-DOST** as the text identity and **Debug Detectives** as the workshop title. The Obsidian hub describes a national online workshop for DOST scholars and other student learners. The December brief supplies the five-step debugging loop. Apply it through the actual workflow: inspect the app, make and test a change, then record the finding. Keep a short version of the loop in workspace help.

The provisional palette uses deep blue ink `#102A43`, blue-gray canvas `#F2F7FA`, white work surfaces `#FFFFFF`, action blue `#075985`, amber `#FBBF24` for time warnings with dark text, and deep red `#9F1239` for errors. Use Atkinson Hyperlegible Next for interface text and IBM Plex Mono for code and console output, with local font fallbacks. These are proposed event colors and typefaces. Use a START-DOST logo only after organizers provide an approved asset.

| Surface | First design |
| --- | --- |
| Join and lobby | Keep the event title and the left-aligned `Join your team` form above the fold. Ask for team code, name, and registration email. In the lobby, show assigned tier, teammates, ready state, and the first scheduled opening in PHT. |
| Participant workspace | A compact, sticky header shows team, current round, time, and driver. The five-case rail shows which rounds are locked, open, or submitted. Desktop places the editor and live app preview side by side with a console drawer and a reachable Case Report. On narrow screens, switch panels with keyboard-accessible tabs while keeping round and submission actions visible. Fit or scroll the preview panel while preserving the starter's 1024 px internal viewport. |
| Tier 1 workspace | Put the live app preview first. Provide labeled location, symptom, and expected/actual fields. For R4–R5, show each guided fix when its requirement is confirmed. Keep the Case Report pathway consistent across tiers. |
| Facilitator and projection | Use a compact team table with tier, readiness, driver, and submission/grade status. Provide a dedicated projection view with tier, approved display label, rank, and score. Make reconnecting, failed grading, speed-window end, and event lock readable through text and color. |

Check keyboard navigation and focus, field error recovery, narrow-screen reflow, status contrast, and reduced-motion behavior on the pilot. Keep the projected leaderboard legible at Zoom sharing size.

## Global rules and verification targets

- Use December 19 PHT in the UI and UTC on the server. Round openings are 3:10, 3:17, 3:26, 3:37, and 3:49 PM PHT. Speed windows last 7/9/11/12/12 minutes. Every open round accepts submissions until the 4:05 PM lock.
- Enforce eight seats, facilitator start at three ready, one driver, and versioned draft saves on the server. The team code selects the assigned team and tier. Organizers handle roster checks outside the site. Refresh restores the same seat and refreshes authoritative state. Keep team codes, emails, reports, and code snapshots out of projection data.
- Save report, applicable snapshot, and server acceptance time together. A retry with the same request ID returns the original acceptance. Grade after acceptance when needed. Invalid requests and out-of-order grades cannot replace the latest valid attempt.
- Score each bug independently using the approved accuracy and speed formulas, 10/15/20/25/30 round weights, round penalties, and an accuracy tie-break. Award equal rank for exact ties. Count valid partial R1–R4 submissions toward the 80% completion target.
- Keep starter, saved draft, and submitted code distinct. Serve protected assets only through authorized routes. Limit browser preview output and isolate the server runner from workshop data, API credentials, and network access.

## Phase 1 · Foundation and event UI · December 2–3

- [x] **Local startup checkpoint.** The loopback workshop runs at `http://127.0.0.1:5173/` with an open synthetic Tier 2 round. On a separate SQLite database, one participant used the browser and two used independent API sessions. The facilitator started the team after all three were ready. The driver saved a fix, submitted a Case Report, and passed control. The browser showed the recorded submission and new driver in both views. The real starter, isolated grading runner, PostgreSQL, and Azure remain part of the staging gate.
- [ ] **Lead.** Scaffold `package.json`, `src/client/App.tsx`, `src/client/event-api.ts`, `src/shared/event.ts`, `src/server/event.ts`, `db/migrations/`, and `tests/event.test.ts`. Provide `npm run build` and `npm test -- <test-file>` scripts. Add a controllable UTC clock and migrations for event, teams, sessions, drafts, submissions, grades, and penalties. Wire one staging URL with isolated demo data.
- [ ] **Lead.** Define shared types before handing off UI. `TeamState` exposes team label, tier, ready members, driver, draft revision, round state, and latest submission status. A draft save carries its expected revision. A submit carries round ID, request ID, Case Report, and required snapshot. Define separate private host and projection response types. Keep route wiring and API clients in `App.tsx` and `event-api.ts` under lead ownership.
- [ ] **Terra 1.** Build `src/client/EventFrame.tsx`, `src/client/event.css`, and `tests/event-frame.test.tsx`. Export the frame with title, optional event status, and child content. Use the initial visual design and build the shell around actual join and round states.
- [ ] **Gate.** Run `rtk npm run build`, `rtk npm test -- tests/event.test.ts`, and `rtk npm test -- tests/event-frame.test.tsx`. Verify the test clock hits each opening and the exact cutoff, migrations apply on an empty staging database, and the shell can be reached over HTTPS.

## Phase 2 · First playable round · December 3–6

The local pilot uses the authored KapeSTART POS round, three-file drafts, and Docker-isolated Chromium grading. Browser verification used independent participant sessions for team start, save, preview reset, handoff, and a scored submission visible in the facilitator and projection views. The trusted fixture checks covered starter, partial, and complete scores. The Azure and PostgreSQL staging gate remains open.

- [ ] **Lead.** In `src/server/team.ts`, `submission.ts`, `scoring.ts`, and `runner/`, wire the real KapeSTART POS Tier 2 R1 starter privately. Implement code-based enrollment, rate limits, ready and start state, driver transfer and reconnect, shared draft saves, idempotent submission, isolated grading, and staff authentication. Use a server-side role check for every privileged action. Integrate the child-owned views in `App.tsx`.
- [ ] **Terra 2.** Build `src/client/JoinLobby.tsx` and `tests/join-lobby.test.tsx`. Render join, invalid-code/full-team recovery, readiness, team start status, and late-join state from `TeamState`. Use injected join/ready handlers and server responses for authority.
- [ ] **Terra 3.** Build `src/client/Workspace.tsx`, `src/client/Preview.tsx`, and `tests/workspace.test.tsx`. Use `TeamState` and injected save, pass-control, and submit handlers. Exercise editor/console, read-only navigator mode, stale-save recovery, and a Case Report with the code snapshot. Verify preview reset preserves saved work and use a sandboxed, recoverable preview with bounded logs.
- [ ] **Terra 4.** Build `src/client/HostView.tsx` and `tests/host-view.test.tsx`. Use the private host response for team setup, code replacement, seat and driver recovery, readiness override, and submitted/pending/graded/failed status. Use the projection response on the projector route. Include empty, unauthenticated, and grading-failure states.
- [ ] **Gate.** Run `rtk npm test -- tests/join-lobby.test.tsx tests/workspace.test.tsx tests/host-view.test.tsx` and the lead's `tests/team.test.ts`, `tests/submission.test.ts`, and `tests/scoring.test.ts`. Cover a simultaneous eighth and ninth join, two saves against one revision, old-driver saves after handoff, retry with the same request ID, replacement while the first grade is pending, and cross-team access denial. On Azure staging, two independent browser sessions join one team, pass control, fix real Tier 2 R1 code, submit a report, and see the server score from a host session.

## Phase 3 · Three tiers and facilitator operations · December 6–9

The local event loads all 15 packs, keeps drafts and submissions per round, and grades both Tier 1 modes and coding rounds. Browser checks covered a submission from each tier, guided clue isolation, and the facilitator fallback, penalty, export, and projection flows. The staging walkthrough, live submission authority, and official fallback collection process remain open.

- [ ] **Terra 5.** Build `src/client/TierOne.tsx` and `tests/tier-one.test.tsx`. Read round mode and unlocked clue payloads from the server. Render preview and structured symptom reporting for R1–R3, and per-bug guided fixes for R4–R5. Verify confirming one symptom reveals only its matching clue and a refresh restores that state.
- [ ] **Lead and tier owners.** Fill the remaining fourteen variants from organizer source materials. Use the contract's stable round IDs, starter HTML/CSS/JS and `round.json` under `content/`, and bug keys under `private/`. Confirm the Tier 2 and 3 coding-grader fixtures with tier owners. Validate five variants and 19 bugs per tier with the 5/4/4/3/3 split. For each bug, show that the starter reproduces it, a reference fix passes independently, and an applicable alternative fix also passes. Verify silent Tier 3 starters and time a team through the seven-minute Round 1.
- [ ] **Lead.** Connect Tier 1 to the server's symptom and clue rules. Complete per-tier ranking, grading retries, completion, host-only export, and fallback intake in `src/server/submission.ts`, `scoring.ts`, and `host.ts`. Validate phase deadlines, duplicate intake, and reconciliation with the normal grading path. Grant speed only for a verified fallback receipt time. Record which submission counts and why.
- [ ] **Gate.** Run `rtk npm test` and `rtk npm run build`. Pin Round 2's 10.125 points at three correct out of four halfway through the window, 12 for full accuracy after the speed window, and zero for an incorrect submission. Test cutoff, penalties after replacement, exact ties, R1–R4 completion, unapproved host access, and clue/answer exposure through the bundle or participant API. Verify one end-to-end path from each tier on staging.

## Phase 4 · Independent review and rehearsal · December 10–11

- [ ] **Luna or Hydrogen.** Review integrated code read-only across `src/server/`, `src/shared/event.ts`, `src/client/Preview.tsx`, and `tests/`. Run `rtk npm test` and `rtk npm run build`. Cite findings on authorization, migrations, concurrent saves/grades, cutoff, fallback, and runner isolation. Prioritize cases the existing tests missed.
- [ ] **Lead and Tech-Ed.** Use separate staging data to rehearse 250 simultaneous participant sessions, including join bursts, draft saves, reconnects, round boundaries, and final submissions. Agree latency and grading-backlog thresholds before running. Record latency, errors, time to finish scoring, and any lost or duplicate submissions. Verify Chrome, Edge, and Firefox, plus Zoom capacity and the projection view.
- [ ] **Gate.** Meet the agreed load thresholds and show accepted submissions can be reconciled and results prepared in the 4:05–4:20 PM review window. Exercise fallback and rollback without losing accepted submissions. Re-run affected checks after fixes.

## Phase 5 · Release and event · December 12–19

- [ ] **Lead and event staff.** Record deployment, grading, facilitator, and fallback owners. Confirm the release, health checks, production data setup, private team code distribution, and projection permissions. Record the event lead's fallback trigger and who reconciles receipts.
- [ ] **Gate.** Release after the rehearsal passes and organizers settle Azure budget/region, penalty rules, team submission authority, fallback eligibility, tier fixtures, and data access/retention. Run a production smoke test with test teams before opening live enrollment.

## Dispatch and integration

T3 lists `codex` / `gpt-6.1-terra` and `codex` / `gpt-6-luna` as eligible for child tasks. Use `target.options.reasoningEffort` from the table for Codex assignments with the default service tier. Each implementation task owns only its listed files. Run one editor at a time in the shared checkout. If parallel editing is requested during implementation, dispatch file-disjoint tasks from a committed common base using T3 worktrees and integrate each returned commit after its focused test passes.

| Unit | Role | Effort | After | Focused check |
| --- | --- | --- | --- | --- |
| Terra 1 · Event shell | implementation | medium | Phase 1 scaffold and visual brief | `rtk npm test -- tests/event-frame.test.tsx` |
| Terra 2 · Join and lobby | implementation | medium | Phase 1 gate, shared contract | `rtk npm test -- tests/join-lobby.test.tsx` |
| Terra 3 · Workspace and preview | implementation | high | Terra 2 return, draft and submit contracts | `rtk npm test -- tests/workspace.test.tsx` |
| Terra 4 · Host and projection | implementation | medium | Terra 3 return, host and projection contracts | `rtk npm test -- tests/host-view.test.tsx` |
| Terra 5 · Tier 1 flow | implementation | medium | Phase 2 staging gate, server clue contract | `rtk npm test -- tests/tier-one.test.tsx` |
| Luna or Hydrogen · Release review | review | high | Phase 3 gate | `rtk npm test` and `rtk npm run build`, plus cited findings |

Run an independent Luna or Hydrogen check after each integrated milestone. If a check fails, have the reviewer reproduce it and identify the cause before assigning a code change.

Give each child the absolute repo path, this plan and the approved spec, its scope and contracts, exact checks, and the expected return. Keep protected content in organizer-controlled storage. Ask editing children for Goal, Constraints, Failures, and Verify before editing and a return of at most 15 lines with paths, exact check results, and remaining risks. After two failures of the same check, have the child return the failing command and output so the lead can diagnose it. The lead checks scope, reruns focused checks, and owns integration and each phase gate.
