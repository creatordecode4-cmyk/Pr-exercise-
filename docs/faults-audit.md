# Faults audit: phone app + packages/core

Read-only audit of `main` at `fe537c7` (December 2026). **No code was changed.**

## How this was checked

- I read the code of every phone screen in `apps/mobile/src/app`: welcome, sign-up, onboarding, home, journey, train, battle (Arena), referee camera, set summary, arena result, battle result, tap match, food, food scan, friends and settings.
- I also read the parts of `packages/core` these screens use: bot, match, practice, plan levels, food, referee session and engine.
- I did **not** test on a real phone for this audit. Rows marked *(code reading)* are inferred from the code. Check those on a device before fixing them.
- Rows are ranked by **how much each one hurts a first-time user**: first the faults that stop them or mislead them, then the confusing parts, then polish.
- **Size:** S = under half a day, M = 1–2 days, L = several days or a design decision.

Items already fixed in open PRs (#46, #47) are listed at the end and are not repeated in the table.

## Ranked table

| # | Where | What is wrong | Suggested fix | Size |
|---|---|---|---|---|
| 1 | Train tab (`core/practice.ts` `TRAIN_NOTE`, `train.tsx` finish view and bottom link) | It says "Ranked camera matches are in Battle" and "Want a ranked match with the camera referee? Go to Battle". But every Arena match today is a practice match against a BOT, with **no rank and no XP**. A new user is sent to Battle for a ranked match that doesn't exist. | Change the text to "Camera practice vs a BOT is in Battle". Bring back "ranked" only when real matchmaking ships. | S |
| 2 | Arena (`battle.tsx`, `lib/arena.ts` `findOpponent`) | The screen says "Start 1v1 Battle" and then "Finding opponent..." with a spinner. `findOpponent` only waits a fixed time and always returns the bot. The small print does say "vs a BOT", but the big words suggest a real person. That can feel like a trick once the user notices. | Rename the button to "Practice vs BOT". Change the spinner text to "Getting your BOT ready…" or remove the fake wait. Keep "1v1 Battle" for friend challenges. | S |
| 3 | Home, Journey, Train (three plans) | There are two separate training plans. **Journey** is a server-side stage plan using the camera, with XP. **Train** is a local level plan (Beginner/Intermediate/Advanced) where you count your own reps. They don't share progress, streaks or level. A first-time user sees "Next up today" on Home, "Day 1 of 3" on Train and a different streak on each, and can't tell which one is "my plan". | Decide on one main plan (product decision). Until then, label them clearly: Home and Journey = "Camera plan"; Train = "Quick workout without camera". Show one streak. | L |
| 4 | Train level vs onboarding level (`train.tsx`, `lib/practice.ts`, `core/plan/levels.ts`) | Onboarding asks "Your level", but Train and the BOT ignore that answer. They start everyone at `INITIAL_PLAN` = Beginner. An advanced user who picked "Advanced" gets beginner sets and an easier BOT. | On first Train load, if there is no saved level state, seed it from the profile's onboarding level. | S |
| 5 | Sign-up (`sign-up.tsx`) | There is no "Forgot password" link. A user who forgets their password is stuck: they can't sign in or reset it from the app. | Add "Forgot password?" in sign-in mode, using `supabase.auth.resetPasswordForEmail` and an honest "Check your inbox" message. | M |
| 6 | Sign-up after email sign-up | After "Check your inbox to confirm your email, then sign in." the screen stays in **Create account** mode. When the user comes back and taps the button again, they try to create the account a second time. | After the success message, switch the mode to sign-in and keep the email filled in. | S |
| 7 | Sign-up, sign-in, many screens (raw errors) | Errors are shown as the raw server or JS message (`e.message`): sign-up/sign-in, friends, journey, food delete, battle start. Supabase messages such as "Invalid login credentials" or Postgres text are not friendly, and some are technical. Settings already has `friendlyError` in core. | Send every catch through `friendlyError()` and keep the raw text only in telemetry. | M |
| 8 | Sign-up (backend missing) | "Backend not configured. Copy apps/mobile/.env.example to apps/mobile/.env…" is a developer message. It is shown to anyone running a build without env. | Show it only under `__DEV__`. In release builds, show "Can't reach the server right now. Try again later." | S |
| 9 | Referee camera, top bar (`referee/[exercise].tsx` line ~311) | "Beta: thresholds not tuned yet" is shown to users on untuned exercises. "Thresholds" is developer language and makes the user doubt every count. | Use "Beta: counting may be less exact for this exercise". | S |
| 10 | Battle result for plank (`battle-result/[id].tsx` `Side`, share text) | A plank battle shows "Valid reps", "Depth NN°" and shares "(x–y valid reps)". Plank is a hold measured in seconds and has no depth. | When the exercise is a hold, show seconds held (`formatSeconds`) and hide depth. Fix the share text too. | S |
| 11 | Onboarding (`onboarding.tsx`) | It is one long form: goal, level, sex, pace, equipment, weight, height and age. Goal and level have no default, and errors only appear after "Build my plan", sometimes off-screen at the top. | Pre-select sensible defaults, or scroll to the first error. Later, split it into 2–3 short steps. | M |
| 12 | Welcome (`index.tsx`) | The chips "Form 94%", "+120 XP" and "12-day streak" are decoration, but they look like real stats. A brand-new user may think it is someone else's account or that data already exists. | Label them as an example ("Example") or replace them with icons that have no numbers. | S |
| 13 | Welcome copy | "Scan any plate, from dal to dumplings" overpromises. Food scan is an estimate, and the manual search list is small ("Not in our small list yet"). | Use "Snap a meal for a quick calorie estimate". | S |
| 14 | Sign-up (Google in sign-in mode) | In sign-in mode, Google sign-in skips the age checkbox. Onboarding and the database still check age, so it is safe, but a new user who picks "Sign in with Google" by mistake is asked their age later with no explanation. | Ask for the age tick for Google in both modes, or explain at onboarding why age is asked. | S |
| 15 | Food search (`food-scan.tsx`) | When a food is not in the list, the only advice is "Pick the closest match and edit its name and weight". There is no "add custom item (name + kcal)". First-time users from other cuisines hit this quickly. | Add a "Custom item" row with a name and kcal (protein/carbs/fat optional). | M |
| 16 | Food scan, consent | The button "Agree and take photo" both gives consent and opens the camera. If the camera is then cancelled, consent is still stored. That is fine legally, but users may not notice they agreed. The full consent text is long and sits above the buttons. | Keep it, and add a small "You can withdraw this in Settings" line. A Settings toggle for food consent does not exist yet; add one. | M |
| 17 | Settings, feedback (`settings.tsx`) | Tapping "Send feedback" with an empty box does nothing and shows no message. There is no busy state, so a double tap can send twice. | Disable the button when the text is empty and while sending, and show "Sending…". | S |
| 18 | Settings, delete account | "Delete forever" only fades until DELETE is typed. Tapping it early does nothing and gives no hint. | Disable it properly (accessibility state too), or show "Type DELETE first". | S |
| 19 | Settings, notifications | "Turn on notifications on this phone" is always shown, even when notifications are already on. The switches below appear before permission is given, so a user can switch things "on" that will never arrive. | Read the permission state. Show "Notifications are on" or the button, and disable the switches until permission is granted. | M |
| 20 | Arena result (`arena-result.tsx`) | "Play again" goes back to the Arena start screen, not straight into a new match with the same exercise. That is one more tap and feels like being sent back. | Rename it "Back to the Arena", or start a new match with the same exercise. | S |
| 21 | Referee, practice auto-start | In a BOT practice match, a 3-second countdown starts **by itself** once all camera checks pass. A first-time user still adjusting the phone may be surprised. It can be cancelled, but only during those 3 s. | Add one line before it: "Starts by itself when the camera sees you". *(code reading)* | S |
| 22 | Home, loading state (`home.tsx`) | While loading, the labels are blank (`' '`) and the rank card says "Loading your rank…". On a slow network the screen looks half empty for a while. | Use skeleton placeholders of the same size, with one "Loading…" line. | S |
| 23 | Journey (`journey.tsx`) | The button reads "Train anyway" or "All done this week" while `nextTask` is missing. If you tap "All done this week", nothing happens and no reason is given. "Train anyway" does not say which exercise it opens. | Disable the done state visibly, and name the exercise on "Train anyway". | S |
| 24 | Journey, pace chips | Changing pace starts a save at once, with no confirm and no undo. It also changes the calorie target ("Changes the rest of this week and your calorie target"). | Show a confirm line, or an "Undo" for 5 s. | S |
| 25 | Food list delete | Two taps to delete works, but "Delete?" stays armed forever if you tap elsewhere. A later tap can delete by surprise. | Disarm after 4 s, or when another row is touched. | S |
| 26 | Set summary (`set-summary.tsx`) | "Not counted" shows how many reps failed, but not the most common reason at the top. You must scroll the list. For a hold it says "Not counted" without a unit. | Add a one-line top reason ("Most missed: hips sagging"), and say "blocks" or "seconds" for holds. | S |
| 27 | Friends (`friends.tsx`) | The username check (`3–20 letters, numbers or _`) runs only after you press send. The "@…" placeholder shows while loading, and "Share invite link" does nothing until the username has loaded. | Disable Share until loaded, and validate as the user types. | S |
| 28 | Tap match (`tap-match.tsx`) | It is offered only from the camera error screen. Someone without camera permission never finds it from the Arena. The plank "Start/Stop timer" can be left running if the user forgets. | Add "Play without camera" as a small link on the Arena. Auto-stop the plank timer at time up (already capped; make it visible). | S |
| 29 | Solo set upload retry (`lib/sets.ts`, `set-summary.tsx`) | When a solo set fails to upload, it is kept on the phone (`pr.pendingSets.v1`), but `retry()` is only called from the Retry buttons on Set summary and Battle result. If the user taps Done and leaves, nothing retries the upload later, so that set's XP never arrives, and no message says so. | Call `retry()` once on app start or on sign-in when pending sets exist, and show a small "1 set waiting to upload" note on Home. | S |
| 30 | Battle result, live | "Waiting for X's set to reach the server… (or marks a player who left after 60 s)" is long and technical. | Use "Waiting for X to finish. Up to 60 s." | S |
| 31 | Settings, quiet hours | Only three fixed windows. The comment already says "Revisit". | Add a time picker later. | M |
| 32 | Referee, DEV text | "DEV recording", "● Recording landmarks (dev)" and the fps readout are only under `__DEV__` or the record toggle. They are fine in release builds, but should be checked in the preview APK. | Confirm none of them shows in the preview build. *(code reading)* | S |

## Already being fixed in open PRs (not in the table)

- **#46**:
  - Knee push-ups counted as full push-ups.
  - Push-ups counted when the user faces the camera.
  - Missing ankles void every rep instead of giving an approximate count.
- **#47**:
  - BOT too easy and not linked to your best.
  - No race view during a BOT match.
  - "Practice match: it ends when the time is up" stayed on screen the whole match.
  - No final countdown.

## Not checked in this audit

- Real-device behaviour: camera permission flows on Android/iOS, the hardware back button during a live match, low-end phone speed, and dark/light theme contrast on each screen.
- The web app (`apps/web`) and the server side (`supabase/`). The server checks were out of scope and are unchanged.
- Accessibility with a real screen reader. Labels exist in the code, but I did not test them with TalkBack or VoiceOver.

## Suggested order

1. Quick text fixes, all size S: #1, #2, #8, #9, #12, #13. One small PR fixes most of the "this app is lying to me" feeling.
2. Small logic fixes: #4 (level seed), #6 (sign-in after confirm), #10 (plank result), #17 and #18 (settings buttons), #29 (auto-retry stuck uploads).
3. Account rescue: #5 (forgot password) and #7 (friendly errors).
4. Product decision: #3 (one plan or clearly two).
