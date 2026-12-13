# Web camera referee: plan (Phase 5)

Status: **built (first version).** The `/lab/referee/` prototype was replaced by the real screen: Start workout →
`/workout/` (exercise library, `packages/core/catalog.ts`) → `/workout/<id>/` (camera referee + manual log).
Push-up family on camera; saved through finish_session only for exercises with an `exercises` row. The plan below is kept for history.

## Rules this plan keeps

- Only the user's own camera, through the browser's normal permission prompt, and only after they tap **Start**.
- Video never leaves the device. Pose detection runs in the browser tab; the only things that will ever be
  uploaded are rep results (number, valid or not, form score, reason, a few angles) and anti-cheat flags, through
  the same `finish_session` flow the phone app uses.
- The client never decides XP, ranks or battle winners. The server already re-checks every set.

## What we reuse (most of the work already exists)

| Piece | Where | Web status |
| --- | --- | --- |
| Rep counter, form faults, hold timer | `packages/core/referee/engine.ts` + `exercises/` | Used as is by the prototype |
| Live session (hints, bad body parts, facing check) | `referee/session.ts` | Used as is |
| Anti-cheat flags (out of frame, low confidence, pose jump, robot timing) | `referee/integrity.ts` | Used as is (inside the session) |
| Setup check before a set (body in view, side on, light, steady) | `referee/setup.ts` | Not in the prototype; next PR |
| Landmark → referee frame, skeleton projection | `referee/frame.ts` (`fromFlat`, `coverProject`) | Used as is |
| Save a set: `workout_sessions` → `rep_events` → `finish_session` | `apps/mobile/src/lib/sets.ts` | Move to `packages/data` so web and phone share it |
| Server checks: ≥0.8 s per rep, battle sets refused, XP only on the server | `supabase/migrations` | Nothing to change |

New web-only code is small: `lib/pose/` (load the model, run it on video frames, draw the skeleton) and the page.

## 1. Model choice and size

**MediaPipe Pose Landmarker, BlazePose GHUM "lite", float16, v1** (Google, Apache-2.0), run with
`@mediapipe/tasks-vision` 1.4.0.

- It is the same BlazePose model family the phone app uses (`react-native-pose-detection`), with the same 33
  landmarks, so the shared thresholds mean the same thing on both.
- It has heel and toe points, which the squat's heel-lift check needs. MoveNet (TensorFlow.js) has only 17 points
  and no feet, so it was rejected.
- Download sizes, served from our own site (`/pose/`, never a CDN, so no third party sees the user while the
  camera is on):

| File | Size | Over the network |
| --- | --- | --- |
| `pose_landmarker_lite.task` (model) | 5.8 MB | about 5.5 MB (barely compresses) |
| `vision_wasm_internal.wasm` (runtime) | 14.7 MB | about 4.2 MB gzipped |
| JS loader | 0.3 MB | small |

- **About 10 MB once, then cached.** It is downloaded only after the user taps Start, never on other pages.
- `scripts/pose-assets.mjs` copies the runtime from npm and downloads the model at build time, pinned by sha256: a
  changed file fails the build. The binaries are not committed (`.gitignore`).
- Alternatives:
  - "full" (9.4 MB) is more accurate but slower. Keep it as an option for laptops.
  - "heavy" (about 30 MB) is too slow for phones.

## 2. Expected speed on a mid-range Android phone

- **Measured here:** 11–12 fps, on a cloud server with a *software* GPU (no real graphics chip). That says nothing
  about phones, except that the full pipeline works end to end.
- **Estimate (not measured):**
  - About 15–30 fps for "lite" with the GPU (WebGL) delegate in Chrome, on a 2022+ mid-range Android phone
    (Snapdragon 6/7-series class).
  - Lower on CPU-only fallback.
  - The 640×480 camera input keeps the cost and heat down.
- **What the referee needs:** at least **15 fps**. Smoothing averages 5 frames, and anti-cheat ignores gaps over
  150 ms.
- **How we will know:** the prototype shows live `fps · GPU/CPU`.
  - Before the next PR, run it on at least 3 real phones (one budget, one mid-range Android, one iPhone).
  - Record the median fps in this doc.
- **If a phone is under 15 fps:** show "This phone is too slow for the referee" and don't count the set, rather
  than count it badly.

## 3. Which exercises first

1. **Push-up** (prototype now). Its hints are exactly "Go lower" and "keep one straight line" (hips sagging or
   too high).
2. **Squat.** Standing up makes it the easiest to frame, and phone propped on a shelf.
3. **Plank.** A hold timer; already in the engine.
4. Later: reverse lunge, diamond push-up. Pull-up last (a bar and a camera both need to fit).

All thresholds are marked `tuning: 'synthetic'` in core: they were tuned on generated data, not real people.
**Before web sets earn XP**, record and check about 20 real sets per exercise (phone and web) and adjust the
thresholds once, in core, for both apps.

## 4. How cheating is detected

Already built (shared with the phone app):

- **On the device**, per set:
  - body left the frame;
  - the detector is guessing (low confidence);
  - sudden pose jumps (video cuts, a photo swapped in, tracking jumping to another person);
  - every rep taking exactly the same time (looks machine-made);
  - not side-on to the camera.
- A flagged rep doesn't count. The set's flags are stored for review.
- **On the server:** `finish_session` refuses reps faster than 0.8 s and battle sets. XP, ranks and battle
  winners are decided by the database, never by the browser.

New risks on the web, and what we do:

| Risk | Mitigation | Honest limit |
| --- | --- | --- |
| A "virtual camera" (OBS etc.) plays a recorded video | Flag the set if the camera label says virtual/OBS; the pose-jump and timing checks catch most loops | Labels can be renamed |
| Someone edits the page's JavaScript and sends fake rep counts | Server plausibility checks (speed, daily caps), flags kept for review, RLS so they can only touch their own rows | No browser app is tamper-proof; the phone app has the same limit |
| Laptop webcam at a desk | Setup check (whole body, side on) blocks the start | — |

**Proposal:**

- Ranked **battles stay phone-only** at first.
- Web sets count for training XP after the threshold tuning.
- Later idea, not built: a random liveness prompt ("raise your left hand").

## 5. Privacy wording for the policy (draft)

> **Camera referee on the website.** If you use the camera referee on our website, your browser asks for
> permission to use your camera, and only after you tap Start. The video is analysed by a pose model that runs
> inside your browser on your own device. The video is never uploaded, recorded or stored by us. We only save
> the results of your set: how many reps, whether each one counted, a form score, short reasons such as "go
> lower", and signals that a set may need review (for example, your body left the frame). The camera turns off
> when you tap Stop, leave the page or switch apps. The pose model files are downloaded from our own website,
> not from a third party.

This replaces "The website never uses your camera" in `packages/core/legal.ts` **in the PR that ships the feature,
not before** (today the public site still does not use the camera; the lab route is hidden). It needs the same
lawyer's review as the rest of the policy.

## Next PRs (after your go-ahead)

1. **Shared saving.** Move `saveSet` from mobile to `packages/data`; mobile behaviour unchanged.
2. **Web referee, training only.**
   - Setup check, the push-up and squat sets, the save flow with "success only when `finish_session` says yes".
   - Remove the lab route.
   - Update the privacy text.
3. **Measure and tune.** Real-device fps table; threshold tuning from real recordings.

## Decisions for you

- OK that the first use downloads about 10 MB (shown with a progress note)?
- Battles phone-only on the web for now?
- Allow laptop webcams, or phones only?
