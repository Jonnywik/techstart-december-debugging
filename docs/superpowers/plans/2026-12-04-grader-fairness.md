# Grader Fairness Implementation Plan

> **For agentic workers:** Use test-driven implementation and an independent review for the runner and scoring integration.

**Goal:** Accept equivalent fixes and give facilitators enough evidence to review and correct a grade.

**Architecture:** Keep one behavior check per bug in the isolated browser runner. Record per-bug verdicts with the existing immutable submission. Scope a facilitator regrade to the selected attempts for one tier and round. Allow private Tier 1 answer aliases to resolve to the existing criterion.

**Tech stack:** Node test runner, TypeScript, SQLite, React, Playwright Chromium in Docker.

**Spec:** The alternate-fix pilot and grading review flow described in this conversation, with the event rules in [WEBSITE_IMPLEMENTATION_PLAN.md](../../../WEBSITE_IMPLEMENTATION_PLAN.md).

## Constraints

- Keep answer keys and solution fixtures under the ignored `private/` directory.
- Preserve the existing scoring rules, submission timestamp and selection rules.
- Keep per-bug grading evidence in authenticated facilitator responses.
- Apply edits narrowly alongside the facilitator redesign in progress.

## Tasks

- [x] Add the private Tier 3 Round 2 To-Do fixture matrix. Compare the starter, individual fixes, alternative correct fixes, incomplete fixes, and the fully fixed app through the real Docker grader. Tighten checks where the expected and actual verdicts differ.
- [x] Add validated per-check results in the runner, preserving numeric callers. Persist identified and browser-graded verdicts. Show each selected submission's verdicts to facilitators.
- [x] Add a facilitator regrade scoped by tier and round. Cover authorization, preservation of original timing and selection, and repeated requests while grading is pending.
- [x] Add private aliases for valid Tier 1 finding pairs with one point-bearing verdict per bug. Reject ambiguous alias configuration and cover an alias with tests.
- [x] Run focused regressions, the opt-in Docker checks, lint, type checking, and the production build. Review the integrated changes independently.

## Verification

- The original Docker checks rejected one valid alternative and credited two incomplete fixes. After two check changes, the rebuilt grader matched the expected per-bug verdicts for all 14 Tier 3 To-Do fixtures.
- `rtk npm test` finished with 52 passed, 0 failed and 7 opt-in skips. The skipped runner and To-Do tests passed separately with the opt-in environment flags enabled.
- Content validation passed all 15 rounds. The production build and TypeScript check passed. Biome lint exited successfully with warnings.
- `rtk test node tools/rehearse-event.mjs --smoke` passed the 12-session local rehearsal with no provisional failures.
