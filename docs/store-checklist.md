# Store release checklist

Nothing here has been submitted. Android (Google Play) first, then iOS.
Answers below are written from what the code does today; re-check them if a feature changes.

## 0. Before any store
- [ ] Final app name in `packages/core/brand.ts` (search the stores for clashes and trademarks), then `npm run icons -w mobile`.
- [ ] Lawyer review of the privacy policy (`packages/core/legal.ts`, marked STUB): real contact address, legal entity,
      backup retention, India DPDP Act 2023, GDPR if you accept EU users.
- [ ] **Age decision with the lawyer.** The app is 16+. India's DPDP Act treats everyone under 18 as a child (verifiable
      parental consent, no tracking or behavioural monitoring of children). A fitness app that tracks workouts for 16-17
      year olds may need parental consent there, or the gate should be 18+ in India. Decide before launch.
- [ ] Privacy policy hosted at a public URL: deploy `apps/web` (`/privacy/`).
- [ ] A support email and a simple support page.
- [ ] Production Supabase project: run all migrations, deploy `food-scan`, `delete-account`, `send-push`; set secrets;
      Realtime "Allow public access" OFF; pg_cron jobs from the README; daily backups on.
- [ ] Demo account for reviewers (see 4), with a friend and one finished battle so every screen has data.
- [ ] Test on at least 2 real Android phones (one low-end) and 1 iPhone: referee fps, live battle, push, delete account.

## 1. Build (Android first)
- [ ] `cd apps/mobile && npx eas-cli@latest init` (project id), then `eas credentials` (Android keystore + FCM key for push).
- [ ] EAS environment variables: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (public values only).
      Never set `EXPO_PUBLIC_POSE_REPLAY` in production.
- [ ] `npm run build:apk -w mobile` → install the APK on real phones and run the smoke test (sign up, onboarding,
      one set, a battle, food scan, notifications, delete account).
- [ ] `npm run build:android -w mobile` → AAB for the Play Console (internal testing track first).

## 2. Google Play listing
- [ ] App name (≤ 30 chars), short description (≤ 80), full description (≤ 4000). Say "estimates" for calories,
      never "exact"; no medical claims.
- [ ] Icon 512×512 (from `assets/icon.png`), feature graphic 1024×500, at least 2 phone screenshots.
- [ ] Category: Health & Fitness. Contact email. Privacy policy URL.
- [ ] Content rating questionnaire (IARC): no violence/sexual content; users interact (friends, battles) but cannot
      chat or share free text with each other.
- [ ] Target audience: 16+ (not "designed for children"; do not opt into Families).
- [ ] Health apps declaration: fitness tracking, not a medical device.
- [ ] **Data safety form** (data collected, all encrypted in transit, users can request deletion in-app):

| Data type | Collected | Shared | Purpose | Optional |
|---|---|---|---|---|
| Email address | yes | no | Account management | no |
| Name (display name), profile photo (Google sign-in) | yes | no | App functionality | yes |
| Health & fitness: fitness info (workouts, reps, form scores) | yes | no | App functionality | no |
| Health & fitness: health info (weight, height, age, sex) | yes | no | App functionality (plan, calorie estimate) | no |
| Photos (food photo, only when the user scans) | yes, processed | yes: Anthropic as service provider | App functionality | yes |
| App activity (in-app actions, anonymous) | yes | no | Analytics | yes (Settings) |
| Crash logs / diagnostics (anonymous) | yes | no | Analytics | yes (Settings) |
| Device IDs | push token only | no (Expo/Google deliver it) | App functionality | yes |
| Camera video | **no**: processed on the device only, never collected | – | – | – |

  Note for the form: "processed ephemerally" applies to food photos when "Keep photo" is off.

## 3. App Store listing (after Android)
- [ ] `NSCameraUsageDescription` is set from `app.config.ts`; photo library text from the image-picker plugin.
- [ ] Privacy nutrition labels: same table as above. "Data linked to you": contact info, health & fitness, user content
      (food photos when kept). "Data not linked to you": usage data, diagnostics. "Tracking": none.
- [ ] Age rating 12+ or higher per the questionnaire; app itself enforces 16+.
- [ ] Sign in with Apple: required by App Store rules when Google sign-in is offered. **Not built yet** (gap).
- [ ] In-app account deletion: done (Settings > Delete account).

## 4. Review notes (paste into both consoles)
> Demo account: `reviewer@<your-domain>` / `<password>` (already onboarded, has a friend "Demo Friend" and a finished battle).
> The camera counts reps on the device using pose detection; no video is recorded or uploaded. To try it, open
> Home > "Open AI referee", allow the camera, stand side-on 2 m away and do a few push-ups or squats.
> Food scan sends one photo to our server for a nutrition estimate (consent line on the screen); it is deleted unless
> "Keep photo" is on. Battles need a friend: the demo account already has one. Live battles need two phones.
> Account deletion: Settings (tap your avatar on Home) > Delete account and data.
> Notifications are optional and requested from Settings, not at first launch.

## 5. Security pass (Phase 9) — results
Checked:
- RLS is enabled on every `public` table (SQL test fails if a new table forgets it).
- Server-only tables (`notification_queue`, `app_events`, `event_quota`, `feedback`) have no client grants.
- No secrets in the repo or its git history (scan for Anthropic/JWT/AWS/Google keys and private key blocks: none).
  Only `.env.example` files are tracked; `.env*` is git-ignored.
- Every env var is documented (README table + each `.env.example`).
- Rate limits: food scan 3/min + 30/day (failed scans count); challenges 10/day (async and live share it);
  friend requests 20/day; feedback 5/day; analytics 200 events/user/day; one food-scan claim at a time per user.
- Deleting a user leaves no row pointing at them in any table (SQL test, generic over every foreign key).

Gaps (not fixed in this phase):
1. **No daily cap on workout sessions or meals.** A user can create many rows for themselves (XP is capped
   server-side, so no rank cheating, only storage). Revisit with a 200/day cap if abuse appears.
2. **Push token takeover:** `register_push_token` moves a token to whoever registers it last (needed for shared
   phones). Someone who knows another phone's token could send their own notifications there. Tokens are not
   exposed to other users, so risk is low.
3. **Sign in with Apple** missing (App Store will reject without it while Google sign-in exists).
4. **Edge function bundling:** `send-push` imports `packages/core/notifications.ts` from outside `supabase/functions`.
   If `supabase functions deploy` cannot bundle it, copy the file into `_shared/`.
5. **No rate limit on sign-up / sign-in** beyond Supabase Auth's built-in limits; turn on CAPTCHA in Auth settings
   before a public launch.
6. **Leaked password protection / MFA** are Supabase dashboard settings: turn on leaked-password check.
7. Anti-cheat flags are client-reported; the server re-checks battles but cannot prove a set was real (known).
