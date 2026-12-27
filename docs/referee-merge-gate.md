# Referee merge gate

Any PR that changes how reps are counted (a rule, a threshold, smoothing, the pose model, the frame pipeline) runs this
gate before merge. **Every number below is a PROPOSAL** (from the home push-up research note, not from a published
standard). Change them after the first real baseline run, in a PR of their own, with the reason written down.

Why so strict on one side: in ranked play, one wrongly counted rep is unfair to the opponent and breaks trust. A
missed rep can be redone or disputed. So false accepts must be 0, while a small under-count is allowed.

How to run what can be run today: `npm test` and `npm run referee:eval` (add `-- --gate` to fail on a broken check).

## The checks (all PROPOSALS)

| Check | Must be | Run by |
|---|---|---|
| Locked negative clips (knee, half, sag, pike, bounce under 800 ms, facing, screen replay): **60 or more** | **0 false accepts** (one is enough to stop the merge) | `referee:eval` |
| Idle footage (walking past, fixing the phone, holding still): all clips | **0 phantom reps** | `referee:eval` |
| Legal positive clips (120+ clips, 8+ people, 3+ phones) | exact count **>= 90%**, within ±1 **>= 98%**, **over-count = 0** | `referee:eval` |
| Under-count (missed legal reps / all legal reps) | **<= 5%** | `referee:eval` |
| Synthetic stress: noise, missing landmarks, fps 15-30, mirror, tempo ±20% | **never raises the count** | `npm test` (stress.test.ts), `referee:eval` |
| Compared with the previous `main` (run `referee:eval` on both) | exact count not lower by **more than 1 point**; every clip whose result changed is named in the PR with the reason | by hand |
| Determinism | the same clip twice gives the identical result | `npm test` |
| Real phone smoke test (the mid-range Android we test on) | 10 normal, 10 slow, 5 knee push-ups = **0 counted**, 1 walk-out (stops counting), 1 replay of a video on a screen (not counted as a person) | by hand, written in the PR |

## Loosening vs tightening

- A change that **loosens** a rule (accepts more reps) is the risky kind: run the **full negative set again**, add 10
  new negative clips aimed at the loosened rule, and run it in practice mode (not ranked) before ranked.
- A change that **tightens** a rule is lighter, but still check the under-count line.
- Bump `REFEREE_VERSION` (packages/core/referee/replay.ts) with every rule change. Results store it, so a disputed match
  can be judged again with the right rules.
- Every "Wrong count?" report that turns out right becomes a clip (with the person's consent, adults only) and a test
  first, then the fix.

## Where we are today (honest)

- All clips in `docs/referee-fixtures` are **synthetic** (67 push-up clips, 50 negative). The gate is **not met**:
  far fewer than 60 negatives, no real clips, no real-phone smoke test yet. Everything else in the gate passes.
- The two gaps the harness found are fixed in `2026.12-counting-35` (both only make the referee stricter):
  1. **Bounce:** a rep whose own down-and-up is shorter than `MIN_OWN_REP_MS` (500 ms, measured from leaving the top)
     is not counted ("Too fast"), the first rep of a set too. The 800 ms gap rule (`MIN_REP_MS`) is unchanged.
  2. **Facing + missing points:** the facing check is sure only with both shoulders and both hips seen. Otherwise the
     last sure reading is kept for `FACING_HOLD_MS` (1 s); after that the state is "unknown" and nothing is counted.
     After "unknown" (and at the start) counting begins only from a sure side-on reading.
- `2026.12-counting-36` (front view, `front.ts`): still nothing counts while facing the camera. New: an attempt with the
  knees clearly on the floor is recorded as "not counted" at once with the reason, and hidden legs are said on screen.
  It only adds rejections. The hip-knee-ankle test is checked on synthetic bodies only: try it on a real phone.
- `2026.12-counting-37` (**loosens a rule, in one place only**): push-ups in a practice match vs a BOT are counted from the
  front (`front-count.ts`, clips `syn_bot_*`). No rank, no XP, nothing uploaded. Ranked and live matches still use
  `createSession`, which did not change. A rep counts only with both knees and both feet seen, knees off the floor, full
  depth and `MIN_REP_MS`. It has never seen a real person: before the front view may be used in ranked, record real
  front clips (full, knee, half, bounce) and run this gate on them. Known price: some reps faster than about 1 s are
  not counted; feet hidden behind the body (a low phone) count nothing; and with 20% of the landmarks missing
  (poor light) about 1 full rep in 10 is missed, because two bounces could hide in the gaps.
- `2026.12-counting-38` (**loosens a rule, BOT push-ups only**): the legs are no longer required. On a real phone in front
  of the head they are hidden behind the body, so 37 never started a match. Reps are counted from the shoulders, elbows
  and hands (`front-read.ts`); an unsure leg guess (confidence under 0.7) is ignored. Knees clearly seen on the floor
  still reject the rep; a rep with the legs not seen counts with the label "Legs not checked". Unchanged: full depth, back to
  the top, still hands, `MIN_REP_MS` 800, and `createSession` (ranked and live). Known limits: **knee push-ups with the legs
  hidden count** (labelled); so do dips sitting on the floor when even the hips are hidden; a confident but wrong leg guess
  can't be told from a real one; sitting back on the heels 3 m away in poor light can count now and then. Synthetic bodies
  only: no real person has been filmed with this version yet.
- `2026.12-counting-39` (**loosens rules, BOT push-ups only**): on a real phone real push-ups counted 0, because at the
  bottom low hips read as "sitting", or a hand was lost, and the attempt was dropped without a word. Now the top is still
  strict, but during a rep only the shoulders are read, against the place where the hands were at the top. Looser:
  hands and feet may be read 0.8 shoulder widths off (was 0.35) in up to half of the readings, hips about 30 cm off the
  line (was 17) in up to half of the readings, body size 25% off for a moment (was 13%), a blink of up to 350 ms at the very bottom. **Sagging or slightly piked hips now
  count in BOT practice.** The mean sway limit stays 12 cm: at
  13 to 20 cm sitting back on the heels and leaning forward from sitting counted. Stricter: standing up, sitting or moving away needs a new still top. Unchanged: depth,
  `MIN_REP_MS` 800, knees clearly seen on the floor, and `createSession` (ranked and live). An attempt that is lost or
  never comes back up is now recorded with its reason. Synthetic bodies only: not tested on a real person.
- New risk from fix 2, to check on real phones: if the pose model never returns the far shoulder or far hip (visibility
  under 0.5) for someone side-on, the referee now shows "Not counting: turn side-on" and counts nothing.
- Landmark logs freeze the pose model's output. A new MediaPipe version or GPU/CPU delegate will not show up in them:
  keep 10-15 short real videos on the test phone for that.
