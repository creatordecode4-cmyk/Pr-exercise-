# Pose tracking (web): before and after

## Before

- **Model and thresholds:** MediaPipe Pose Landmarker **lite** (the smallest BlazePose), using MediaPipe's default thresholds of 0.5 for detection, presence and tracking.
- **Camera:** asked for 640×480.
- **Delegate:** GPU with a CPU fallback. This was already in place.
- **No cleaning:** the raw points went straight to the referee. A lost joint, a jump to the background, or a hidden far arm all landed in the count.
- **No feedback:** nothing on screen said which body part the camera could not see.

## After

| | |
|---|---|
| Model | **full** by default. After a short warm-up, the app times 40 frames. If they average more than 55 ms (under ~18 fps), it switches to **lite** on its own. |
| Delegate | GPU (WebGL) first, then CPU if the browser refuses GPU. |
| Thresholds | Detection, presence and tracking all lowered from 0.5 to **0.3**, so a lying body is kept. |
| Camera | Asks for **1280×720**. |
| Lying body | When the body looks horizontal or the model is unsure, the app also tries the picture turned 90° each way (one turned picture per frame, every 30 frames). It maps the points back to the original picture and compares the mean confidence of shoulders, elbows, wrists, hips, knees and ankles. See the rules below. |
| Cleaning | Smoothing (one-euro), short dropouts held for up to 0.3 s, and the hidden far side filled from the near side when side-on. A jump to another body or object is held back for 0.4 s, and one joint teleporting for a frame is held back too. |
| On screen | A strip with one dot per body part (green / amber / red). A **Names** toggle draws "L elbow", "R knee" and so on next to the joints. A plain message for the first part not seen (e.g. "Left elbow not visible: turn slightly or add light"). |
| Diagnostics | **Save test frames**: only when tapped, saves 5 JPEGs to the phone's downloads. Each has the skeleton, labels, model, turn, ms per frame, fps and the confidence of each part drawn on. Nothing is uploaded. |

### Rules for switching to a turned picture

A turned picture is used only when:
- it wins by at least 0.08 in **two checks in a row**, so the view does not flicker; and
- the current picture is unsure (score below 0.7). If the current picture is confident, the turned one must win by 0.2.

The 0.2 guard is there because of what the real model did: on the upright test photo, the 90° turn scored a little higher (0.77 vs 0.75) but put the hips and wrists in the wrong places.

## Measured (real MediaPipe models, headless Chromium, CPU, single pictures)

`before-after-models.jpg` shows the same picture through the old setup (lite, 0.5, no turn) and the new one (full, 0.3, best of 3 turns). "Key score" is the mean confidence of the six key joint pairs, taking the better side of each pair.

| Picture | Before (lite, 0.5) | After (full, 0.3) | Turn scores (0 / 90 / −90) |
|---|---|---|---|
| Person lying across the picture (photo turned 90°) | 0.60 | **0.75** | 0.75 / 0.67 / 0.67, so no turn was needed |
| Same person upright | 0.69 | **0.75** at turn 0 (the app keeps 0) | 0.75 / 0.77 / 0.60 |

**Be careful with these numbers:**
- The test picture is a photo of a person in a spacesuit (upper body only), not a push-up. The higher score for knees and ankles in the "after" column partly comes from the model guessing legs that are not in the picture. A higher score does not always mean better placement.
- On this picture the turned versions did **not** win. Turning is a rescue for when the upright model loses a lying body, and it could not be proven on a real push-up here.
- In headless Chromium (software graphics), full took over 55 ms per frame, so the app switched itself to lite. That is the slow-phone path working. Real phones with a GPU should stay on full.

## Screens

- `landscape-quality-names.jpg`, `portrait-quality-names.jpg`: the position check with the quality strip, the message inside the checklist, and body part names on. The camera is Chromium's fake camera playing the turned photo.
- `saved-test-frame-example.jpg`: one of the 5 pictures **Save test frames** writes to downloads.

## Still needs a real phone

Lie side-on in landscape, tap **Names**, check that the labels sit on the right joints, then tap **Save test frames**. Those 5 pictures are what we need to tune further. The user decides whether to share them; the app never uploads them.

---

# Any camera angle, and advice instead of a gate (Dec 2026)

## What a real user video showed

Tracking worked (the stick figure sat on the body), but the count stayed at **0** for the whole video. The user did
push-ups **facing** a portrait phone. The setup checks "Side-on to the camera", "Phone steady" and "Body clearly seen"
never turned green, and every check had to be green before counting started. The big checklist also covered the middle
of the video, and the Sound / Voice / Avatar buttons sat on top of its text.

## What changed

| | Before | After |
|---|---|---|
| What starts counting | All six setup checks green | **One thing only**: shoulder, elbow and wrist of one arm seen with confidence ≥ 0.6 for about 1 s (≥ 0.5 keeps it, a dip under 0.3 s is ignored). Then 3-2-1 in the count headline, then counting. Lose the arm during 3-2-1 and it waits again. |
| Side-on, landscape, distance, light, phone steady | Hard requirements | Amber **tips** in a small chip row at the bottom ("Tips 4 ▾" collapses it). Hidden once counting starts. Never block on portrait vs landscape. |
| Why it has not started | A checklist with six rows | **One line** with the exact reason, e.g. "Elbows not visible: lift the phone a little" |
| Elbow angle | 2D angle in the picture (meaningless from the front) | **3D world landmarks** (MediaPipe, metres). The 2D angle is averaged in only side-on and only when the two agree within 15°. No 3D, side-on: 2D. No 3D, facing: shoulder drop per shoulder width (fallback, untuned). |
| Body line (hip sag / pike) | 2D, side-on only | 3D when the world points are there (works from the front only if the feet are seen); else 2D side-on |
| View | Not shown; "Turn sideways" warning from the front | Small **"Front view" / "Side view"** badge; no "turn sideways" warning |
| Anti-cheat "body out of frame" | Head, shoulder, elbow, wrist, hip, ankle | Push-ups (any angle): head and **arms** only, since facing a phone on the floor the hips and feet hide behind the body. The pose-jump check anchors on the shoulder when there is no hip. |
| Live "not visible" message | Any part, including feet | Push-ups (any angle): only shoulders / elbows / wrists |
| Stick figure | Thick lines (4.5 % of body length), solid joints | Thin lines (1.4 %, 3–10 px), slightly see-through, small joints; a joint fades with its confidence and while it is lost |
| Controls | 7 buttons in 3 rows over the checklist | Sound, Voice, Flip, **More** (Avatar, Names, Save test frames), Finish/Cancel; 44 px tall, wrap without overlapping, inside the safe area |

Still strict: depth (elbow under 100° at the bottom), lockout (above 150° at the top), the 0.8 s minimum per rep on this phone **and**
on the server (unchanged), and the hip-line faults when the 3D body is seen.

Exercises: the push-up and its wide, knuckle, incline and decline variants use any-angle judging.
**Wall and pike push-ups do not** (their body line is different): they keep the side-on rules. Squats, lunges, dips,
pull-ups and the plank keep their own rules, but they also no longer need all six checks green: only their measured
parts (legs for squats/lunges, shoulder-hip-ankle for the plank).

The phone app (`apps/mobile`) is unchanged: any-angle judging in `packages/core` is opt-in
(`createSession(ex, aspect, { anyAngle: true })`), and only the web passes it. A test proves the old path gives the
old results.

## Screens (Chromium fake camera playing the upright astronaut photo, 390 × 844 and 844 × 390)

- `anyangle-portrait-waiting.jpg`: before counting. Badge, one reason line, tip chips, controls. The middle of the picture is clear.
- `anyangle-portrait-live.jpg`: counting. Tips gone; count, depth bar and quality strip kept; thin stick figure.
- `anyangle-landscape-waiting.jpg`: the same in landscape.
- `anyangle-portrait-more.jpg`: **More** open (Avatar, Names, Save test frames), no overlapping buttons.

## Tests

- `packages/core/referee/tests/any-angle.test.ts`: synthetic 3D push-ups seen from the side and from the front
  (picture points plus world points). Good reps count, shallow reps fail "Not deep enough", no movement counts
  nothing, sagging hips and too-fast reps fail, from both views. The front view without 3D (shoulder fallback) and the
  old rules without the option are tested too. Hidden hips/feet facing the camera do not flag the set.
- `apps/web/lib/referee/gate.test.ts`: the count gate (arms only, one side is enough, the reason line, the 1 s hold,
  wobble tolerance) and the tips.
- `apps/web/lib/pose/rotate.test.ts`: world landmarks turned back the same way as picture points.
- `apps/web/lib/pose/stick.test.ts`, `quality.test.ts`: fading joints, and the message limited to the arms.

## Not proven yet (needs a real phone)

- No real push-up video was available here. The 3D numbers come from synthetic bodies; MediaPipe's real world
  landmarks are noisier. Front-view depth from real 3D, and the shoulder-drop fallback, are **untuned**.
- World landmark "down" is assumed to be the picture's down (phone upright or flat in landscape). A tilted phone
  makes the 3D body line less reliable.
- Please record one set facing the phone and one side-on, with **?debug=1** (shows view and angle source) and
  **Save test frames**.
