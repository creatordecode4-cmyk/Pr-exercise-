# Referee fixtures

Landmark logs the referee is tested against. `npm run referee:eval` replays every labelled log here through the
same referee the phone runs (`createSession`) and prints a table: exact count, within ±1, over-count, false accepts,
phantom reps per minute, under-count. It also runs each clip under synthetic stress (noise, missing landmarks, an
uneven 15-30 fps, mirrored, tempo ±20%). `npm run referee:eval -- --gate` exits with code 1 when a check of the
proposed merge gate fails (see `docs/referee-merge-gate.md`).

**Today every clip here is SYNTHETIC** (`syn_*`, made by `packages/core/referee/tools/make-fixtures.ts` from a stick
body). Their numbers say nothing about real phones yet. Real clips are the next step.

## What a log holds (and what it must never hold)

One JSON object per line (JSONL). Line 1 is the header, every next line is one camera frame.

```
{"format":"pr-landmarks/1","exercise":"pushup","aspect":0.5625,"fps":30,"synthetic":false,"source":"realme 9, floor, 2 m, side-on, daylight"}
{"t":0,"j":{"nose":[0.31,0.52,0,0.98],"left_shoulder":[0.29,0.55,-0.1,0.97], ...}}
```

- `t`: ms. `j`: the referee's body points only, each `[x, y, z, visibility]`; x runs 0..aspect, y 0..1 (picture heights).
- Allowed points: nose, shoulders, elbows, wrists, hips, knees, ankles, heels, foot tips. **No eyes, ears or mouth.**
- Allowed header keys: `format`, `exercise`, `aspect`, `fps`, `synthetic`, `source`, `options`. Anything else is refused
  by the parser, on purpose.
- **Never**: video, pictures, a name, an email, a user / account / session id, or a `source` text that says who it is.
- **Adults only (18+) who said yes to their landmarks being kept for testing.** No clips of anyone under 18.

## How to add a real clip

1. Record the set on the phone with the dev switch **Record fixture** (development build, setup screen). It shares a
   JSON file of landmarks (no video).
2. Turn it into a log (keeps only the body points, drops eye / ear points and the device text):
   `node --experimental-strip-types --no-warnings packages/core/referee/tools/to-log.ts recording.json "realme 9, floor, 2 m, side-on, dim" > docs/referee-fixtures/knee_living_room_dim.jsonl`
   The `source` text describes the setup, never the person.
3. Name it `<type>_<short-description>.jsonl` (no `syn_` prefix: that is kept for generated clips, which
   `make-fixtures.ts` deletes and writes again).
4. Add its label to `labels.json`: `"knee_living_room_dim": { "count": 0, "type": "knee", "note": "..." }`.
   `count` = the reps **a person** counts as legal by watching the set. `type` is one of
   `full | knee | half | sag | pike | bounce | facing | idle`; every type except `full` has count 0.
5. Run `npm run referee:eval` and `npm test` (the tests check that every clip parses and has a label).
6. Locked set: once a clip is merged, do not edit or re-label it to make a change pass. Tune on other clips.

Regenerate the synthetic clips (labels of real clips are kept):

```
node --experimental-strip-types --no-warnings packages/core/referee/tools/make-fixtures.ts
```
