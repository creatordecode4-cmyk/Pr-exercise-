# Android test builds: plan (no build yet)

Goal: put `apps/mobile` on real Android phones (yours plus 5–10 friends) so battles, the camera referee
and food scan can be tested where they really run.

**Why not Expo Go:** the camera referee uses `react-native-pose-detection`, a native module, and Expo Go
can't load native modules that aren't bundled in it. So we need our own build: an **APK** (an Android install file).

**Status of facts in this doc:**
- Commands and flags were checked against `eas-cli` **28.3.1** (`--help` output, December 2026).
- Free-plan numbers marked **(verify)** come from memory. `expo.dev` and `docs.expo.dev` are blocked from
  this session, so I couldn't read the current pricing page. Check https://expo.dev/pricing before we rely on them.

---

## 0. What already exists in the repo (reused, not rewritten)

| Piece | Where | What it does |
|---|---|---|
| Build profiles | `apps/mobile/eas.json` | `development` (dev client, internal), `preview` (internal **APK**, EAS env "preview"), `production` (AAB for Play) |
| Scripts | `apps/mobile/package.json` | `build:apk` = `eas build --profile preview --platform android` |
| Supabase env | `src/lib/supabase.ts`, `.env.example` | reads `EXPO_PUBLIC_SUPABASE_URL` + `EXPO_PUBLIC_SUPABASE_ANON_KEY`; if they are missing, the app shows "backend not configured" instead of crashing |
| Project id | `app.config.ts` | `extra.eas.projectId` comes from `EAS_PROJECT_ID` or app.json. Push needs it (`src/lib/push.ts` says so to the user if missing) |
| Permissions | `app.config.ts` | CAMERA, POST_NOTIFICATIONS, VIBRATE. Blocked: RECORD_AUDIO and old storage permissions |
| Google sign-in | `src/lib/auth.tsx` | Supabase OAuth in an in-app browser, redirect `prexercise://auth-callback` (scheme from app.json) |
| Store checklist | `docs/store-checklist.md` | Play Store steps (later, not this plan) |

The code is mostly ready. What's missing is **accounts, settings and one small config PR** (see 3).

---

## 1. What YOU must create or do (I can't, and shouldn't)

| # | Task | Where | Secret? |
|---|---|---|---|
| 1 | **Expo account** (free) | expo.dev → Sign up | – |
| 2 | **Expo access token** (only if I run the builds from this cloud session; see 1a) | expo.dev → Account settings → Access tokens → Create | **YES, secret** |
| 3 | **EAS env vars** for "preview": Supabase URL + anon key (I can run the command once the token works) | expo.dev → project → Environment variables | No: public by design, protected by RLS. **Never** the service_role / `sb_secret_` key |
| 4 | **Supabase redirect URL**: add `prexercise://auth-callback` | Supabase dashboard → Authentication → URL Configuration → Redirect URLs | No |
| 5 | **Production Supabase ready** (still blocked: the connector is on the wrong account): migrations, Google provider on, functions `food-scan`, `delete-account`, `send-push` deployed, `ANTHROPIC_API_KEY` secret | Supabase dashboard | Function secrets: yes, set by you only |
| 6 | **Firebase project for push** (optional for the first round; see 4): download `google-services.json` and create an FCM V1 service-account key | console.firebase.google.com | The service-account JSON is **secret**: upload it straight to EAS credentials, never git or chat |
| 7 | **Install the APK** on your phone and send the link to friends | – | – |

No Google file is needed for **Google sign-in**: it runs through Supabase in a browser, not the native Google SDK.
`google-services.json` is needed **only for push notifications**.

### 1a. The Expo token: how to give it to this session safely

Two options. Pick one:

**Option A: you run the builds yourself** (simplest, no token in the cloud). On your laptop:
`npx eas-cli@latest login`, then the commands in section 3. Nothing is stored anywhere except your laptop.

**Option B: I run them from this cloud session.** Two settings are needed, and you change both yourself:
1. **Network:** this session can't reach Expo right now (`expo.dev` / `api.expo.dev` do not resolve here).
   In the session's environment settings, allow the exact hosts `api.expo.dev` and `expo.dev`.
   When the build phase starts I'll propose this through the normal approval card. You approve or decline it there.
2. **Token:** open the cloud environment menu in the session title bar → **Edit** → **Network secrets**
   (called "API credentials" in older apps) → add a secret for host `api.expo.dev`, header `Authorization`,
   prefix `Bearer`, value = your Expo token. At build time I'll also send a secure form (a card, not chat) that does the same thing.
   The proxy adds the token to requests; I never see the value.
   - Fallback if the app has no Network secrets section: add an environment variable named `EXPO_TOKEN` in the same
     Edit screen. A new session picks it up. Commands in the session can read that variable, so Option A is safer.
   - **(verify)** that eas-cli accepts the header injected by the proxy. If it insists on a local `EXPO_TOKEN`, I set a
     dummy value and the proxy replaces it.

**Never paste the token in chat, in git, or in any `EXPO_PUBLIC_` variable.** Revoke it on expo.dev when testing ends.

---

## 2. Cost and limits (free route)

| Item | Free? | Limits |
|---|---|---|
| EAS Build, Free plan | yes | about **15 Android builds/month**, low-priority queue (can wait 10–60+ min at busy times), shorter build timeout **(verify all three)** |
| Internal distribution (APK link) | yes | anyone with the link can download; Android needs no device registration |
| EAS Update (over-the-air JS updates) | yes | about **1,000 monthly active users** on Free **(verify)**; not installed yet (see 6) |
| Firebase Cloud Messaging | yes | no practical limit for us |
| Expo push service | yes | rate limits far above 10 testers |
| Google Play internal testing (optional, later) | **$25 once** | up to 100 testers, updates come through the Play Store |

Free routes if the build quota runs out:
- `eas build --local` on a laptop with the Android SDK and Java (no quota, but slow to set up).
- `npx expo run:android --variant release` (same: needs the Android SDK).

**Budget for this test round:** ₹0. Plan ~4–6 builds (first build, 2–3 fix rounds, push setup).

---

## 3. Exact commands I will run (after you say go)

Run from `apps/mobile`. `npx eas-cli@latest` per `AGENTS.md`.

```bash
cd apps/mobile

# 1. Link the project (once). Writes extra.eas.projectId (a public id, not a secret).
npx eas-cli@latest init
#    app.config.ts is dynamic, so if init can't write app.json it prints the id: I put it in app.json
#    in a tiny PR (one line). Committing the id is safe; it's in every built app anyway.

# 2. Public Supabase values for the "preview" environment (eas.json preview -> environment "preview").
#    Values come from Supabase > Project Settings > API. ANON key only.
npx eas-cli@latest env:set preview --name EXPO_PUBLIC_SUPABASE_URL      --value https://<ref>.supabase.co --visibility plaintext --non-interactive
npx eas-cli@latest env:set preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <anon-key>                --visibility plaintext --non-interactive
npx eas-cli@latest env:list preview      # check: exactly these two, no service key

# 3. Build the test APK (first build: EAS asks to generate an Android keystore; say yes, EAS stores it).
npx eas-cli@latest build --profile preview --platform android --message "test round 1"
#    = npm run build:apk -w mobile

# 4. Watch it / get the link
npx eas-cli@latest build:list --platform android --limit 3
```

`EXPO_PUBLIC_` values are **baked into the APK at build time**. If the URL or key is wrong, you rebuild (an over-the-air update can fix it later, once installed; see 6).

**Signing key:** EAS makes and keeps the keystore. Every later APK must use the **same key**, or Android refuses to
install it over the old one. Never commit it. `eas credentials` can download a backup for you.

Optional dev build for you only (hot reload from my laptop or Metro, not for friends):
`npx eas-cli@latest build --profile development --platform android`.

---

## 4. Push notifications (separate step, can come after round 1)

Push needs three things: the EAS project id (step 1 above), FCM credentials, and the `send-push` function deployed.
1. You: Firebase project → add an Android app with package **`com.prexercise.app`** → download `google-services.json`.
2. You: Firebase → Project settings → Service accounts → generate a private key (JSON). Upload it with
   `npx eas-cli@latest credentials` → Android → preview build → Push notifications: FCM V1 → upload.
   Run that on your laptop, so the secret file never touches this session or git.
3. Me (small PR, asks first): point `android.googleServicesFile` in `app.config.ts` at a file that EAS provides at build
   time (EAS env var with `--type file`, so the JSON is not in git).
4. Rebuild the APK.

Until then, Settings → notifications shows an honest message instead of failing silently.

---

## 5. Installing the APK

**Your phone**
1. Open the build link from the EAS page (or scan its QR code) on the phone, then tap **Install**.
2. Android asks to allow "Install unknown apps" for your browser: allow it once.
3. If Play Protect warns about an unknown developer: "More details" → "Install anyway". This is normal for a sideloaded test app.
4. Needs Android **7.0+** (minSdk 24) and arm64. Almost every phone since 2017 qualifies.

**5–10 friends**
- Send the same build link (WhatsApp is fine). Anyone with the link can install, so **don't post it publicly**.
- Each friend signs in with their own Google account. Nobody shares accounts; RLS keeps each person's data private.
- Send a 3-line message: what to test (the checklist below), how to report (screenshot + phone model), and that this is a test app.
- If you want an easier route later: Google Play **internal testing** ($25 once). Friends get updates from the Play Store.

---

## 6. How updates reach testers

| Change | How it reaches phones | Friend action |
|---|---|---|
| Native change (new module, permission, app.json/plugins, icon) | new APK build | open the new link and install **over** the old app (same key, data stays) |
| JS-only change (screens, logic, copy) | **today: also a new APK**, because `expo-updates` isn't installed | same as above |
| JS-only change **after** adding EAS Update | `npx eas-cli@latest update --channel preview -m "fix"` | restart the app (twice at most) |

Proposal (separate small PR, needs your OK because it changes native config): `npx expo install expo-updates`,
`eas update:configure`, a `channel: "preview"` on the preview profile, and `runtimeVersion` policy `appVersion`.
After that, most fixes reach friends in minutes without a new install and without spending build quota.

---

## 7. What could break (and what we do about it)

| Risk | Symptom | Prevention / fix |
|---|---|---|
| Supabase env missing in the build | "Backend not configured" on launch | `env:list preview` before building; the check is built into the app, so it can't fail silently |
| Wrong key in the build | – (security) | Only the anon key. The service_role key never goes in EAS env, eas.json or app code |
| Production Supabase not set up (**current blocker**) | sign-in works but saving, battles and food scan fail | fix the connector account / run migrations and deploy functions **before** round 1 |
| Google sign-in redirect | browser opens, then "invalid redirect" or stuck | add `prexercise://auth-callback` in Supabase Redirect URLs; Google provider enabled in production |
| Camera permission denied | referee shows the permission screen | it asks only after Start; if denied forever, the user turns it on in phone settings. Test that path |
| Pose model "full" slow on low-end phones | low fps, missed reps | test on one cheap phone; if fps is under ~15, consider the "lite" model (native rebuild). One APK holds one model, so the app cannot switch per phone: build `preview-lite`, do the same sets on the same phone with both APKs, and compare the "Wrong count?" reports (fps, model, reps) before shipping lite |
| Photo picker on Android 10–12 | can't choose a gallery photo (storage permissions are blocked on purpose) | test one older phone; the camera path still works |
| Push | "Push is not set up in this build" | expected until section 4 is done |
| Food scan | error after a photo | needs `food-scan` deployed plus the `ANTHROPIC_API_KEY` secret, set by you; the daily limit applies |
| Battles | opponent never appears | needs Realtime on production plus both phones online; test on two phones on different networks |
| Install over the old app fails | "App not installed" | the signing key changed; always build with the EAS-managed key |
| Build quota | builds queue or are refused | batch fixes, use EAS Update once added, or `eas build --local` |

---

## 8. 10-point phone test checklist

Use one cheap and one recent phone. Note the phone model and Android version for every bug.

1. [ ] **Install:** the APK installs from the link; the icon and name are right; opens with no crash; no "backend not configured".
2. [ ] **Google sign-in:** the browser opens, you pick an account, come back to the app signed in; close and reopen the app, still signed in.
3. [ ] **Onboarding:** the 16+ age gate works (an under-16 date is refused); goals and details save; a second launch skips onboarding.
4. [ ] **Camera permission:** the prompt appears only after tapping Start; "Deny" shows a clear message and a way to retry.
5. [ ] **Camera referee:** one set of push-ups or squats: reps counted within ±1 of your own count; form messages make sense; the fps is OK on the cheap phone.
6. [ ] **Session saved:** after Finish, the set shows in history and the dashboard (the server saved it, no fake success).
7. [ ] **1v1 battle:** phone A challenges phone B (two different accounts and networks); both do the set; the **server** decides the winner and both phones show the same result.
8. [ ] **Food scan:** take a photo of a real Indian meal; you get estimates (labelled as estimates), can edit them, log the meal, and it appears in today's total. Check the over-limit message too.
9. [ ] **Push** (after section 4): turn notifications on in Settings; a battle challenge arrives as a notification, and tapping it opens that battle.
10. [ ] **Edge cases plus delete account:** turn on airplane mode mid-session (the app explains instead of crashing); log out and back in; Settings → Delete account removes the account (sign in again = a fresh start).

---

## 9. Order of work after this PR

1. You: Expo account, Supabase redirect URL, fix the production Supabase connector (items 1, 4, 5).
2. Choose Option A (you build) or Option B (I build, after the network plus token setup in 1a).
3. Tiny PR: commit the EAS project id. Then build round 1 (no push) and install on 2 phones.
4. Then friends; then push (section 4) and EAS Update (section 6) as small separate PRs.
