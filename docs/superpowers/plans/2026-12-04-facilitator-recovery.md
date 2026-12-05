# Facilitator Recovery Implementation Plan

**Goal:** Let staff diagnose stalled teams, retain evidence of accepted submissions, reconcile outages, correct penalties, and publish reviewed results.

**Architecture:** Extend the authenticated facilitator API and reuse the existing team, round, fallback, grading, and projection flows. Record corrections and incident decisions alongside the original records. Keep an offline intake worksheet for download before the event.

**Spec:** [Approved workshop rules](../../../WEBSITE_IMPLEMENTATION_PLAN.md) and the facilitator recovery cases agreed in this conversation.

## Decisions

- The scheduled submission cutoff and speed windows remain authoritative. Any team member can submit under the current rules. Outage intake uses the existing verified receipt and accuracy-only paths.
- The event lead authorizes incident declarations, penalty corrections, and official results publication under the current facilitator sign-in. Staff record a reason in the existing audit trail.
- Staff can correct a team's tier until the submission cutoff. Rounds with a saved draft, an unlocked clue, or an accepted submission keep their original tier. Untouched rounds use the new tier.
- Official projection uses a saved snapshot. Staff can review live standings privately and explicitly publish a new version after corrections.

## Implementation and checks

- [ ] Add receipt history, blocker reasons, roster corrections, submission and grader health, incident logging, penalty reversal, and standings publication to the server. Cover authorization, guarded actions, preserved history, and an immutable published snapshot with focused HTTP tests.
- [ ] Add the corresponding controls to Teams, Live monitor, and Event controls. Reuse the existing intake and facilitator sign-in. Confirm that the projection displays a waiting state before publication and uses the published snapshot afterward.
- [ ] Add a downloadable offline intake worksheet and document the incident and review drill.
- [ ] Run the server and client tests, typecheck, lint, and production build. Check recipients of all private response fields.
