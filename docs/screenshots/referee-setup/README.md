# Camera referee: setup screen (web)

Taken in headless Chromium with Playwright, at 390×844 (portrait) and 844×390 (landscape). Chromium's fake camera shows a photo of a person who is standing and facing the lens, so the checklist correctly says **not ready** (not side-on, low confidence).

| File | What it shows |
|---|---|
| `portrait-guide.jpg` | The push-up guide on the workout page before the camera starts. It shows a top-view diagram (phone on the floor, about 2 m away, you lying side-on, head to feet in the picture), the steps, and the **Rotate phone to landscape** hint, which only appears in portrait. |
| `landscape-guide.jpg` | The same guide in landscape: the diagram and steps sit side by side, with no rotate hint. |
| `portrait-checks.jpg`, `landscape-checks.jpg` | The live position checklist after Start: full body, side-on, distance, light, body clearly seen, phone steady. Passed items get a green tick, and failed items show a fix in plain words. Counting has not started ("Counting starts after the checks"). When every item passes, a 3-2-1 countdown runs, and only then does counting start. |
| `landscape-debug.jpg` | The hidden debug values (triple-tap the count, or open with `?debug=1`) and the small avatar panel (the **Avatar** button). |
| `mock-live-rejected-rep.jpg`, `mock-live-debug-avatar.jpg` | **MOCK.** The live counting screen, driven by synthetic push-up landmarks through a temporary test hook that was removed before commit. They are not from a real camera or person. They show the reason line for a rejected rep ("Rep 2 not counted: Not deep enough…") and a counted rep with the live angles. |

The synthetic set in the mock run was: good, shallow, sagging hips, floor-hugging with the elbows hidden at the bottom, good, good. The result was: counted, *Not deep enough*, *Hips sagging*, counted, counted, counted. That is 4 clean reps and 2 not counted.
