# Tier content contract

This contract defines how a tier round is stored. The website, the grader, and the validator read these files. Bug descriptions and fixes are organizer-only and live under `private/`, which git ignores. Never put them in `content/`.

## Layout

```text
content/tier1/r1-kapestart-pos/     public starter, shipped to participants
  index.html  style.css  script.js  round.json
private/tier1/r1-kapestart-pos/     organizer-only, never committed
  key.json
```

Round folders for every tier: `r1-kapestart-pos`, `r2-techstart-todo`, `r3-eventpass`, `r4-iskolib`, `r5-hatipay`.

## Starter files

- `index.html` links `style.css` and `script.js` by relative path. It loads nothing from the network: no CDN, fonts, images by URL, or `fetch`.
- The app runs in a sandboxed iframe at a fixed desktop width of 1024 px. It needs no backend and keeps state in memory only.
- Every planted bug must be visible in the preview at 1024 px, either on load or after the interaction named in `key.json`.
- Starters throw no console errors and contain no comments that point at a bug (no `BUG`, `TODO`, `FIXME`, or "wrong" hints).
- Each fix is a single edit in one file that leaves the rest of the app working. Fixing one bug never hides or blocks another.

## `round.json` (public)

```json
{
  "id": "t1-r1",
  "tier": 1,
  "round": 1,
  "app": "KapeSTART POS",
  "mode": "identify",
  "bugCount": 5,
  "brief": "Two to four sentences that tell the team what the app should do. Do not name any bug.",
  "targets": [
    { "id": "order-heading", "label": "Order heading", "selector": "#order-heading" }
  ],
  "symptoms": ["text-size", "overlap", "too-narrow", "invisible-text", "hidden-element", "missing-style", "wrong-color", "overflow", "clipped", "faint-text", "collapsed-layout"]
}
```

- `mode` is `identify` for Rounds 1–3 and `guided` for Rounds 4–5.
- `targets` lists the app regions a team can pick when it reports a symptom. Include every bugged region plus at least as many correct regions as decoys, so the list does not reveal the answers. `selector` names an element in `index.html` or one that `script.js` creates, so the website can highlight the region. All files are UTF-8 without a byte-order mark.
- `symptoms` is the shared category list above. A round may append categories it needs, but must keep the shared ones.

## `key.json` (private)

```json
{
  "id": "t1-r1",
  "bugs": [
    {
      "id": "t1-r1-b1",
      "title": "Heading size",
      "targetId": "order-heading",
      "symptom": "text-size",
      "trigger": "On load",
      "expected": "What the user should see.",
      "actual": "What the user sees instead.",
      "fix": { "file": "style.css", "find": "exact text in the starter", "replace": "corrected text" },
      "clue": null
    }
  ]
}
```

- `bugs` appear in the order of the round's list in `HANDS_ON_PLAN.md`, and the count equals `bugCount`.
- `targetId` names a target in `round.json`. Two bugs in one round never share the same `targetId` and `symptom` pair.
- `fix.find` occurs exactly once in `fix.file`. Applying every fix in the round yields a working app with no planted bugs left.
- `clue` is `null` in `identify` and `code` rounds. In `guided` rounds it is a list of three to five short steps that walk a beginner from the symptom to the one-line fix, in the style "Open the CSS pane → press Ctrl+F and search for `.status` → find the rule that sets `color` → change it to …". The website reveals a clue only after the team identifies that bug's symptom.

## Coding rounds (Tiers 2 and 3)

Every Tier 2 and Tier 3 round uses `"mode": "code"`. Teams edit the starter files and submit a code snapshot, and the grader runs one behavior check per bug.

- `round.json` omits `targets` and `symptoms`. The `brief` describes how the app should behave so a team can find bugs by using it.
- Each bug in `key.json` has `targetId: null`, `symptom: null`, `clue: null`, and a `check` string.
- `check` is the body of an async function that the grader runs inside the loaded app page, in a fresh page for each bug. It may read the DOM, set input values, dispatch events (`click`, `input`, `change`, `submit`, `keydown`), and `await new Promise(r => setTimeout(r, 50))`. It returns `true` when the bug's intended behavior works and `false` otherwise. It must not throw; wrap risky steps in `try`/`catch` and return `false`.
- A check tests behavior, not source text, so any correct fix passes, not only `fix.replace`.
- On the starter, every check returns `false`. With only one bug's fix applied, that bug's check returns `true` and every other check still returns `false`. With all fixes applied, every check returns `true`.
- A planted bug never throws during page load or stops the rest of the script. An error may appear only when the broken feature is used. Tier 3 starters throw no errors at all.
