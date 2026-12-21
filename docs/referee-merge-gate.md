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

- All clips in `docs/referee-fixtures` are **synthetic** (16 push-up clips, 10 negative). The gate is **not met**:
  far fewer than 60 negatives, no real clips, no real-phone smoke test yet.
- The harness found two real gaps (kept as `todo` tests in `packages/core/referee/tests/stress.test.ts`, not fixed: this
  PR changes no rule):
  1. **Bounce:** in a set of 0.6 s reps, the first rep counts. The too-fast check times a rep against the previous one,
     and the first rep has none.
  2. **Facing + missing points:** facing the camera with 5-20% of landmarks missing, 1-3 reps can count. When the far
     shoulder or hip drops out, the facing check sees a side-on body and counting resumes.
- Landmark logs freeze the pose model's output. A new MediaPipe version or GPU/CPU delegate will not show up in them:
  keep 10-15 short real videos on the test phone for that.
