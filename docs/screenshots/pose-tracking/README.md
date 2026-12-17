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

# Loose clothes and support cheats (Dec 2026)

## What real users showed

People train in loose or thick trousers. The knees and ankles are then hidden or found with low confidence, and the
leg points that come back sit in the wrong place. The referee must still judge fairly, and it must notice cheating
with support: knees on the floor, hands on a raised surface, a hand on the thigh, leaning on something, bouncing.

## How it works (one shared framework: `packages/core/referee/support/`)

- `config.ts`: EVERY threshold, with comments. All untuned, checked on synthetic landmark sequences only.
- `body.ts`: leg points are trusted only at confidence 0.7 (the referee's usual limit is 0.5): loose cloth gives leg
  points that are confidently wrong. Hidden legs are worked out from the hip: a push-up's ankle is placed on the
  floor one body length (2.7 torsos) from the shoulder; a squat's knee angle comes from how far the hip dropped
  below its standing height. Evidence from inferred joints counts for less (x0.75).
- `judge.ts`: the cheat checks. Each has a weak level (counted, with a tip) and a strong level (not counted). A
  per-frame signal must last 4 frames in a row, with hysteresis; form faults count only from values that held 3
  frames. "Not sure" always means "counted with a tip".
- Each exercise declares `support`: the joints it truly needs, the joints that may be inferred, and its cheats.
- **Opt-in.** Only the web app passes `{ support: true }`. The phone app never does, so it keeps its old rules
  (tested: `support is opt-in`). The server rule (0.8 s per rep) is unchanged.
- A hidden leg shows ONE calm line, never red: "Legs hidden by loose clothes: fitted trousers give the most accurate
  check." The start gate waits only for the needed joints (a squat no longer waits for the knees).

## Exercises in this PR

| Exercise | Needed joints | Inferred when hidden | Cheat checks |
| --- | --- | --- | --- |
| Push-up, diamond, wide, knuckle, decline | shoulders, elbows, wrists | knees, ankles, heels, toes (legs from the hip) | knee push-up, hands on a raised surface, hand on the thigh, rocking / shifting the body, bouncing at the bottom; hip sag / pike against the inferred leg line |
| Incline push-up | shoulders, elbows, wrists | legs | hand on the thigh, rocking, bouncing (hands on the bench ARE the exercise; the steep body is not a knee push-up) |
| Wall push-up | shoulders, elbows, wrists | legs | hand on the thigh, bouncing (upright: no floor, no stable shift direction; body line only with seen ankles) |
| Pike push-up | shoulders, elbows, wrists, hips | legs | hand on the thigh, bouncing (hips high on purpose; pike check only with seen ankles) |
| Squat | shoulders, hips | knees, ankles, heels, toes (knee angle and depth from the hip drop) | standing check before the first rep, leaning on a wall / chair between reps, a hand held on a support (wrist still while the hips move), hands pressing on the knees, bouncing out of the bottom, knees caving in (front view only), half reps |
| Plank (forearms) | shoulders, elbows, hips | legs (ankle on the floor) | resting on the knees, hip sag / pike against the inferred line, "get into position" from the torso angle |

Knee push-up: the app has no knee push-up exercise, so a knee push-up is marked **not counted** for the full
push-up ("Knee push-up detected: not counted as a full push-up"). With the knees hidden, shoulders and hips alone
cannot tell a knee push-up from badly sagging hips, and the message says exactly that.

## Left for the next PR

Lunges (reverse lunge), dips (all four), pull-ups and chin-ups (all four): swinging / kipping, legs pushing off the
floor or a chair, chin not clearing the bar, feet resting on something, hands on the knees. They keep today's rules
on web too (they declare no `support` yet).

## Tests (`packages/core/referee/tests/support.test.ts`, synthetic)

Adult proportions (arm 0.62 m, torso 0.5, thigh and shin 0.45), legs seen / loose (confidence 0.55, points jumping
4 cm) / hidden. Clean reps count with loose or hidden legs (push-up, squat side and front, plank, every push-up
variant); every listed cheat is caught (knee push-up seen and hidden, raised hands, hand on the thigh, rocking,
bouncing as at least a tip, a hand on a chair, hands on the knees, knees caving in, leaning, knees-down plank,
sagging hips with hidden legs); five noise seeds per exercise never reject a clean rep; without `support` nothing
changes.

## Not proven yet (needs real phone videos)

Every threshold is a first guess on synthetic bodies. Most at risk: the knee push-up torso angle (30-34°) for people
with long arms or short legs, the forearm-plank knee angle (15-19°, a tip only below 19°), bounce speed (a fast
honest rep can look like a bounce: mostly a tip), and the squat hip-drop model for very tall or short legs.

## Screens (`support/`, Chromium fake camera, 390 × 844 and 844 × 390)

`portrait-live.jpg`, `landscape-live.jpg` (upright photo), `portrait-live-lying.jpg`, `landscape-live-lying.jpg`
(photo turned on its side). These are photos, not a person training: they only show the screen stays the same
(one reason line, no new panels) and that standing up gives no hip-line fault from the inferred legs.

# Close mode, tips-only cheats and one message (Dec 2026)

## What two real user videos showed

- Phone 2 m away, whole body seen: "Hands on a raised surface" / "Knee push-up detected" on almost every rep.
- Phone on the floor 0.5 m under the face: only head and shoulders in view. The model **invented** hips, knees and
  ankles at the picture edge, the cheat checks fired on them, and "not counted" climbed (14 → 25 in 10 real
  push-ups, "Rep 15 not counted" while standing). Two red banners stacked. Nothing said "too close".

## What changed

- **Cheat checks are tips only** (`SUPPORT.ENFORCE = false`). A rep is never "not counted" because of one; the code
  stays and comes back with one switch once tuned on real recordings.
- **Genuinely visible only** (`support/visible.ts`). A point within 4% of the picture edge counts as missing.
  Hips, knees and ankles also need confidence ≥ 0.7. Invented points never reach a rule. A body line worked out from
  hidden legs is capped below every fail limit, so it can lower the form score but never reject a rep.
- **Posture gate** (`support/position.ts`). Reps are counted only in a push-up position held about 1 s: leaning on
  the hands, wrists at or below the shoulders, head not above the hips, torso within 60° of horizontal. It resets
  when lost. While not in position there are no rep attempts and no form messages. A dip of less than 35° from the
  top is silently ignored ("not counted" only for real attempts).
- **Close mode** (`support/close.ts`). When the hips are not seen and the face or shoulders are big in the picture
  (eyes ≥ 4.5% / shoulders ≥ 30% of the picture height, held 10 frames), the badge says **Close mode**. The count
  then comes from size: eye distance and shoulder width against a baseline taken while you hold the top (20 steady
  frames, or 6 over 1 s on a slow phone).
  - Down: the size grows 30%.
  - Up: the size is back within 10% of the baseline.
  - The nose must also move, so a lean toward the phone is not a rep.
  - Smoothed, with hysteresis; one-frame tracking glitches are skipped. The 0.8 s per rep rule still applies.
  - Every close rep counts with the tip "Close mode, depth not checked". Depth and body line are not visible from there.
  - All thresholds, with comments, are in `support/config.ts` → `CLOSE`.
- **Too close.** In close mode with no steady top for 4 s, ONE instruction: "Move the phone back to about 2 m so your
  whole body is in view (or lay it flat 1.5 m away)." The setup tips show a small distance diagram.
- **One message at a time** over the video: small, near the bottom, at most two lines for the long instruction.
  Priority: note > rep result (2 s) > camera problem > form fault > tip.
- **Save landmarks** (More): the whole set's per-frame landmarks and world landmarks as a small JSON file in
  downloads. No video, nothing uploaded. Meant for tuning on real sets.

## Tests (`packages/core/referee/tests/close-mode.test.ts`, synthetic pinhole cameras)

- Standing, moving the arms and bending into position: 0 attempts. Then 3 push-ups and standing up: exactly 3.
- Small wobbles at the top: 0 attempts. Hips low but position not confirmed: no red form message.
- 10 clean push-ups count 10 in side view, front view at 2 m and close mode (with invented legs at the edge).
- Close mode at 5 frames a second: no "move back" message, all reps counted.
- Noisy eye distance with the shoulders leaving the frame, and a one-frame glitch at the bottom: no lost or double reps.
- Invented or edge legs never reject a rep or cause a cheat tip.
- Each new rule was checked by switching it off and seeing its test fail.

Browser check: a face close-up clip made from the test photo, zooming like a push-up toward a floor phone. It showed
Close mode and counted 7 reps for 7 face peaks in the saved landmarks.

## Not proven yet (needs the real videos)

- Thresholds are synthetic: `CLOSE.DOWN` 30% assumes the face roughly doubles at the bottom (0.5 m → 0.25 m).
- Close mode does not check depth or body line. It says so on every rep.
- The posture gate has not been tried on kneeling or incline set-ups by real users.
- The diagram is a sketch, not a tested illustration.
- Next step: record both real set-ups with **Save landmarks**, then tune `CLOSE` and the cheat thresholds.

## Screens (`close-mode/`, Chromium fake camera)

`close-mode-live` (face close-up: badge, 2 reps, one line), `portrait-waiting-diagram`, `portrait-live-one-message`,
`landscape-live-one-message`, `landscape-waiting`, `portrait-more-save-landmarks`.

# Upper-body view (Dec 2026, third real video)

## What video 3 showed

The phone was about 1 m in front of the user, low, in portrait. Head, shoulders and arms were in view; hips, knees and ankles were not.
For 8 real push-ups the screen showed 4 clean reps and 13 not counted. Close mode never started (the badge said "Front view").

- A pink trapezoid on the belly was the model's **invented** hip, drawn as if it were seen.
- Rejections came from "Body out of frame" (wrists at the bottom edge), "Tracking jumped" (one blurred frame), "Not deep enough",
  "Too fast" (one push-up seen as two attempts) and "Hips sagging".

## What changed

- **Is the lower body really seen?** (`support/visible.ts` → `lowerBodySeen`). A hip counts only with a knee or an ankle that is
  inside the picture and far enough from the hip: at least `LEG_MIN.knee` 0.4 / `LEG_MIN.ankle` 0.75 torso lengths. When the legs
  are out of view, the model squeezes the invented knees and ankles onto the torso (knee about 0.2, ankle about 0.55 torso
  lengths), so they fail this test.
- **Stick figure** (`drawableFrame`). It only draws genuinely visible joints (confident and not within 4% of the edge). Without
  a seen lower body it draws an **upper-body figure**: head, shoulders, elbows, wrists. No torso, no legs. While the session
  counts in the close or upper-body view, it stays upper-body even if one frame looks plausible. The quality dots show hips,
  knees and ankles red in those views, so they never claim the invented hip is seen.
- **Upper-body view** (`support/close.ts`, `session.ts`). It switches on when the lower body is not seen and both shoulders are,
  held 10 frames. Badge: **Upper-body view**. The count comes from two signals against a top baseline:
  - the size change of the eye distance or shoulder width;
  - the drop of the nose and the shoulder midpoint, divided by max(shoulder width, arm length, 5 × eye distance).

  Down means either signal passes its threshold (drop 0.2). Up means both are back near the baseline (drop under 0.08). The
  baseline moves up after 5 frames clearly above it, so a baseline taken low down repairs itself. There is no 3D elbow angle,
  body line or hip check in this view.
- **Depth is estimated** in this view. A deep rep (size +6% or drop 0.4) counts with "Upper-body view, depth estimated". A
  shallower one still counts, with "Maybe not deep enough: depth is estimated in this view". The tip line says "Depth is
  estimated in this view". A dip that never reaches the down threshold is not an attempt at all.
- **One push-up = one attempt.** The next attempt waits for the return to the top baseline. An attempt shorter than 350 ms
  (upper) / 300 ms (normal) is ignored. In the engine (support on, web only), a small re-dip on the way up stays part of the
  same attempt instead of failing it. The 0.8 s per rep rule is unchanged.
- **Only sustained problems reject** in the upper-body view. "Tracking jumped" needs the jump to hold 3 frames, and there is
  no out-of-frame check for wrists at the bottom edge. "Hips sagging", knee and "Too fast" from a double detection cannot
  happen here.
- **Fix for all views:** when the tracker's anchor joint switched sides (left shoulder ↔ right shoulder), that read as a jump.
  The previous position is now reset on a side switch.

## Tests (`packages/core/referee/tests/upper-body.test.ts`, synthetic camera 1.2 m ahead, low, tilted 30°)

- 8 push-ups with the wrists at the bottom edge and an invented hip on the belly: 8 counted, at most 1 not counted, no
  out-of-frame, jump, form or cheat message. The same holds at 1.1 s, 1.4 s and 2.4 s per rep.
- Single blurred frames: no "Tracking jumped", 8 counted. A 3-frame blur at the top: no attempt.
- Shallow dips (145°): 0 reps. Medium (115°): counted with the depth tip.
- The view switched on low down: the baseline moves up and 6 of 6 count.
- The stick figure never has a hip, knee or ankle without a genuinely seen lower body. It never draws wrists cut by the edge.
- Squeezed legs are not "seen", a real knee is. A shoulder side switch is not a jump. In side view, down → half up → down → up
  is one attempt.
- Each new rule was checked by switching it off and seeing its test fail.

Browser check: an upper-body clip made from the test photo. It showed Upper-body view, one message at a time, no page errors.
Its saved landmarks have 12 shoulder-drop cycles and the replay counted 11 reps, so nothing was counted twice. The two
close-mode clips still pass all 23 checks.

## Not proven yet

- All thresholds come from synthetic geometry, not from the user's real landmarks. The `LEG_MIN` margins are thin
  (squeezed knee about 0.2 vs a real front-view knee about 0.54).
- The badge can switch between Close mode and Upper-body view when the face is very big (eye distance near the close limit).
- Depth in this view is an estimate. A half push-up with the head dropped can pass.
- Not tried on a real phone yet. Next step: run video 3's set-up with **Save landmarks** and tune `UPPER`.

## Screens (`upper-body/`, Chromium fake camera)

`portrait-390-upper-live.jpg`, `landscape-844-upper-live.jpg`: the Upper-body view badge, a shoulders-and-arms figure with
no torso, red hip/knee/ankle dots, and one message. These come from a photo, not a person training.

# Knee push-ups (Dec 2026, user feedback after the upper-body fix)

## What the user saw

Full push-ups counted well. Knee push-ups were also counted as full push-ups, with no message. In the upper-body view the
legs are out of the picture. Elsewhere every cheat check was a tip only (`SUPPORT.ENFORCE = false`), so nothing flagged it.

## What changed

- **"Knee push-up" exercise** (`catalog.ts` → `knee_pushup`, referee `kneePushup` in `exercises/pushup_family.ts`). It is
  PRACTICE ONLY: no `dbId`, so it is never saved and earns no XP, like wide, knuckle, incline and decline push-ups. It is
  counted the same way as a push-up (elbow angle from any side, plus the close / upper-body view). There is no knee check,
  and its body line runs shoulder-hip-**knee**.
- **Variant chooser** (`lib/referee/variant.ts`, in the camera card above Start): **Full push-up / Knee push-up**.
  - Full says "Knees must stay off the floor." Knee says "Practice only: not saved, no XP."
  - The choice is remembered on this device (`pr.pushupVariant`). Choosing Knee switches the page to the practice exercise.
  - The chooser is locked while a set runs, is saving, or failed to save, so switching can never drop an unsaved set.
- **Strict knee check** (`support/judge.ts`, thresholds in `config.ts` → `PUSHUP.KNEE_STRICT`). It runs for full push-ups
  only, and only when the legs are **genuinely** in the picture: `lowerBodySeen` on the raw frame, and the knee itself seen
  at `TRUST_CONF` 0.7, not near the edge. That happens in side view or facing a phone on the floor about 2 m away.
  - Signal: the knee's height above the hands divided by the shoulders' height above them, near lockout.
    Full push-up about 0.4; knees on the floor about 0.05-0.1.
  - Down below 0.2, back up only above 0.27 (hysteresis). It must hold 6 frames in a row, and a rep is voided only after 6
    such frames.
  - The rep is NOT counted, even though the other cheat checks are still tips only. The message, live in red and in the
    summary: "Knee push-up detected: this does not count as a full push-up. Switch to Knee push-up for practice."
  - When the legs are not genuinely visible (loose trousers, out of the picture, invented), this check does not run.
- **Close / upper-body view, full push-up**: the knees can't be seen, so nothing is invented and no rep is rejected for it.
  - The live tip says "Legs not visible: knee push-ups cannot be detected in this view. For an exact check put the phone
    about 2 m away."
  - The result summary carries the label **"Unverified view: legs not visible"**. It is a label, not a rejection; the set
    still saves as before.
- **Weak knee cues, logged only** (`support/cues.ts`). For every rep counted in the close / upper-body view, the "Save
  landmarks" file gets one entry in a `cues` array. They are never used to judge:
  - `noseShoulderTop/Bottom`: nose height above the shoulders, per shoulder width;
  - `shoulderGrowth`: how much wider the shoulders look at the bottom than at the top;
  - `headWristTop/Bottom`: nose height above the wrists, per shoulder width (null when the wrists are not seen).

  The point is to find a real separating signal from recorded sets later.

## Tests

- `tests/knee-pushup.test.ts`, synthetic side view and front view at 2.2 m, legs in the picture:
  - full push-ups count with no knee message;
  - knee push-ups are not counted, with the switch message live in red and in the summary;
  - the Knee push-up exercise counts the same knee push-ups with no knee tip.
  - Legs below the trust confidence never void a rep. A 3-frame knee touch is not enough. A knee hovering between 0.2 and
    0.27 after touching down stays "down".
  - With confident knee points but `legsSeen` false, the judge ignores the knee.
  - Catalog: `knee_pushup` has no dbId and can't be saved; the push-up still can.
- `tests/upper-body.test.ts`: a full push-up set in the video-3 scene is labelled unverified, never flags knees, and logs one
  cue per rep. The Knee push-up exercise there counts all 8, with no label.
- `support.test.ts`: the old "knee push-up seen = tip only" case now expects the strict message.
- Web: `variant.test.ts` (mapping, memory, broken storage, practice / never saved) and `landmarkFile.test.ts` (`cues`).
- Each new rule was checked by switching it off: hysteresis (UP = DOWN), frames (1), ENFORCE off and the `legsSeen` guard
  each made their test fail.

Browser check (Chromium fake camera, 390 × 844 and 844 × 390, server answers mocked):
- the chooser shows with Full first and the knees line; Knee switches the page and is remembered after a reload;
- a Knee set sends nothing to the server and says "Practice set: not saved, earns no XP.";
- a full push-up set from the upper-body clip shows the legs tip live, the "Unverified view" label in the summary, and
  writes `cues` into the landmarks file; no page errors.

The browser check also found a bug, now fixed: the camera card and the manual log shared one React `key`, so after switching
the old camera card stayed on the page.

## Not proven yet

- Thresholds are synthetic geometry, not real recordings. A real knee push-up filmed from 2 m with the phone higher than
  the floor may give a different share. Next step: record both kinds with **Save landmarks** and tune `KNEE_STRICT`.
- Full push-up variants built on the push-up support (wide, knuckle, decline, diamond) get the same strict knee check.
- In the close / upper-body view knee push-ups are still counted as full. The set is only labelled; the cues have not
  been looked at on real data.

## Screens (`knee-pushup/`, server answers mocked)

`portrait-390-chooser-full`, `portrait-390-chooser-knee`, `portrait-390-summary-unverified` (the XP line is a mocked
server answer), and the same three at `landscape-844-…`.

# Squats from the side and the front, and the phone placement guide (Dec 2026, PART 1)

## What the user saw

Push-ups counted well after the last fixes. Squats did not:
- **Side view:** some reps were counted twice, and some were counted while the user just stood there or the phone shook.
- **Front view (facing the phone):** nothing was counted at all.

## What changed (web app, plus additive code in `packages/core`; no database or server change)

### Shared foundation
- **Posture gate for standing exercises** (`support/squat.ts` → `createStandingCheck`). The user must stand upright for
  about 1 s (the existing `createPositionGate`, 1000 ms) before anything counts. If the posture is lost, the attempt in
  progress is dropped. Walking counts as lost: the hips slide sideways fast, or the shoulders grow or shrink fast.
- **One movement = one attempt:**
  - a dip and re-dip on the way up stays one attempt;
  - down and up in under `MIN_ATTEMPT_MS` (0.6 s) is a tracking spike or a shaking phone, so it is not an attempt;
  - the 0.8 s per rep server rule is unchanged.
- **Standing baseline.** The model learns the standing pose from upright frames with the hips near their highest point:
  hip height, torso length, and thigh, shin and hip-to-ankle lengths. Depth is measured against this baseline, not
  against fixed numbers.
- **Several signals, with a cross-check:**
  - the 2D side angle and the 3D world angle are averaged when they agree within 20°; otherwise the picture wins;
  - when the signal source changes, the jump fades out over a few frames, so it never shows up as a fake rep;
  - hidden joints never reject a rep.
- **Honest stick figure:** unchanged in this PR. Inferred joints are still drawn as inferred, and the new squat model
  draws no extra joints.

### Squat, side view (best accuracy)
- The knee angle comes from the 2D side picture, cross-checked with the 3D world angle. A hidden ankle is inferred.
- The torso lean is judged in 2D when side-on, and only after 8 calm standing frames, so it no longer causes a false
  "Stand tall" tip.
- Depth rules:
  - shallower than a half squat: **not counted** ("Not deep enough…");
  - between a half squat and parallel: **counted, with a tip** ("Partial squat (counted)…");
  - hips at or below the knees: full depth, no tip.

### Squat, front view (works too)
Signals, best first:
1. Thigh and shin fold toward the lens: how much shorter they look than in the standing baseline.
2. The 3D world knee angle.
3. Hip and shoulder drop against the baseline. This is used when the knees or ankles are hidden, for example by loose
   trousers. It uses a 7-frame median and a dead band, so a shaking phone is ignored.

The view badge says **Front view**, and the tip says "Depth is estimated from the front. For the most exact depth put the
phone at your side." A rep is never rejected because the knees or ankles are hidden.

### Animated placement guide (`components/workout/PlacementGuide.tsx`, `lib/referee/placement.ts`)
- Two pictures side by side, SVG only, with no images or video:
  - **Side view** ("Best accuracy"): the phone at your side;
  - **Front view** ("Works too"): you face the phone.

  Each has a moving stick figure and a top view showing the phone on the floor or a stand, "≈ 2 m" away.
- Below the pictures: "Keep the phone still", "Keep your whole body in view", "Fitted clothes help".
- With `prefers-reduced-motion`, nothing moves; a faint bottom pose shows the movement instead.
- Where it shows:
  - in the setup card before the set (squat and the push-up family);
  - from a **How to place the phone** button (camera screen, More menu, and the page), as a native `<dialog>`;
  - **automatically** over the camera when counting can't start for 4 s. In that case it replaces the red error and
    shows the one reason line, for example "Hips not visible: move back a little". **Hide** closes it, and the button
    stays.
- Exercises without a guide yet (lunges and the others) keep the old diagram (PART 2).

## Squat thresholds (`packages/core/referee/support/config.ts` → `SUPPORT.SQUAT_COUNT`, plus the squat rep counter)

| Setting | Value | What it does |
|---|---|---|
| Counter top / start / bottom / hysteresis | 160° / 145° / 110° / 8° | Knee angle states of the rep counter (`exercises/squat.ts`) |
| `MIN_RANGE_DEG` | 35° | A movement smaller than this is not an attempt |
| `MIN_KNEE_DEG` | 120° | Deeper than this counts; shallower is "Not deep enough" (not counted) |
| Hip vs knee (fault `hip_below_knee`) | tip only | Above parallel: "Partial squat (counted)" |
| `MIN_ATTEMPT_MS` | 600 ms | A quicker dip is a spike or shake, not an attempt |
| `MIN_REP_MS` (server rule) | 800 ms | Faster reps are "too fast" (unchanged) |
| Posture gate hold / lost | 1000 / 500 ms | Stand still about 1 s before counting; reset when the posture is lost |
| `TOP_FRAMES`, `STAND_BAND` | 120 frames, 0.08 torso | Standing = hips within 0.08 torso of their highest point in about 4 s |
| `BASE_FRAMES` / `BASE_FRAMES_MAX` | 10 / 60 | Frames needed for the standing baseline, and the most kept |
| `VIEW_FRAMES` | 8 | Frames in a row before the Front / Side badge changes |
| `MIN_SEGMENT` | 0.3 torso | A thigh or shin shorter than this is too foreshortened to use |
| `SHIN_SHARE` | 0.43 | Shin hidden: the shin is taken to lean 0.43 of the thigh's angle |
| `CROSS_DEG` | 20° | 2D and 3D angles within this are averaged |
| `SHAKE_MEDIAN` | 7 frames | Median filter on the hip drop (knees hidden) |
| `DEADBAND` | 0.07 | Hip drops smaller than this share of hip height are ignored (knees hidden) |
| `HIDDEN_DEPTH_DOUBT` | 0.2 | Knees hidden: the depth guess leans toward "deep enough", so a partial tip shows only when clear |
| `SWITCH_DECAY` | 0.85 / frame | The jump fades out when the signal source changes |
| `WALK` | 300 ms, 1.5 torso/s, 0.6 /s | Walking sideways, or toward / away from the phone, breaks the posture gate |
| `STANDING.SETTLE_FRAMES` | 8 | Calm standing frames before the torso lean is judged |

## Tests

- `packages/core/referee/tests/squat.test.ts`: a synthetic 3D body seen from a chosen angle, with optional world points,
  phone shake, and seen / loose / hidden legs.
  - Side: 10 clean squats = 10, side view, no front tip; a wobble at the bottom = one rep; a slow pause still counts.
  - Front: 10 = 10 with the Front view badge and tip, including hidden knees and loose trousers; a 45° view also works.
  - Standing still for 15 s, and a shaking phone (2 strengths): 0 reps and 0 attempts, side and front, every leg case.
  - Squats with a shaking phone: 5 = 5. Walking past makes no attempts. A 0.55 s bob is not an attempt.
  - Depth rules: a 140° squat is "Not deep enough" when the legs are seen; a 105° squat counts with the partial tip; a
    full squat has no tip. With hidden legs, the shallow 140° dip is not counted and no rep is rejected.
  - The posture gate: 0.3 s of standing is not enough; leaving the picture resets the attempt in progress.
- `support.test.ts` and `guide.test.ts` were updated for the new rules (too shallow / partial, gate between reps, the
  front-view note).
- `apps/web/lib/referee/placement.test.ts`: which exercises get a guide, the pose keyframes, and when "can't count" shows
  the guide.
- Every new guard was switched off once to make sure a test fails: dead band, median, posture gate, walk check, minimum
  attempt time, and the front legs path.

Browser check (Chromium fake camera playing a face-only clip, 390 × 844 and 844 × 390):
- the guide shows two animated panels, "Best accuracy" and the 3 tips;
- the dialog opens from the button and Esc closes it;
- when counting can't start, the red line shows first, then the guide replaces it (about 10 s after Start, which
  includes the countdown); Hide works and the button stays;
- the push-up guide shows; lunges have no guide yet;
- reduced motion shows still pictures;
- no page errors.

## Not proven yet (needs real phone videos)

- All counting numbers are tuned on synthetic geometry. Real MediaPipe world z from the front is noisy, and how much it
  helps is unknown. Next step: record side and front sets with **Save landmarks** and tune `SQUAT_COUNT`.
- With hidden legs, front depth is an estimate from the hip drop. Very tall or very short users, or a phone placed low
  and tilted, may need different values.
- If the phone is moved for good mid-set while the legs are hidden, counting stalls until the standing baseline re-learns
  (a few seconds of standing).
- The push-up depth bar now reads the session angle (`fromAngle`) instead of its own copy; push-up counting is unchanged.

## Left for PART 2

Lunges, rows, plank and other holds, and every other camera exercise in the catalog, on the same foundation (posture
gate, baseline, several signals, view badge), each with its own animated placement guide. Pull-ups and dips: see
below (PART 2A).

## Screens (`squat-guide/`)

- `portrait-390-squat-guide`: the setup card.
- `portrait-390-squat-dialog`: the "How to place the phone" dialog.
- `portrait-390-squat-help`: shown automatically over the camera, with the reason line.
- `portrait-390-squat-guide-reduced`: reduced motion.
- `portrait-390-pushup-guide`: the push-up guide.
- `landscape-844-squat-guide`, `landscape-844-squat-dialog`, `landscape-844-squat-help`: the same in landscape.

# Pull-ups and dips (PART 2A, web referee)

Real phone test (Dec 2026): 4 clean pull-ups gave **13 "not counted" attempts and 1 counted rep**; clean dips were
not counted properly at all.

## Why one pull-up became many attempts

Pull-ups and dips had no support spec, so the web used the old elbow-angle counter (made for push-ups):

- At the dead hang the elbow sits right at the "top" threshold (155°). Tracking jitter and body swing cross the
  "start" line (140°) again and again: every crossing opened an attempt.
- On the way down, a re-bend of more than 8° closed the attempt as "Not locked out" and the next small rise opened a
  new one. One real rep became 3 or 4 attempts, each judged too short, "too fast" or "not locked out".
- Seen from the front the counter switched between the left and the right arm, and the bar hides the wrists, so the
  elbow angle jumped.
- The "facing the camera" warning also fired from the front, the natural way to film a pull-up.

Repro on the same synthetic frames (4 clean reps, jitter 0.012 + elbow spikes, `tests/pullup-dip.test.ts`):

| | old counter | new counter |
|---|---|---|
| Pull-ups, side / front / back, 3 seeds each | 15 to 20 attempts, 0 to 2 counted | 4 attempts, 4 counted |
| Dips, side / front, 3 seeds each | 19 to 22 attempts, 0 to 1 counted | 4 attempts, 4 counted |

## What counts now (`packages/core/referee/support/cycle.ts`)

One attempt = one full cycle: start position → target → controlled return. Mobile is unchanged (support checks are
web only).

- **Signals**, normalised by L = the arm length learned with straight arms, so the phone distance does not matter.
  - Pull-up: nose height and shoulder height against the bar line (the median wrist height while hanging; remembered
    when the bar hides the hands). Elbow angle and shoulder-to-wrist distance for "arms straight". From behind (nose
    not seen) the shoulders alone.
  - Dip: shoulder drop below the top, and side-on the elbow angle too. From the front, the shoulder-wrist distance,
    corrected by the change in shoulder width.
- **Smoothing**: median of 5 frames, then an EMA. States must hold 3 frames.
- **Position gate**: hanging (hands above the shoulders) or supported (shoulders above the hands) for 1 s before any
  attempt counts. Hands moving (getting on or off the bar, re-gripping) close it at once, so getting onto the bar is
  never an attempt. Legs and hips are not needed.
- **Hysteresis**: an attempt starts above START and ends back below REST with the arms straight. A wobble at the top
  or the hang never starts or splits an attempt. A real half return (≥ RETURN_DROP) then a new pull = the next attempt.
- **Judging**:
  - Pull-up counted = nose over the bar (2 frames) **and** straight arms at the bottom.
    Top reached without a full hang → not counted, "Go all the way down". Not reaching the bar → not counted,
    "Chin over the bar". Swinging hips → counted, tip only.
  - Dip counted = shoulders at about elbow level (or elbow ≤ 95° side-on) **and** arms locked at the top. Depth below
    MIN_DEPTH → not counted, "Go lower". Gray zone → counted with a "Partial dip" tip. No lockout → "Lock out".
  - A spike shorter than 700 ms that never reached the target is not an attempt. A real rep is always judged; the
    server rule (MIN_REP_MS = 800, unchanged) says "Too fast".
- **Before hanging**: the tip says "Hang from the bar with straight arms to start" (dips: "Hold yourself up on the bars
  with straight arms to start"). No red "facing the camera" warning.

## Thresholds (`packages/core/referee/support/config.ts` → `SUPPORT.PULLUP`, `SUPPORT.DIP`)

| key | pull-up | dip | meaning |
|---|---|---|---|
| HANG_HOLD_MS / SUPPORT_HOLD_MS | 1000 | 1000 | in position this long before attempts count |
| HANG_LOST_MS / SUPPORT_LOST_MS | 500 | 500 | out of position this long = the attempt is dropped |
| HANG_WRIST_ABOVE / SHOULDER_ABOVE | 0.05 L | 0.2 L | what "hanging" / "supported" means |
| NOSE_TOP, SHOULDER_TOP | 0, 0.3 L | – | chin over the bar; shoulders under the bar when the nose is not seen |
| FULL_DROP, FULL_ELBOW, TOP_ELBOW | – | 0.4 L, 95°, 165° | full dip depth |
| MIN_DEPTH | – | 0.9 (was 0.6) | below this share of full depth: not counted, "Go lower" |
| START / REST / RETURN_DROP | 0.35 / 0.2 / 0.35 | 0.3 / 0.15 / 0.35 | hysteresis on progress (0 = start, 1 = target) |
| LOCK_ELBOW, LOCK_REACH | 150°, 0.88 L | 150°, 0.88 L | arms straight |
| HOLD_FRAMES, FULL_FRAMES | 3, 2 | 3, 2 | frames a state must hold |
| MEDIAN, EMA | 5, 0.5 | 5, 0.5 | smoothing |
| SWING, SWING_SCORE | 0.45 L, 0.8 | – | swinging = tip only |
| MIN_ATTEMPT_MS | 700 | 700 | spike filter (attempts that never reached the target) |
| BAR_FRAMES, BAR_SNAP, STILL_FRAMES | 30, 0.4 L, 5 | 30, 0.25 L, 5 | bar line memory, "hands moved" |
| TRACE_FRAMES | 300 | 300 | frames kept in the debug trace |

## Debug trace and "Save landmarks"

- `?debug=1` (or a triple tap on the count): the debug panel shows `gate`, `progress`, `full`, `lockout`, `nose_bar`,
  `shoulder_bar`, `elbow_deg`, `arm_L`, `bar_y`, `peak`, and the last 3 state changes (`event1..3`, e.g. "attempt
  starts", "target reached", "judged: counted").
- **Save landmarks** now also writes `trace` (one row per frame: signals, state, event; last 300 frames) and the
  pull-up / dip `cues` per rep (peak, nose over the bar, lowest elbow, elbow at the end, swing, time). No video.

## Tests (`packages/core/referee/tests/pullup-dip.test.ts`, synthetic only)

Synthetic landmark sequences (`tests/cycle-synth.ts`): a stick body hanging from a 2.2 m bar or supported on 1.1 m
bars, filmed from the side, the front and (pull-ups) the back, with walking in, standing, getting on and off.

- 4 clean reps → exactly 4 counted, 0 extra attempts, no warning (every view).
- Jitter 0.012 + elbow spikes (3 seeds per view) → still exactly 4. Jitter never creates attempts.
- Hands hidden near the top, legs hidden → still 4.
- Partial pull (chin under the bar), no full hang between reps, a half return then a short pull, swinging, small
  shrugs at the hang, a long jittery hold at the top.
- Walking, standing under the bar, getting on and off → 0 attempts.
- Dips: depth rules (full, gray zone, too shallow), no lockout, legs hidden, getting on the bars.
- The too-fast rule on a scripted signal; a quick full rep is judged, never dropped.
- Mobile keeps the old counter.
- The old counter's failure on the same frames is kept as a test (the cause above).

Browser (Chromium, fake camera, 390×844 and 844×390): guides, dialog, `?debug=1` values, hang tip, Save landmarks
with `trace`, practice set sends nothing, no page errors. The camera clips are a face and an upper body (no one
doing pull-ups or dips): 0 attempts were made from them.

## Not proven yet (needs real phone videos)

- **Every threshold is tuned on synthetic geometry only. Nothing was tested on a real pull-up or dip video.** Next step:
  record sets with **Save landmarks** (it now includes the trace) and tune `SUPPORT.PULLUP` / `SUPPORT.DIP`.
- Real MediaPipe wrists on a bar, kipping, and chin-ups with a narrow grip may behave differently.
- A person standing still with the arms down looks like "supported" for dips; only the hand-movement check stops a
  squat next to the bars from looking like a dip. Not seen on the test clips, not proven on real ones.
- Bench and chair dips use the same counter but get no placement picture (hands behind you, not on bars).
- Pull-ups stay practice-only on the web camera (no DB change); dips have no DB row.

## Screens (`pullup-dip/`)

- `pullup-panels-0`, `pullup-panels-1`: the pull-up guide (side "Best accuracy", front "Works too"), two moments.
- `dip-panels-0`, `dip-panels-1`: the dip guide.
- `portrait-pullup-dialog`, `landscape-dip-dialog`: the "How to place the phone" dialog.
- `landscape-pullup-guide`: the setup card in landscape.
- `portrait-pullup-live-debug`: live with `?debug=1`, not hanging yet: the hang tip and the counter values.
- `portrait-dip-live-debug`: live dip counter with an upper-body clip (not a dip): gate, progress and the last events.

# Phantom "not counted" attempts, and hiding manual-only exercises (Dec 2026)

Real phone test after PART 2A: on pull-ups and dips, a tiny movement (starting to move, just hanging, getting onto
the bar) still made about 10 "not counted" attempts, and some clean reps were missed.

Rule now: **a "not counted" entry only appears for a real, deliberate attempt. Small movement is silent.**

## What changed (`packages/core/referee/support/cycle.ts`, web only; mobile unchanged)

- **READY first.** Hold a valid start position about 1 s before anything counts: pull-up = arms near straight, wrists
  above the shoulders, body steady; dip = arms near locked, shoulders above the wrists, body steady. "Steady" = the
  averaged progress stays near the start (READY_ZONE) and moves less than STEADY, the body swings less than
  STEADY_SWING. Until then the tip says "Get ready: hang still with straight arms" / "Get ready: hold still at the
  top, arms locked". Hands moving (getting on or off, re-gripping) resets it.
- **An attempt starts** only after START (about 35 % of the range, body-scaled) and keeps going. Below that: nothing,
  no entry, no sound.
- **Silent unless deliberate.** An attempt that ends without reaching the target is shown as "not counted" only if it
  passed FAIL_MIN (60 % of the range). Smaller ones, and spikes shorter than 700 ms, are dropped silently.
- **One per movement.** A failed attempt less than MERGE_MS (1.5 s) after the last one is merged into it.
- **Clean reps still count**, on the way back to the start position. Back at the start = progress under REST with
  straight arms, or progress under LOCK_PROGRESS when the arms can't be measured. Dips from the front: locked out =
  shoulders back at the learned top height.
- **Dip depth**: MIN_DEPTH 0.6 → 0.9. 0.6 to 0.9 of full depth was counted before; now it is "Go lower". The 0.9 to 1
  gray zone is counted with a "Partial dip" tip.
- **Debug trace** (`?debug=1`, Save landmarks): every frame has a `state`: NOT_READY / READY / MOVING / COUNTED /
  NOT_COUNTED / SILENT. Silent drops are in the events as `silent: too small (44%)`, `silent: too short`,
  `silent: merged with the last fail`.

## New thresholds (`SUPPORT.PULLUP`, `SUPPORT.DIP`)

| key | pull-up | dip | meaning |
|---|---|---|---|
| READY_MS | 1000 | 1000 | hold the start position this long |
| READY_ZONE | 0.25 | 0.22 | averaged progress must stay under this to be "at the start" |
| STEADY | 0.25 | 0.25 | progress range allowed while getting ready |
| STEADY_SWING | 0.3 L | 0.3 L | body swing allowed while getting ready |
| LOCK_PROGRESS | 0.1 | 0.1 | back at the start when the arms can't be measured |
| FAIL_MIN | 0.6 | 0.6 | a failed attempt must pass this share of the range to be shown |
| MERGE_MS | 1500 | 1500 | failed attempts closer than this are one |

MIN_REP_MS = 800 is unchanged.

## Tests (`tests/pullup-dip.test.ts`, synthetic only)

- Hanging still, tiny wobble, swinging, getting on and off (side and front, 3 seeds, jitter 0.012) → 0 attempts.
- Small half-moves (elbow tops 95° to 140°) between clean reps → only the clean reps, traced as SILENT.
- Moving before READY → no attempt; the "Get ready" tip shows; the trace before READY is NOT_READY / SILENT only.
- 4 clean → exactly 4. Partial pull (about 70 %) → 1 "not counted" with "Chin over the bar".
- A half return then a short pull → one "not counted", the second merged.
- Dips: full, gray zone (counted, tip), shallow (Go lower), too small (silent); jitter side exactly 4.

## Not proven yet

- **All tuning is synthetic.** No real pull-up or dip video was tested.
- If the user does not hold still about 1 s at the start, the first rep is ignored (by design, but it can surprise).
- Front-view dips with heavy noise: the first rep can be missed silently (the test allows 3 or 4, never a phantom).
- Standing with the arms down still looks "supported" for dips; it reaches READY but any movement is then dropped
  silently, never shown.

## Manual-only exercises hidden (`packages/core/catalog.ts`)

Exercises the camera can't judge (`camera: 'none'`) are hidden from the picker (`byCategory`) and can never be a plan
suggestion. One switch: `HIDE_MANUAL_ONLY` (set it to `false` to show them again); one filter: `isPickable`. They stay
in `CATALOG`, so `findExercise` still resolves them for history, streaks, plans and battles, and their
`/workout/<id>` pages still build for old links. None of them has a database row. Nothing is deleted.

Hidden (24): archer_pushup, australian_row, negative_pullup, sumo_squat, jump_squat, forward_lunge, split_squat,
glute_bridge, calf_raise, wall_sit, side_plank, crunch, sit_up, leg_raise, hollow_hold, mountain_climber, burpee,
jumping_jack, high_knees, arm_circles, cat_cow, hip_flexor_stretch, worlds_greatest_stretch, childs_pose.
The Cardio and Mobility groups had only manual exercises, so they no longer show.

## Screens (`phantom/`, Chromium fake camera, the clips are a face and an upper body, no one exercising)

- `portrait-picker`: the exercise picker, camera exercises only (20), no Cardio or Mobility group.
- `portrait-pullup-live-debug`: `?debug=1` shows `state NOT_READY` and the hang tip; the trace had 0 NOT_COUNTED.
- `landscape-dip-live-debug`: the dip counter on an upper-body clip; the trace was NOT_READY, one READY frame, one
  SILENT, and 0 NOT_COUNTED.

# Pull-ups and dips from any camera angle (web only; mobile unchanged)

Real video: phone on the floor about 1 m away looking up, bar and wrists cut off. The screen said "Hang from the bar
with straight arms to start" for 20 s, 0 reps, 0 attempts. Cause (reproduced in `tests/pullup-any-angle.test.ts`):
READY needed the wrists and straight arms, and the signal was a picture-up shoulder rise in fixed units, which a
floor camera shrinks or tilts.

## What changed

- **READY** = shoulders + (elbows or nose) seen, still about 0.7 s (`CAL_MS`), in posture. No wrist or straight-arm
  requirement.
- **Baseline** taken automatically from that still posture, in body-scale units (upper arm / shoulder width), and
  taken again only while idle, steady and not deeper than the start.
- **View-invariant signals**: shoulder displacement along the body's own up axis (from the elbows, refined by PCA
  while idle), divided by the body scale; the 3D upper-arm angle when world landmarks exist (dips); nose secondary.
  Hysteresis, one attempt per cycle. `MIN_REP_MS` unchanged (800).
- **Partials**: 60–100 % of the target → one "not counted" with a tip; under 60 % silent.
- **Placement**: elbows/shoulders not seen → "Move the phone back or up so your shoulders and elbows are in view".
  No "Can't count yet" guide while someone is on the bar and in view (only when the body is out of the picture).
  The guide adds "Phone on the floor looking up works if shoulders and elbows are visible, 1.5-2 m away is best".
- **Honest stick figure**: hips drawn only when plausible (not on the belly: shoulder–hip ≥ 1 upper arm, else
  0.8 shoulder width; legs dropped with them). Shoulders lost → the figure holds still, then disappears after
  250 ms. The whole body jumping (someone walking past) → every joint snaps together instead of tearing apart.
- `?debug=1` and "Save landmarks" include baseline, axis_deg, disp_sw, top_sw, disp_of_top and state.

## Thresholds (`packages/core/referee/support/config.ts`)

PULLUP: `TOP` 0.8 (was 0.9), `ARM_SHARE` 0.45, `STEADY_POS` 0.25, `STEADY_ARM` 0.35, `STEADY_SHARE` 0.8,
`JOLT_WINDOW_MS` 200. DIP: `ARM_SHARE` 0.6, `ARM3_TARGET` 0.25, same steady/jolt values. Shared: `HIP_MIN` 1.0,
`HIP_MIN_SW` 0.8.

## Tests (synthetic only: a 3D stick body seen through a pinhole camera, `tests/cycle-cam.ts`)

- Cameras: floor looking up, front, side, rotated, back, close. Pull-ups and dips, seeds 1–3: 4 clean → exactly 4.
- #28 phantom plans (settle, wobble, walking, stand + quick move, phone moved, phone knocked): 0 reps, no "not counted".
- Partials: a pull-up stopping short of the bar → "Chin over the bar", a small one silent; dip to 115° → "Go lower", 145° silent.
- READY in under 3.5 s; elbows hidden → the placement tip.
- Fixed a bug in the old synthetic generator (`tests/cycle-synth.ts` `elbowAt`): front/back views bent the elbows
  above the bar.

## Known limits

- **Everything is synthetic.** The original floor video was not available as a file; no real phone video was replayed.
- Dips from a floor camera need the 3D world landmarks (the web passes them). 2D only → 0 reps there (never a phantom).
- Close-camera dips: a 115° dip stays silent instead of "Go lower".
- Dips still reach READY while standing still with arms down (no attempt is created; same as before).

## Screens (`any-angle/`, 390 px, Chromium fake camera: a face clip and an upper-body photo clip, no one exercising)

- `portrait-pullup-placement-tip`: only a face in view → the new "Move the phone back or up..." tip, 0 attempts.
- `portrait-pullup-guide-floor-text`: the guide with the floor-camera line.
- `portrait-dip-live-debug`, `landscape-dip-live-debug`: `?debug=1` with baseline, axis, displacement/top and state;
  the trace had 0 NOT_COUNTED.

# Pull-ups and dips: shallow back-to-back reps, walk-ins, drop-outs (Dec 2026)

Real report: phone on the floor ~1 m away looking up. 2–3 moderate, back-to-back pull-ups were counted as 1, and a
person walking in front at the start made a phantom "not counted".

## Cause (repro on synthetic frames, main before this fix)

- **Merged reps.** An attempt only ended when the body went all the way back to the start (full hang / lock-out). A
  rep that turned around at elbow ~125° never "ended", so the next rep was the same attempt. From the floor, moderate
  reps (elbow 80–89° at the top) were all "Chin over the bar", not counted, because chin-over-bar was judged with the
  bar out of the picture.
- **Phantoms.** Counting started as soon as a body looked like the start position for a moment. A passer nearer the
  phone (bigger, arms up or a tracker sliding onto them) could start and end an attempt: 11 of 160 synthetic walk-past
  cases on main.

## What changed (`packages/core/referee/support/cycle.ts`, new `support/track.ts`)

| # | Change |
|---|---|
| 1 | An attempt is judged when the signal comes back to `RETURN_FRAC` (50%) of that cycle's own peak, not to the full hang. `RETURN_STRICT` (off) keeps the old rule. |
| 2 | Rest level = low percentile (`REST_PCT`) of slow samples over the last 15 s, re-estimated every frame. |
| 3 | Range rule (pull-ups with the bar and wrists out of the picture): counted at ≥ 40% of the person's own reference range `R_ref` and ≥ 0.15 torso; under `NOISE` silent; in between "Partial pull". `R_ref` starts at a prior and follows counted reps (EMA, capped). |
| 4 | Torso scale L: running median of max(torso, shoulder width), changes > 30% rejected; fall-backs when hips are hidden. |
| 5 | Median then 1 Euro filter on the position signal (the old EMA is off for pull-ups/dips). Counting uses position only. |
| 6 | Session IDLE → ARMED → COUNTING (+ PAUSED). Needs 0.7 s steady in the start posture (visibility, scale in range, low drift). |
| 7 | Identity switch (scale jump or a joint/shoulders jumping > 0.3 L, held 2 frames) → drop, reset, IDLE. |
| 8 | Drop-outs: ≤ 0.3 s hold, ≤ 1.5 s freeze, longer → PAUSED, cycle dropped, re-arm 0.5 s. Visibility hysteresis 0.6 / 0.4, 2% edge = extrapolated. |
| 10 | Label "Counted by your range (bar not in view)" on the camera screen when counting by range. |
| 11 | Same machine for dips (judged by depth, not by range). |
| 12 | `?debug=1` and "Save landmarks" carry session, rest, e, cycle_peak, r_ref, count_at, commit_at, torso_L, why. |

All thresholds: `SUPPORT.TRACK` in `support/config.ts`. `MIN_REP_MS` (800) unchanged.

## Tests (SYNTHETIC only: `tests/pullup-shallow.test.ts`, `tests/track.test.ts`)

Counts and phantoms are separate assertions.

| Case | Before (main) | After |
|---|---|---|
| (a) floor, 3 back-to-back moderate pull-ups | 0 counted, 3 "Chin over the bar" | 3 counted |
| (a) front/side/rotated, full pulls, no re-lock (elbow 125°) | 2 attempts for 3 reps | 3 counted |
| (a) dips not locked out at the top (140°) | not measured | 3 counted |
| (b) mixed full + moderate; a 5° twitch | – | 4 counted; twitch = no attempt |
| (c) walk-past sweep, 160 cases (scratch script) | 11 phantom cases | 1 phantom case (see limits) |
| (c) passer then 3 reps, 3 cameras × 2 exercises | – | 0 phantoms, 3 counted |
| (d) drop-outs 0.2 / 1 / 3 s, 3 s at the top | – | 4 / 4 counted; PAUSED then 3; top cycle dropped, 0 "not counted" |
| (e) floor, wrists cut off | – | counted, every rep `rangeBased`, label on |
| (g) ±8° wobble 6 s, every camera | – | 0 attempts |

The #28/#29 tests stay green; three lock-out tests now run with `strictReturn: true` (the old rule), and the floor
"partial" test now expects the range rule.

## MediaPipe version (item 9)

`@mediapipe/tasks-vision` 1.4.0 (package.json ^1.4.0, lockfile 1.4.0), well past 0.10.9; wasm self-hosted at `/pose`.
Saved landmark files show real per-joint visibility (0.13–0.99), so the 0.6 / 0.4 hysteresis has real values to use.

## Deviations from the spec (on purpose)

- Glitch rule narrowed: a jump must hold for 2 frames and needs the shoulder midpoint or ≥ 3 joints (one elbow spike
  is absorbed by the median filter; resetting on it broke clean sets).
- `R_ref` is kept in progress units (converted with L), not raw torso lengths.
- Dips are judged by depth, not by range (the wrists are on the bars and usually in view).
- Extra identity guards: axis turn > 10°, size drift > 30% since the attempt started, sideways travel (pull-ups only).

## Known limits (honest)

- **Synthetic only.** No real recording of shallow reps or a walk-in has been run through this yet. Please save
  landmarks (`?debug=1` → Save landmarks) from the next real set.
- **Re-arm cost.** After someone walks past, the athlete must be steady ~0.7–1.5 s again before reps count; in the
  sweep (reps start ~1 s after the passer leaves) all 4 reps counted in 88 of 160 cases, against 139 on main (which
  also made the 11 phantoms).
- **One phantom left** in the sweep: dip, close camera, passer 0.3 m from the phone, half out of the picture, tracker
  sliding onto them over 0.6 s: their shoulders slide down like a dip and one rep is counted.
- The range label is checked in unit tests (`Live.rangeBased`); the browser screens below have no one exercising, so
  the label itself is not in a screenshot.

## Screens (`shallow-reps/`, Chromium fake camera, a face clip and an upper-body clip, no one exercising)

- `pullup-live-debug-390.jpg`, `dip-live-debug-390.jpg`: 390 px, `?debug=1` with the new keys (session IDLE, r_ref,
  count_at, return_mode generous, torso_L). No "not counted" from a clip with no exercise.
- `pullup-live-debug-landscape.jpg`: 844 × 390.

---

# Backlit / silhouette pull-ups: the gate says why (fix/backlit-gate-reasons)

**Report:** a phone on the floor with a bright window behind it, the user seen from the back as a silhouette. The
figure flickered, the tip said "Hang from the bar to start" for 30 s, and nothing was counted.

## Cause (reproduced synthetically)

The pull-up was run through a back camera with visibility forced to 0.35–0.65 and 15% of frames thrown about. Before
this fix, 0 reps were counted and the tip switched between "move the phone" and "Hang from the bar".

1. **Web filter.** `TRACK.SEEN = 0.5` dropped every joint of a silhouette (all of them under 0.5), so the referee got
   empty frames, which means "nobody".
2. **Core filter.** Joints were admitted only at 0.6, so shoulders and elbows were rarely admitted.
3. **Flicker.** The posture check flipped every frame, and each miss cleared the calibration window.
4. **Thrown wrists.** These tripped the "hands moved" check, so the gate never armed. It never said why either:
   the reason in the trace was "moving".

## What changed

- **One reason at a time.** The reason is the most common one over 1 s, so it does not flicker. In order:
  1. light (for `LIGHT.TIP_MS` = 4 s after the light turns bad, then the next reason, so a window that cannot be
     moved does not hide what else is wrong);
  2. "I can't see your shoulders and elbows well" when the joints are placed but faint, or the old
     "move the phone" when they are not placed at all;
  3. "Person is moving around";
  4. "Arms need to be up on the bar";
  5. "Hold still for a moment".

  In `?debug=1`: `gate_reason`, `gate_light`, `arm_vis`, `relaxed`, `drift_L`, `overhead`, `steady_ms`, `manual`.
  Every trace row in Save landmarks carries the same values.
- **Lighting check, every 500 ms.** It uses a 96 px grey copy of the frame and compares the person's box (from the
  landmarks) with a ring around it. Backlit = the bright part of the ring ≥ 0.55 and the person ≤ 0.4 × that. Dark =
  the frame mean < 0.15. The state turns on after 2 samples and off after 4. The numbers go into the landmarks file
  (`light[]`) and into debug (`light_person`, `light_bg`, `light_contrast`, `light_mean`, `light_state`).
- **Shadow lift** (gamma 0.55, contrast ×1.15) on the frame sent to MediaPipe only, never on the preview. It turns on
  by itself when the scene is backlit or dark. `?lift=1` forces it on and `?lift=0` forces it off. Debug shows `lift`.
- **Relaxed gate** when backlit, dark, or when arm visibility is low (median < 0.6 over 1 s):
  - arm joints are admitted at 0.4 and dropped at 0.3;
  - the arm hold is 1 s instead of 0.7 s;
  - the posture is decided by a vote over 0.6 s;
  - 3 missed posture frames are tolerated;
  - "hands moved" uses a wider median.

  **Never relaxed:** the drift (walking) check, the identity checks, tracking loss, and `MIN_REP_MS = 800`. On the
  web, the landmark filter keeps a silhouette's joints at 0.3 when the light is bad (or when visibility has been low
  for ~2 s). Below 0.25 a joint is still "nobody".
- **Manual arm.** The "I'm hanging, start counting" button appears after 5 s without arming. It only lets an unclear
  posture count as hanging (arms clearly down still blocks it). Stillness, drift, identity and tracking loss stay on, and a full rep is still needed to count.
- **View label:** front / side / **back**. A wide body with no face is "Back view". Counting does not depend on the
  view (tested with the left and right labels swapped).
- All thresholds are in `packages/core/referee/support/config.ts` (`TRACK.LOW_VIS…`, `TRACK.RELAX_…`, `LIGHT.*`).

## Tests (SYNTHETIC ONLY)

- `tests/backlit.test.ts` (22 tests):
  - backlit silhouette counts 4 of 4 for pull-ups and dips, from back, floor, front and side cameras;
  - good light still counts 4 of 4 and never relaxes;
  - each reason is correct, including the light tip shown once and then "arms";
  - manual arm: 0 before the press and 4 after it;
  - pressing manual while walking or with passers gives 0 attempts;
  - backlit with walking, wobble, getting on, or a passer gives 0 attempts;
  - left/right labels swapped still counts 4.
- `tests/light.test.ts` (9 tests): backlit, even light, dark, light clothes (not backlit), hysteresis, lift table.
- `apps/web/lib/pose/track.test.ts`: a silhouette at 0.35 is "nobody" in normal mode and a body in low-light mode.
- The earlier #28–#30 tests are unchanged and pass. The walk-in sweep is unchanged: 1 known phantom, and 88 of 160
  cases count all 4.

## Shadow lift: does it help? (honest)

Clips were made with ffmpeg from the upper-body fake-camera clip (`synthetic-backlit-frame.jpg`,
`synthetic-dark-frame.jpg`). The figure is a still portrait, not a pull-up, so 0 reps is expected. Each clip was run in
Chromium with the lift on and off, using the real MediaPipe model:

| clip | lift | frames with shoulders | shoulder vis (median) | elbow vis | shoulder-mid jitter, median / p95 (×1e-3) | light check |
|---|---|---|---|---|---|---|
| original | off | 99% | 0.998 | 0.626 | 29.0 / 58.8 | ok |
| original | on | 100% | 0.998 | 0.628 | 17.4 / 77.5 | ok |
| backlit | off | 100% | 0.994 | 0.589 | 27.6 / 88.7 | backlit 33/34 |
| backlit | on | 100% | 0.995 | 0.579 | 22.2 / 68.6 | backlit 33/34 |
| dark | off | 100% | 0.992 | 0.599 | 17.2 / 53.6 | dark 35/36 |
| dark | on | 100% | 0.994 | 0.610 | 23.6 / 60.2 | dark 34/35 |

**Result: no clear change.** MediaPipe already found this figure at ≥ 0.99 shoulder visibility, even darkened, so
there was nothing to rescue. Jitter moves both ways, and by about as much as between two runs of the same clip. The
lighting check itself works on real frames: backlit and dark are flagged, and the original clip is never flagged. The
lift is kept on automatically because it is cheap (one 256-entry table, ≤ 640 px). Whether it helps a real backlit
silhouette is **not proven**.

## Silhouette fallback via the segmentation mask: investigated, not built

The pose landmarker can output a person mask (`outputSegmentationMasks: true`), but it is off today. A fallback would
need:

1. the mask turned on, which adds a GPU→CPU readback of a ~256² float mask every frame (cost on low-end phones not
   measured);
2. new signal code: the height of the mask's top edge, or its bounding box, as a pull-up progress signal;
3. new identity and walking checks for that signal, since a mask has no joints to check drift with;
4. its own synthetic and real tests.

That is not small, and it would make a second counting path with weaker anti-cheat. It was left out on purpose. If
real backlit recordings still fail after this PR, it is the next thing to try.

## Known limits

- **Synthetic only.** No real backlit recording has been run yet. Please Save landmarks (`?debug=1`) from the next
  backlit set. The `light[]` block and the trace's `gateWhy` will show what happened.
- **Extreme flicker** (60% of frames thrown about by 0.25) still counts 0, even with the manual press, because the
  stillness check correctly refuses it.
- The web filter's thresholds (SEEN_LOW 0.3, LOW_MIN 0.25, LOW_ON 0.45) are passed from the core config. The ~2 s
  auto-low switch-on is only unit-tested.
- The lighting check measures the person's box from the landmarks. With no landmarks it falls back to the centre of
  the frame (`box: 'centre'` in the file).

## Screens (`backlit/`, Chromium fake camera, 390 px, `?debug=1`)

- `backlit-pullup-390-debug.jpg`: the darkened backlit clip. `light_state backlit`, `lift true`,
  `low_conf_mode true`, gate reason "Arms need to be up on the bar" (the light tip came first, for 4 s), and the
  "I'm hanging, start counting" button.
- `dark-pullup-390-debug.jpg`: the dim clip. `light_state dark`, reason "I can't see your shoulders and elbows well"
  (the figure is cropped at the elbows).

# Counting: missed reps and late start (#32)

Real users said: reps are missed and counting starts late, on every camera exercise. **Everything below is measured on
SYNTHETIC stick bodies** (`packages/core/referee/tests/rep-synth.ts`, `cycle-cam.ts`). It shows the rules do what they
should. It does not prove that real cameras behave like this. Please Save landmarks from real sets and run
`npm run replay` on them.

## Replay a saved set

```
npm run replay -- pr-landmarks-squat-2026-12-16T10-00-00-000Z.json [--exercise squat]
```

The command feeds the file through the same `createSession` the app uses: the same options, the light flags at the
same times, the "I'm hanging" presses, the warm-up from the 3-2-1 and live from "Go". It prints one line per attempt:
time, exercise, decision (counted / partial / not_counted / silent / dropped), excursion, threshold and the exact
reason. After that come the totals and the time from the first frame to the first armed frame.

Save landmarks now writes **format 2**, which adds a `session` block:
- `options`, `version` (REFEREE_VERSION) and `commit` (the build's commit, 'dev' locally);
- `warmFrom` and `liveFrom`;
- `events` (manual arm presses);
- the live `decisions`, `counted` and `attempts`.

The test `apps/web/lib/pose/replay.test.ts` checks that a saved file replays to the live session's counts and
decisions, on synthetic push-up, squat, lunge and pull-up sets with light changes and a manual press. A real Chromium
file (dip clip) replayed to the same decision ("too small (39%)", silent).

`?debug=1` shows `armed` and the last three motions that were not counted, each with its reason
(`counting/debug-decisions-390.png`).

## Before -> after (synthetic, `node --experimental-strip-types packages/core/referee/tests/counting-report.ts`)

There are 9 rep scenarios per exercise:
- clean;
- quick start;
- fast back-to-back;
- shallow but valid;
- soft top (arms or legs not fully straight);
- start at once;
- 15 fps phone;
- one glitch frame every 2nd rep;
- a 0.4 s dropout every 2nd rep.

The phantom scenarios are walking across, a wobble at the top, and getting into position. They should make 0
attempts.

| Exercise | counted before -> after (of 90) | missed before -> after | phantom attempts before -> after (walk, wobble, get in) | armed ms holding still, before -> after | armed ms quick start, before -> after |
|---|---|---|---|---|---|
| pushup | 82 -> 90 | 8 -> 0 | 0 -> 0 | 1000 -> 600 | 1700 -> 1300 |
| diamond_pushup | 82 -> 90 | 8 -> 0 | 0 -> 0 | 1000 -> 600 | 1700 -> 1300 |
| wide_pushup | 82 -> 90 | 8 -> 0 | 0 -> 0 | 1000 -> 600 | 1700 -> 1300 |
| knuckle_pushup | 82 -> 90 | 8 -> 0 | 0 -> 0 | 1000 -> 600 | 1700 -> 1300 |
| decline_pushup | 82 -> 90 | 8 -> 0 | 0 -> 0 | 1000 -> 600 | 1700 -> 1300 |
| incline_pushup | 76 -> 90 | 14 -> 0 | 0 -> 0 | 1000 -> 600 | 1967 -> 1567 |
| knee_pushup | 82 -> 90 | 8 -> 0 | 0 -> 0 | 1000 -> 600 | 1800 -> 1400 |
| squat | 73 -> 90 | 17 -> 0 | 0 -> 0 | 1000 -> 600 | 3967 -> 2100 |
| reverse_lunge | 81 -> 90 | 9 -> 0 | 0 -> 0 | 0 -> 0 | 0 -> 0 |

Pull-up and dip did not change: pull-up 10/10 after a 2.2 s settle, and 9/10 when the first pull starts 0.3 s after
getting on. The pull-up counter arms about 1.45 s after getting on.

## Rules that can skip a real rep (audit)

Changed:
- **Fixed lockout level.** A rep had to come back above a fixed angle. Now a rep ends when it comes back 70% of its
  OWN range (RETURN_FRAC) and turns down or stops (STALL_MS). Below full lockout it counts with the lockout tip
  (PARTIAL 'tip'; 'reject' = the old strict rule).
- **Waiting for the full top before the first rep.** Now it is accepted ARM_SLACK_DEG (10°) below the top.
- **One blurred frame = "Tracking jumped".** Now the jump has to hold JUMP_FRAMES (3) frames.
- **Position gate 1000 ms.** Now HOLD_MS is 600 ms. A rep that starts while the gate is still filling (in position,
  never out of it) counts when the gate arms during it: the retroactive first rep.
- **Squat minimum attempt time.** It was timed from passing the start angle; now it is timed from leaving the top.
- **The 3-2-1 was dead time.** The web now makes the session at the 3-2-1 (warm-up: gate and baselines, no reps), so
  counting is armed at "Go". Rep times still start at "Go" (the server clock).
- **No dead time after a rejected rep.** The next rep starts at the peak where the last one ended, not after a new
  full top.

Not changed (and why):
- **Depth "not deep enough" levels.** Existing tests need a 140° squat to stay "not deep enough". The 60-100% band is
  the existing "counted with a tip" band.
- **MIN_REP_MS 800**: hard rule. **MIN_RANGE_DEG 35**: it stops wobble phantoms.
- **Cheat checks**: they are already tips only (ENFORCE false).
- **out_of_frame / low_confidence 500 ms episodes**: that is the pause tier. Short gaps already hold the last value.
- **Pull-up/dip ARM_MS 700, CAL_MS 700, READY_MS 300.** Tried ARM_MS 500: a new walk-in phantom and 2 test failures.
  Tried CAL_MS 450 / READY_MS 150: 3 test failures (#28-#31 guarantees). Reverted.
- **Dip gate true while standing** (pre-existing): the dip counter waits for READY, so it is harmless.

Two existing tests changed on purpose, because the new rules contradict them:
- `squat.test.ts`, "squatting straight away": the first squat now counts (retroactive first rep).
- `support.test.ts`, "leaning between reps" [ENFORCE on]: the squat right after standing straight again now counts
  (no dead time). The lean rep itself is still not counted.

---

# Steadier skeleton, no sticking to objects, lunges counted (`feat/steady-skeleton`)

Real feedback: the skeleton shook, it sometimes stuck to a fridge or a table, and lunges were not counted.
**Everything below was tuned and tested on SYNTHETIC data and a Chromium fake camera. No real phone, no real lunge
recording.** All numbers live in `packages/core/referee/support/config.ts` (`STEADY`, `PERSON`, `LUNGE`).

## A. Steady skeleton (`support/steady.ts`)

The path per frame (web): model poses -> pick the person (`pickPose`) -> person lock -> **steady** -> referee and figure.
`track.ts` keeps its jump hold, joint-teleport hold and hidden-side fill, but its own smoothing is off
(`smooth: false`), so every joint is smoothed exactly once.

- **Median spike guard (3 frames)**: a value further than `SPIKE` (0.04 picture heights; world `WORLD_SPIKE` 0.12 m)
  from the median of the last 3 is replaced by that median; otherwise it passes as is. A plain median on every frame
  cost depth (18 misses in 96 jitter runs vs 2 without it), so it only cuts spikes.
- **1 Euro filter** per coordinate (picture x, y, z and world x, y, z), with real timestamps.
- **Visibility-aware**: a joint under `LOW_VIS` 0.6 gets a cutoff of `LOW_VIS_CUT` 0.5 (steadier); a dropped joint is
  held for up to `HOLD_MS` 300 ms, its visibility fading.
- **Bone check**: each limb bone (upper arm, forearm, thigh, shin) learns its length (world metres when present,
  else per torso); a frame where it is off by more than `BONE_TOL` 35% holds the far joint for that frame.
- **The honest stick figure stays**: only joints genuinely seen are drawn (held ones fade out as before).

### Filter settings: what was asked vs what was chosen (measured, synthetic)

| setting (fcmin / beta) | jitter left | depth kept | peak delay |
|---|---|---|---|
| 1.0 / 0.3 (spec start) | 29% | 92% | 133 ms late |
| 1.5 / 10 | 37% | 99% | small |
| **1.5 / 30 (chosen)** | a little more | 99%+; ~1° lost on 96° shallow push-ups (1.5-2° at beta 10) | small |

The spec start cut more jitter but lost 8% of the depth and moved the bottom of a rep 133 ms late, which costs reps.
World points: 1.5 / 6.

### Jitter test (a)

0.004 picture heights of extra jitter, push-up, knee push-up, squat, reverse lunge x clean10 / quickStart /
fastBackToBack, seeds 3 and 7: all counted like the clean run (test `(a)`). Wider sweep through the whole tracker
(108 runs): **2 failures**, squat with dropouts 9/10 and lunge "soft top" 9/10 (seed 7). Not hidden: they are there.

## B. Not sticking to objects (`support/person.ts`)

- **Plausibility score 0..1 per frame**: torso size, shoulders not wider than a torso allows, picture bone lengths
  (only without world points; a phone on the floor makes legs look long), knee bent backwards, world bone lengths
  and left/right symmetry. Under `MIN_SCORE` 0.5 for `BAD_FRAMES` 10 frames in a row = "not a person": nothing goes to
  the referee.
- **Person lock** once counting is armed: a pose jumping more than `JUMP` 0.9 torso lengths (or 1.5x in size) in one
  frame is not taken. Lost for `LOST_MS` 800 ms: **"I lost you, step back into view"**, nothing counted. Back near
  the locked place for `REACQUIRE_MS` 300 ms: locked again.
- **2 poses** (`PERSON.NUM_POSES`, `?poses=1` to compare): the fridge gets the second slot, not the only one;
  `pickPose` takes the one that fits the lock (or, before the lock, the more person-like one).
- **Re-detection**: every `REDETECT_MS` 2.5 s, and after `REDETECT_BAD_MS` 0.5 s of "not a person" / lost, the IMAGE-mode
  model searches the whole picture; its poses are extra candidates. If one of them wins *somewhere else* than the
  tracked pose, the VIDEO model is made again (its tracking box was on the object). The same body found again keeps
  the tracked pose (no needless re-tracking: Chromium went from 7 to 0 "moved").
- **One tip per set** after 2 lost / not-a-person episodes: "Keep objects like a fridge or table out of the picture,
  and make sure only you are in view" (shown 8 s).
- Debug (`?debug=1`): `num_poses`, `redetects (n moved)`, `lock`, `person_score`, `person_why`, `poses`, `picked`,
  `held` (joints held by the bone check or a gap).

### Cost of 2 poses (Chromium, SwiftShader software GPU: NOT a phone)

| `?poses=` | ms per frame (lite model, last 6 samples) |
|---|---|
| 1 | 160-250 |
| 2 | 380-540 |

About **2x** here. MediaPipe keeps running its person *detector* every frame until it has found `numPoses` bodies, so
with one person in view the detector never rests. On a phone GPU the absolute cost is far lower, but the extra share
is real: expect more battery use and more phones moving to the LITE model. **Not measured on a real phone.** To go
back: `PERSON.NUM_POSES: 1` (one line); re-detection and the lock still work with 1 pose.

### Found in Chromium and fixed

A real person's photo was called "not a person": MediaPipe world bones came out short (upper arm 0.17-0.20 m,
forearm 0.14-0.16 m, thigh 0.11-0.13 m). The low ends of `BONES_M` are now very loose; too long and left/right
mismatch remain. Regression test added with those measured lengths.

### Segmentation mask check (item 8): not built

Same findings as the backlit section above: turning the mask on adds a GPU->CPU readback of a ~256² float mask every
frame (on top of the 2-pose cost), and "the mask covers the skeleton" needs its own thresholds and real tests. Not
cheap and not proven reliable, so left out. The plausibility score + lock + re-detection do the job without it in
the synthetic tests.

## C. Lunges (`support/lunge.ts`, `exercises/reverse_lunge.ts`)

**Audit of the old counter (synthetic 3D camera):** side forward lunges gave 10 counted **plus 10 phantom attempts**
("Not locked out", "Go lower"); walking lunges 5/10 and 3/10; walking past the phone 1 phantom.

**New model:**
- **Hip drop along the body axis**: hip height above the lower ankle along the standing torso axis (3D world points),
  else picture height (side-on: lower ankle; facing: higher ankle, for perspective), else hips only (estimated).
  Standing height = the 80th percentile of recent heights (noise-proof). Angle = 180° standing -> 90° at
  `FULL_DROP` 50% of standing height; a dead zone `STANCE_DROP` 10% so the split stance itself is not a rep.
- **Knees**: front knee = the higher one (3D when present); read only when deep. Front knee > 135° = not deep enough
  in front; rear knee > 120° = tip.
- **Stride**: feet apart along the facing direction (3D), or side-on in 2D; under 0.35 of standing height = "Stride
  too short: step further (that looked like a squat)".
- **Return**: the hip comes back to standing height. **Each leg counts** (`leg` in the decision log).
- **Walking lunges**: the walking check of the standing gate is off for lunges (`travels`), the measure is from the
  feet so moving across the picture is not a rep.
- **Any view**: no "Turn sideways" banner for lunges (`anyView`); front view works.
- **Decision log** reasons: depth, front knee, stride too short, feet not in view (depth estimated), plus the existing
  tracking-lost / view reasons.

**Results (synthetic, `tests/steady-person.test.ts` `(d)`):** forward / reverse / walking / split x side / front / 45°
(10 cases), 3D points: **10/10 counted, 0 phantom, legs l r l r ...**. Walking past the phone (side, front, 45°): 0.

**2D-only limits (honest):** without world points, forward lunges at 45° 7/10, walking lunges from the front 8/10, split
squats from the front 7/10. The web always gets world points from MediaPipe, so this is the fallback only.

**Catalog:** `forward_lunge` and the new `walking_lunge` use the lunge referee (camera "basic", on-screen only: no
`dbId`, nothing saved to the server). `split_squat` too, with "Rear foot on the chair: not tested yet."

**Test generator change:** `tests/rep-synth.ts` `bodyOf('lunge')` now draws a real side-view lunge with a stride (the old
one was a squat-like dip). New 3D generator `tests/lunge-cam.ts`.

## Tests (SYNTHETIC only, `packages/core/referee/tests/steady-person.test.ts`)

(a) jitter, (b) an object pose as a second candidate (never picked), (c) the pose jumping onto an object mid-set (no
extra rep), (d) lunges as above, (e) person lost for 1 s (no phantom, nothing counted, "I lost you" shown), plus
re-detection timing, a real-person bone-length regression, and the facing banner. All earlier tests (#28-#32) green.
`MIN_REP_MS` 800 unchanged.

## Screens (`lunge-steady/`, Chromium fake camera, still photo of a person, 390 px)

- `390-reverse_lunge-guide-live.jpg`: the animated lunge guide ("Side view, whole body in frame, 2 m away" + front
  view works too).
- `390-reverse_lunge-live-debug-poses2.jpg` / `-poses1.jpg`: debug rows with 2 and 1 poses (lock, score, poses, held).

## Not tested / risks

- No real lunge video, no real fridge/table scene: the object cases are synthetic poses.
- 2-pose cost on real phones unknown (see table).
- Re-making the VIDEO model takes a moment; during it the old one keeps running (the lock guards counting).
- The "I lost you" message only shows after counting is armed (before that there is no lock).

---

# Pull-ups with the phone BEHIND you, low (floor, tilted up)

The user puts the phone on the floor behind them, pointing up at their back. From there the detector sees no face,
often labels the body as if it faced the camera (left and right swapped, sometimes flipping for a frame), the
wrists are at or above the top edge, and the hips may be hidden. Everything below is **SYNTHETIC**: stick bodies through
a pinhole camera (`packages/core/referee/tests/cycle-cam.ts`, `back-low.ts`). No real back-view video was available.

## What changed

- **Label lock** (`support/chirality.ts`, `SUPPORT.CHIRALITY`): each left/right pair is matched to where its two joints
  were last seen; when the swapped match is clearly nearer (under half the cost), the labels and world points are
  swapped back. Pairs whose joints sit on top of each other (side-on) are never swapped. Used by the pull-up / dip
  counter (all pairs) and by the body tracker before smoothing and drawing (upper body only: legs really cross when
  side-on, walking or lunging).
- **Back view = counted by range**: seen from behind the chin and bar cannot be judged, so every attempt is judged by
  the person's own range (rest baseline, R_ref, peak-relative commit, as for the wristless floor view). The chin reason
  is never given in the back view. Label: **"Counted by your range (back view, bar position estimated)"**. XP rules
  unchanged; `MIN_REP_MS` unchanged (800).
- **Arms must agree** (`SUPPORT.TRACK.ARM_AGREE`, range-based pull-ups only): when the elbows are seen, the arm signal
  must reach 30% of the attempt's shoulder travel. A phone that is moved shifts the whole body in the picture but the
  arms do not bend (measured: real full and half pulls 0.6+, phone moved 0.13). This removed the one phantom.
- **Signals** (all symmetric, none depends on a side's name): (a) shoulder midpoint along the axis, weight 1;
  (c) elbows against the shoulder line, weight 1 (progress = the smaller of a and c); (b) head = nose, else the **ear
  midpoint** when there is no face, used when the elbows are hidden; (d) shoulder-width change, **logged only, weight 0**
  (its sign depends on where the phone is).
- **View and pitch**: back = shoulders wide and no nose / eyes. Pitch = the hanging upper arm's 3D lean out of the
  picture plane (roll-invariant), or the phone's motion sensor when it gives one (portrait only, never asks iOS for
  permission). Low camera = pitch 15° or more (`SUPPORT.BACK.LOW_PITCH_DEG`). Shown as **"Back view, low camera"**;
  pitch is shown and logged, it never decides a rep. Measured on the synthetic cameras: 30°→31-33, 18°→19-21,
  38°→39-41, 40°→41-43; a phone held sideways no longer reads 90°.
- **READY**: unchanged rules (shoulders + elbows seen, still, arms up; no nose, hips or wrists needed) and the same
  "why not ready" reasons and "I'm hanging, start counting" button. Deviation from the request ("shoulders and (elbows
  or ears)"): the start still needs the elbows; ears alone never set a start, even with the button (a head and shoulders
  walking past look the same). The placement tip then says to show the elbows. Once started, the head (ears) keeps
  counting when the elbows leave the picture.
- **Guide**: pull-ups get a third animated picture, **"Behind you, low"** (the same figure through a low phone tilted
  up 30°), and a plan from above with the phone behind you. Text: phone on the floor 1.5-2 m behind you, tilted up so the
  hands on the bar, head and shoulders are in view; light in front of the camera or from above, not a window behind you;
  whole upper body in frame. A one-time tip shows when back + low is seen.
- **Stick figure**: seen from behind, the nose / eyes / ears are not drawn (no face on a back); hips are drawn only when
  genuinely seen (unchanged).
- **Debug / Save landmarks**: `view`, `pitch_deg`, `pitch_src` (sensor / body), `low_camera`, `head_sw`, `width_change`,
  `signals` (which signals and weights), `range_based`, `label_swaps`; trace rows add `pitch`, `pitchSrc`, `used`,
  `head`, `widthChange`, `swapped`; per-rep cues add `pitch` and `signals`; the file's session adds `sensorPitch`. Why
  a motion was not counted stays in the decision log (e.g. "arms did not bend (0.13 of the travel): picture moved").

## Before -> after (synthetic, `node --experimental-strip-types packages/core/referee/tests/back-low.ts`)

3 back cameras (guide 1.8 m 30°, wrists cut 1.6 m 18°, steep 2.0 m 38°) x 6 variants (clean, ALL labels swapped, labels
flicker 20% of frames, arm labels flicker, noisy, backlit) x 3 seeds. Wrists cut off or near the top, nose never seen.
The 4th camera (landscape) is left out of the totals: before, its generator setting cut the elbows off (fixed in the
generator); now it counts like the others.

| Case | Before: counted / missed / phantom | After: counted / missed / phantom |
| --- | --- | --- |
| 4 clean reps | 156 / 60 / 0 | 215 / 1 / 0 |
| 3 shallow back-to-back | 45 / 117 / 0 | 161 / 1 / 0 |
| walking about first, then 4 | 148 / 68 / 0 | 213 / 3 / 0 |
| walking in front (no reps) | 0 / 0 / 0 | 0 / 0 / 0 |
| someone walks between (no reps) | 0 / 0 / 0 | 0 / 0 / 0 |
| phone adjusted while hanging (no reps) | 0 / 0 / **1** | 0 / 0 / **0** |
| getting on and off (no reps) | 0 / 0 / 0 | 0 / 0 / 0 |
| tracking lost 0.2 s after rep 2 | 156 / 60 / 0 | 215 / 1 / 0 |
| tracking lost 1 s after rep 2 | 156 / 60 / 0 | 213 / 3 / 0 |

Causes found before the fix: (1) label flips made joints "jump" the shoulder width, so the body-scale glitch check and
the per-hand check reset the counter (flicker: 0 of 12); (2) with the wrists in view a back view was judged on "chin
over the bar", which it cannot see, so shallow reps failed; (3) a moved phone looked like shoulder travel.

Every remaining miss is in the flicker or backlit variants (the dimmed-arm runs miss at most 2 of 3 shallow reps in one
seed). `tests/pullup-back-low.test.ts` asserts: exact for clean / swapped / noisy, at most 1 miss for flicker, 2 for
backlit, 0 phantom and no attempt at all for the no-rep cases, never the chin reason, the back-view label, pitch within
5°, the sensor overriding the body estimate, the label lock, no face drawn from behind. Front / side / floor tests
unchanged and green; one old expectation changed on purpose: the chest-height back camera's 3/4 pull is now counted
by range (it used to say "chin over the bar", which a back view cannot see).

## Screens (`back-low/`, Chromium, 390 px)

- `guide-behind-you-low.jpg`: the new picture and text. `guide-dialog-390.jpg`: the "How to place the phone" dialog
  with all three pictures. `dips-guide-unchanged-390.jpg`: dips keep two pictures.
- `live-debug-390.jpg`: the fake camera (a face clip, NOT a back) with `?debug=1`: no page errors, Save landmarks has
  the new fields.

## Not tested / risks

- No real back-view video: the label lock, the ear signal and the pitch estimate are checked on synthetic bodies only.
  A real detector may flip labels in ways the generator does not imitate (e.g. a mirrored world z).
- The "Back view, low camera" label, the one-time tip and the no-face stick figure were not seen in a browser (the fake
  camera has no back-view clip); they are unit-tested in core and type-checked in the web app.
- The motion sensor is used only in portrait and only where no permission prompt is needed (not iOS Safari).
- Phone too close (1.2 m): a shoulder leaves the picture at the top of the pull and reps are missed (never invented);
  the guide says 1.5-2 m. A single-shoulder midpoint estimate was not built.

---

# Close / low phone (pull-ups, lunges), steadier skeleton, camera coach, count labels (REFEREE_VERSION 2026.12-counting-33)

User report: phones are kept close (0.5-1.5 m) and low. Pull-ups with the phone on the floor lose the shoulders,
elbows and head at the top; lunges with the phone in front lose the feet; the skeleton shook, vanished and stuck to the
fridge or table. **Every threshold is an UNTESTED starting value** in `packages/core/referee/support/config.ts`
(`TORSO_DROP`, `COACH`, `OVERLAY`, `PERSON`). **All counting results below are SYNTHETIC** (stick bodies through a
pinhole camera); no real close / low video was available.

## What changed

- **Drawn skeleton** (`support/overlay.ts`, web `lib/pose/overlayFrame.ts`, `stickDraw.ts`): its own 1 Euro filter
  (2 Hz, faster than counting) on the lock-checked landmarks; the counting filter never sees it and it never feeds
  counting. No pose: hold 0.4 s (moving on at its last speed, damped, at most 70 ms), then fade 0.5 s; a gap over
  300 ms restarts the filter at the new place. Unsure joints are drawn as dashed ghosts (never pure guesses, never legs
  in a close view). Times come from `requestVideoFrameCallback`'s capture time when sane; repeated / older times are
  skipped. One video-to-screen transform (`frame.ts videoToDisplay`, cover / contain, mirror once) with a 4-corner test
  in portrait / landscape, mirrored / not.
- **Lock layer** (`support/person.ts`): per-frame limits (hip jump 0.25 torso, size change 22 %, scaled by the frame
  gap), at least 5 of 12 core joints, a fresh full-picture detection after 6 rejections in a row; a box as wide at the
  hips as at the shoulders no longer scores as a person; `countPeople` ignores the model's duplicate poses.
- **Camera coach** (`support/coach.ts`, web `lib/referee/coachLine.ts`), pull-ups and lunges only: per-joint ok with
  hysteresis (admit 0.6, drop 0.4, 3 % inside the edge, seen 1 s / lost 0.5 s), groups, view mode, ONE ranked line
  (nobody > several people > a needed part cut at a named edge > too far > too dark > tilt), held 2 s, repeated at most
  every 8 s. After 10 s not ok: "Continue with approximate count" (pull-ups: starts counting like "I'm hanging"; lunges:
  just stops the nagging) and "Count by hand instead" (only while nothing is counted: stops the camera, focuses the
  existing hand log, which is saved on the phone only, no XP). After 5 s the "I'm hanging" button gets bigger. View
  label with 1 s hysteresis, "View: unsure" when the pose is poor. A spot card per exercise during setup.
- **Lunges without feet** (`support/torso-drop.ts`): torso-drop counter (hip and shoulder drop per torso length,
  perspective-corrected with the phone tilt), lunge vs squat from knee asymmetry, chosen automatically when the feet are
  seen less than 60 % of the dwell. The web now reads the tilt sensor for lunges too.
- **Count tier labels** (client only): "Counted by body position (approximate)" for range-based counts, "Verified
  count" otherwise. Nothing new is sent; the server and `finish_session` are unchanged.
- **Debug (`?debug=1`)**: library version, median / p95 model time, whether results carry visibility and presence,
  overlay state, coach mode / view / message; "Copy camera report" (zoom range, sets the minimum zoom if under 1 and
  measures whether the body got smaller, cameras with 8-character ids, asks for 4:3). Nothing in counting depends on it.
- **Replay**: uses the saved phone tilt for the whole set (the app passes it every frame).

## Synthetic results (counted / missed / phantom / double)

Pull-ups (`tests/pullup-close.test.ts`, 3 seeds each, noise 0.004):

| case | floor 1.2 m in front | low behind (wrists cut) | close upright 1 m | tier |
|---|---|---|---|---|
| 4 pull-ups, top cut off | 4/0/0/0 | 4/0/0/0 | 4/0/0/0 | approximate |
| 3 shallow (elbow 85°) | 3/0/0/0 | 3/0/0/0 | 0/3/0/0 (elbows seen: judged strictly, known limit) | approximate / verified |
| walking about 6 s | 0 attempts | 0 | 0 | - |
| phone knocked while hanging | 0 attempts | 0 | 0 | - |
| landmarks lost 0.3-0.5 s at top / bottom, 4 reps | 4/0/0/0 | 4/0/0/0 | 4/0/0/0 | approximate |
| silhouette (joints flicker 0.35-0.75), 4 reps | 2-3 counted, 0 phantom | 2-3, 0 | 0-2, 0 | approximate |

Lunges (`node --experimental-strip-types packages/core/referee/tests/lunge-close.ts`): 6/6, 0 phantom, 0 double at
low 0.9 m (with tilt sensor), low 1.3 m, hip 1.2 m, ankles masked, knees and ankles masked, 2D only, 15 fps with
timestamp jitter; shallow 3/3; 5 s pause at the bottom 3/3; 0 counted for squat, step back without bending, marching,
someone walking past.

## Screens (`close-low/`, Chromium fake camera, still photo, 390 px)

- `pullup-live-390.jpg`: one message line, the figure from the overlay, the manual start button.
- `pullup-debug-390.jpg`, `lunge-debug-390.jpg`: library 1.4.0, median / p95 ms, visibility and presence true, overlay
  live, coach mode / view. `pushup-no-coach-390.jpg`: other exercises have no coach.
- Chromium checks (27): spot card only for pull-ups / lunges, debug rows, camera report copied, a single person is not
  called "several", nothing finished on the server, no page errors. Earlier pull-up / dip / lunge checks still pass.

## Not built / not tested / risks

- **Silhouette / frame-differencing fallback for pull-ups: NOT built.** A dark silhouette misses reps (never invents).
- Pull-up source switch re-anchor marker, kip filter and nose-only counting were not added as new code; the existing
  range-based counter passes the listed cases. A real floor video may behave differently.
- Static object with a person's proportions: shape alone cannot tell it from a person standing still; only boxy shapes
  are rejected. Counting still needs the session's own arming.
- Forward lunges toward a close phone are rejected (body grows > 15 %). At 0.9 m with no tilt sensor (iOS Safari) the
  lunge counter waits for the standing check.
- Approximate counts are submitted like any counted rep (no bonus, no new field); the server decides XP as before.
- Zoom / 4:3 behaviour, `captureTime` and the overlay feel were not seen on a real phone. The fake camera has no zoom.
