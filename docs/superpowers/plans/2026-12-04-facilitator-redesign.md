# Facilitator Interface Redesign Implementation Plan

**Goal.** Help facilitators find a team, resolve its immediate issue, and see how the entire workshop is running from the same dashboard.

**Architecture.** Keep the existing `/host` entry point and authenticated APIs. Build the team workspace and live monitor from the same refreshed snapshot. Add event-wide health and bulk actions in a second phase, with server-side eligibility checks.

**Tech stack.** React, TypeScript, Node.js, SQLite, and the existing isolated grader.

**Workshop rules.** [Website implementation plan](../../../WEBSITE_IMPLEMENTATION_PLAN.md)

## Current workflow

The facilitator already has team search, tier filters, expandable team controls, and a live monitor. Team rows can start eligible teams, rotate codes, reassign drivers, remove seats, and retry failed grades. Fallback intake and penalties live in a separate operations sidebar that asks the facilitator to select the team and round again. The monitor reports team activity and the last successful refresh. Server and grader health require the deployment or rehearsal tools today. [Dashboard](../../../src/client/App.tsx#L117) · [Live monitor](../../../src/client/HostMonitor.tsx#L28) · [Hosted operation](../../../README.md#L34)

## Proposed dashboard

Keep a compact header with the event mode, server time in PHT, next round opening or final lock, and last successful refresh. Give **Open projection** a consistent spot so the event lead can find it during the workshop. Use the existing TechSTART blue and Plus Jakarta Sans, with solid surfaces behind tables and forms, text alongside status colors, and tabular figures for times and scores.

| View | Main content | Actions |
| --- | --- | --- |
| **Teams** | Search by team name. Filter by tier and status. Show readiness, driver, rounds submitted out of five, and the latest submission. | Create a team, open a team, or start an eligible team. |
| **Live monitor** | All-team totals, readiness by tier, round-by-round submission states, and teams with failed grades or missing drivers. | Open the exact team and round that needs attention. |
| **Event controls** | Five-round schedule, submission cutoff, R1–R4 completion target, grading backlog, service status, and private export. | Start selected eligible teams and retry selected failed grades. Review the incident runbook and export results. |
| **Leaderboards** | Live standings for each tier, using the projection's ranks, two-decimal scores, and five-round totals. | Filter by tier and open the projection for the room. |

### Team workspace

Open the selected team beside the list on wide screens and on its own screen on narrow displays. Keep the selected team in the URL and restore search, filters, and focus when returning from its details. Polling should update status in place while the facilitator fills out a form.

- **Roster and access.** Show seat use, ready members, and the current driver. Explain the three-ready-member requirement next to **Start team**. Put **Assign driver**, **Remove seat**, and **Rotate join code** next to the people or code they affect. Confirm seat removal and code rotation with the team and consequence visible. Keep newly issued codes in the existing private notice.
- **Rounds and grading.** Show the five rounds in order with accepted time, selected attempt, grading status, score, and penalty. Expand the affected round to retry a failed grade, record a penalty, or open fallback intake. Pass the selected team and round into the action so the facilitator can review the target without choosing it again.
- **Fallback intake.** Show fields appropriate to the round mode and preserve the existing validation. Show PHT to staff and submit verified receipt time as UTC. Keep the same request ID across retries of one intake. State whether the receipt is verified or approved for accuracy-only grading before submission. Afterward, show which attempt counts and the selection reason.
- **Action feedback.** Show success, stale-data conflicts, and validation errors next to the action. Keep entered values available after a rejected request. Refresh from the server after a write and keep the active team and round open.

### Workshop-wide operations

- **Schedule and progress.** Use the server clock and schedule for round openings and the submission deadline. Show progress out of five and label the workshop target as 80% of teams submitting Rounds 1–4. Keep facilitator leaderboard scores at two decimals, participant leaderboard scores at whole points, and ranking at full precision.
- **Health.** Show app connectivity from the authenticated refresh, its last success, pending and failed counts for submissions that currently count, and age of the oldest pending submission since receipt. Mark stale snapshots. Label actual queue depth and runner health only when measured by the grader. When telemetry is unavailable, show that state and link to the operator checks.
- **Bulk controls.** Let staff select specific eligible teams or exact failed submission IDs. Preview the target list and reasons for ineligibility. Recheck each target on the server and report success, skipped, or failed per target so staff can recover from a partial batch. A selected team still needs three ready members. Grading retries keep the original submission time and use the existing grader capacity.
- **Incident response.** Put the outage checklist, fallback intake path, and results export within reach. The deployment lead handles service restarts, backups, restores, and rollbacks through the hosting tools. Treat event-wide write switches such as pausing joins or reopening submissions as follow-up decisions for the workshop lead because they change participant access or eligibility.

## Implementation order

### 1. Make the team workspace usable with existing APIs

- [ ] Update `src/client/App.tsx` and `src/client/style.css` for the three views, responsive list and detail, and shared filters. Ship Event controls with the existing completion metric and export in this phase. Extract the team detail from `App.tsx` if needed to keep its actions together. Reuse `src/client/host-ui.ts` for team status and progress, `HostMonitor.tsx` for the monitor, and the existing refresh gate for overlapping reads and writes.
- [ ] Move the existing team and round actions into detail. Reuse `/api/host/teams`, `/start`, `/code`, `/seat`, `/driver`, `/retry`, `/fallback`, and `/penalty` under the existing host API prefix. Keep projection and private export available from the dashboard.
- [ ] Extend `tests/client-facilitator.test.ts` where the team filtering or navigation logic changes. Verify that opening a team from the monitor is one action, opening a round leads directly to its controls, and navigating back restores the list context. Check keyboard focus and layout at laptop and phone widths.

### 2. Add event status and bulk operations

- [ ] Extend the authenticated `GET /api/host` response with event schedule and a compact grading summary. Compute counts for submissions that currently count, so a superseded failed attempt does not send staff back to a resolved team. Keep older attempts available through the private results export.
- [ ] Add authenticated bulk actions to `src/server/app.ts` that reuse the same eligibility and retry logic as single actions. Check exact team or submission IDs, deduplicate targets, and return per-target outcomes. Record the operation, time, outcome, target, and a non-secret facilitator session reference. Individual staff attribution would require individual facilitator identities.
- [ ] Add regression cases in `tests/server-event-host.test.ts` for lost eligibility between preview and confirmation, a duplicate or simultaneous retry, mixed outcomes in a batch, unchanged accepted timestamps, and participant sessions denied access to the new operations.

### 3. Rehearse the event workflows

- [ ] Run `rtk npm test`, `rtk npm run build`, `node_modules/.bin/tsc.cmd --noEmit`, and targeted Biome lint.
- [ ] On rehearsal data, use two facilitator sessions and participant sessions to exercise team start, driver recovery, connection loss, a failed grade retry, verified and accuracy-only fallback, and projection return. Check that one facilitator's stale screen cannot start an ineligible team or enqueue a duplicate retry.
- [ ] Run `node tools/rehearse-event.mjs --smoke`, then rehearse at the workshop's 250-session test target using the existing runner and separate data. Check that extra host polling and bulk operations leave submission acceptance responsive, preserve accepted work through restart, and allow staff to prepare results during the 15-minute review window. Use thresholds agreed with Tech-Ed for the staging run.

## Decisions before expanding event controls

- Assign the event lead and infrastructure operator for an outage, including who declares fallback and who performs a restart or rollback.
- Confirm which service signals the deployment can supply and who can download private results. Set access and retention rules before adding report or snapshot browsing.
- Define the readiness override listed in the workshop plan. Decide whether staff can correct an individual readiness flag and what they must record. Current starts require three ready members.
- Decide whether facilitators need permission to change event-wide join or submission availability. If approved, specify its effect on existing sessions, saved drafts, accepted submissions, and the scheduled lock before design or implementation.

## Local verification

- Browser checks at 1280 × 800 and 390 × 844 used separate facilitator sessions. They covered team navigation, driver reassignment, a round penalty, verified fallback receipt conversion, bulk starts and retries, connection recovery, tier filtering, and returning from projection to Leaderboards.
- The local Docker rehearsal passed its provisional thresholds with 250 simulated participant sessions, zero failed, missing, or duplicate submissions, and grading plus export in 230,455 ms. Hosted staging and its acceptance thresholds still need event-lead validation.
