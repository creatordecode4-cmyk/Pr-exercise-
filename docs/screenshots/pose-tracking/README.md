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
