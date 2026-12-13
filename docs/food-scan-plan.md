# Food photo → calories and macros: plan (Phase 6)

Status: **planning only.** No code, tables, migrations or prompts change in this PR.

## What already exists (we reuse it, no new path)

| Piece | Where | What it does today |
| --- | --- | --- |
| Edge Function `food-scan` | `supabase/functions/food-scan/index.ts` | Steps, in order: (1) verify the user's sign-in; (2) check size and real image type; (3) **claim a scan slot**; (4) only then call the vision model; (5) validate the JSON, retry once if it's broken; (6) return items. It stores the photo only when the user turned on "Keep photo". |
| Scan rules, prompt, validation | `supabase/functions/_shared/food.ts` (tested) | Indian portion guide in the prompt (katori, roti, ghee, biryani plate…); sanity limits (e.g. macros can't exceed calories) |
| `claim_food_scan` | `supabase/migrations/20261215000000_food.sql` | **3 a minute, 30 a day per user**, counted on the server; failed scans count too. Only the function (service role) can call it. |
| `food_scans` table | same migration | One row per scan: status, the model's result, `meal_id` once logged. The app can only read its own rows; it can't fake or delete scans. |
| `log_meal()` | same migration | Saves the (edited) items as one meal and links the scan |
| Private bucket `food-photos` | same migration | Path `<user id>/<scan id>.jpg`. The owner can read and delete; only the function can write. Delete-account removes them. |
| Phone flow | `apps/mobile/src/app/food-scan.tsx`, `lib/food.ts` | Consent first, resize to 1024 px JPEG, scan, then edit items (portion steps of ¼, rename, delete, add from list), then save. Manual add if the scan fails. |
| Local food list | `packages/core/food.ts` `FOODS` | 39 common foods (roti, dal, rajma, chole, biryani, idli, dosa, poha, chai…) for manual add and fixes |

The web app has no photo scan yet (Phase 3b was manual "Log a meal" only). The web scan screen is the next PR.

## 1. Model, cost per scan, cutting cost

### Model

**Claude, called only from the `food-scan` Edge Function** (already wired). The key lives only in Supabase secrets. Reasons:

- one vision call returns the item list, grams, macros and a confidence, in a fixed JSON schema;
- it handles mixed Indian plates by name ("dal tadka", "aloo gobi", "jeera rice") when given the portion guide;
- it has a built-in fallback when a request is declined.

Today the code uses **Claude Opus 5.5 at `low` effort**. I'm keeping that until a test says a cheaper model is as accurate on Indian meals (see "Cheaper model first" below). Choosing a cheaper model trades accuracy for money, so that call is yours, made with numbers.

### Cost per scan (estimate; measure before budgeting)

- **Image:** the phone resizes to 1024×768. Claude counts ⌈1024/28⌉ × ⌈768/28⌉ = **1,036 image tokens**.
- **Prompt and schema:** about 700 tokens. **Input in total: about 1,750 tokens.**
- **Output:** the JSON for about 5 items plus low-effort thinking, **about 800 tokens**. This is a guess; real usage numbers will replace it.
- **Rate:** ₹88 per US$. This is an assumption; check the day's rate.

| Model | Price (per 1M input / output tokens) | Per scan | 1k scans/month | 10k scans/month | 100k scans/month |
| --- | --- | --- | --- | --- | --- |
| Claude Opus 5.5 (today) | $4 / $20 | about $0.023 ≈ **₹2.0** | ≈ ₹2,000 | ≈ ₹20,000 | ≈ ₹2.0 lakh |
| Claude Sonnet 5.5 | $2 / $10 | about $0.012 ≈ **₹1.0** | ≈ ₹1,000 | ≈ ₹10,000 | ≈ ₹1.0 lakh |
| Claude Haiku 5.5 | $0.10 / $0.50 | about $0.0006 ≈ **₹0.05** | ≈ ₹50 | ≈ ₹500 | ≈ ₹5,000 |

Notes:

- About 5–10% more for retries (one retry when the JSON fails checks) and for failed scans, which are still paid.
- Supabase Edge Function and storage cost is small next to this at these volumes.
- **Worst case per user:** 30 scans a day × ₹2.0 = ₹60 a day, so ₹1,800 a month on Opus 5.5 for someone who scans the maximum every day. That is why the limit matters (below).

### How we cut cost (in order; the first four are free)

1. **Resize before sending (already done).** 1024 px long side, JPEG quality 0.7, so about 1,036 image tokens.
   - The web scan will do the same in the browser (canvas resize) before upload.
   - Next step: test 768 px (588 tokens, about 40% fewer input tokens) against accuracy; keep it only if accuracy holds.
2. **Low effort (already set).** Raise it only if measured accuracy needs it.
3. **Server limits before any paid call (already done).** Sign-in, image check and `claim_food_scan` all run before the model is called.
   - **Proposal:** lower the limit from 30 to **15 scans a day** (plus 3 a minute). That covers 3 meals, 2 snacks and retakes, and halves the worst case.
   - This needs a one-line migration, so I'm asking first.
4. **Spend cap in the Anthropic Console.** Set a monthly limit on the workspace whose key the function uses. This is the hard stop if something goes wrong, with no code needed.
5. **No re-scan for the same photo.** The phone app already moves to editing after a scan instead of scanning again.
   - Caching by photo hash would save little, because real photos are rarely byte-identical. Skipped.
6. **Prompt caching:** about 700 cacheable text tokens per call saves under ₹0.01 per scan. Only worth turning on at 100k+ scans a month; measure first.
7. **Cheaper model first, only with proof.**
   - Build a test set of about 100 labelled Indian meals: photo plus weighed or known portions, half home food and half outside food.
   - Score Haiku 5.5, Sonnet 5.5 and Opus 5.5 on calorie error and item names.
   - If Haiku 5.5 is close enough, use it first and send only low-confidence results (any item < 0.5) to Opus 5.5.
   - Running the test costs real money (about ₹300–₹500 for 100 photos × 3 models). I need your yes before running it.

## 2. Indian food: coverage and corrections

How each case is handled:

- **Dal, sabzi, curry:** judged in katoris (≈150 g). The prompt already says to add the oil or ghee you can't see.
- **Roti, phulka, paratha:** counted as pieces ("Roti x3"); ghee is added when visible.
- **Biryani, pulao:** treated as one item of about 300–350 g for a restaurant plate. Raita and salan are separate items.
- **Thali and mixed plates:** each katori is its own item. Low-confidence items are marked **"check this"** on the edit screen.
- **Home-cooked portions:** the edit screen is the answer. Nobody can see from a photo how much ghee went into the tadka.

**Correcting the result (the phone has this; the web gets the same screen):**

- Each item: portion −/+ in steps of ¼ (¼× to 5×), or type grams. Calories and macros update instantly (`stepPortion`, `withGrams` in core, already tested).
- Rename, delete, or **add a missing item** from the local list or by hand.
- **New, small:** an "Oil / ghee: less · normal · more" choice per meal that moves fat by a fixed amount per katori item.
- **Nothing is saved until the user taps Save.** The saved meal is what the user confirmed, not what the model guessed.

**How corrections improve results, without new tables and without keeping photos:**

1. **Your own portions.**
   - `meal_items` already stores what you corrected. Next time the scan finds "Roti", the app uses your usual roti weight from your last few saved meals (for example 30 g instead of 40 g).
   - This happens on your own data, on your device or through your own rows.
2. **Better prompt for everyone.**
   - `food_scans.result` (the guess) and the linked `meal_items` (what the user kept) show where the model is usually wrong, for example "dal portions too small".
   - We read these as counts, never photos, and adjust the portion guide in the prompt.
   - This is product improvement with your data, so the privacy policy says so (section 4).
3. **No model training on user photos.** Photos are deleted after the scan unless "Keep photo" is on.

## 3. Accuracy limits, wording, and the "good meal for my goal" rule

**Honest limits:**

- Photo estimates miss hidden oil and ghee, sugar in chai and sweets, stuffed items (paratha, dosa filling), portion depth (a deep bowl looks small), and mixed dishes.
- Expect **±20% or more** on a typical Indian meal, and worse on fried or very oily food. Today's text, "about ±12 to 20%", is too optimistic: I'll change it in the build PR.

**Wording the app shows:**

- Under every result: **"Estimate, not medical advice. Photo estimates can be off by 20% or more, especially for oil, ghee and mixed dishes. Edit the items if you know better."**
- Numbers are rounded: calories to 10 and grams to 5, and a range such as "about 520–640 kcal", never "573 kcal".
- The existing note stays: "If you have a health condition, are pregnant, or have had an eating disorder, talk to a doctor first."

**Rule: "How does this meal fit my day?"**

This uses the daily target the app already computes (`dailyTargets` → `macroTargets`), with no new data. It is a pure function in core with tests:

1. Show the meal as a share of the day: "This meal is about 30% of today's estimate (650 of 2,150 kcal). About 900 kcal left today. Protein: 28 g of your 120 g."
2. Pick a label with these thresholds (on the meal's kcal range midpoint, after edits):
   - The day stays within the target: **"Fits your day"**.
   - The meal pushes the day above the target: **"A bigger meal. Lighter choices later today balance it, if you like."**
   - Protein under 20% of the day's protein target and it's a main meal: **"Tip: add dal, curd, paneer, eggs or chicken for more protein."** This is a suggestion, never a warning.
3. Over the target at the end of the day: **"You're above today's estimate. That's okay: progress comes from weeks, not one day."** No red numbers and no negative "remaining".
4. **Words we never use:** bad, junk, cheat, guilty, sin, "burn it off", "earn your food", "you failed", ratings of foods as good or evil, or numbers shown as punishment.

**Protection against extreme dieting:**

- The daily target never goes below 1,200 kcal or the person's resting energy (BMR), whichever is higher. This is already in `dailyTargets`.
- If **logged** food is below the floor for 3 days in a row, show once a week:
  - "You've logged quite little food for a few days. Eating too little can slow your progress and isn't safe for long. If this is on purpose, please talk to a doctor."
  - Show no praise, streak or badge for eating little. Calories are never a streak or badge metric.
- No "fast" weight-loss pace beyond the existing 1%-of-body-weight-per-week warning. No fasting goals, no "0 kcal" days.

**Users under 18** (the app is 16+, so this means 16–17):

- **No weight-loss targets:** `dailyTargets` already switches them to maintenance ("Under 18: no calorie cut").
- **No deficit language:** no "kcal left to lose weight" and no "you're over".
- Show "Fuel for training" and protein only. The calorie number is behind a tap.
- Safe floor: never show a target below their maintenance estimate, with an absolute floor of **1,800 kcal** (to confirm with a nutritionist before launch).
- The low-intake notice above applies with this higher floor and always suggests talking to a parent, a doctor or a trusted adult.

**For everyone:** a setting, "Hide calorie numbers", that shows only food names and protein. Useful for anyone who finds numbers stressful.

## 4. Privacy-policy wording for food photos (draft)

> **Food photos.** You can scan a meal with your camera or a photo from your gallery. We only do this after you tap
> the scan button and agree to a short notice the first time. The photo is shrunk on your device and sent over an
> encrypted connection to our server, which sends it to Anthropic, our AI provider, to estimate the foods and
> nutrition. Anthropic processes it to give us the estimate. We do not use your photos to train AI models.
>
> We do not keep the photo after the estimate unless you turn on "Keep photo". Kept photos are stored privately in
> a folder only your account can open, and are deleted automatically after **30 days**, when you delete them, or when
> you delete your account.
>
> We save the meal you confirm (food names, portions, calories and nutrients) and the original estimate, so you can
> see your history and so we can measure and improve how accurate the estimates are. We look at these as numbers,
> never at your photos. Scans are limited per day to keep the service fair and affordable.
>
> Nutrition numbers are estimates and not medical advice.

Two things must be true before this text ships:

- **(a) Kept photos must really be deleted after 30 days** (see "Backend changes I'm asking about" below).
- **(b) Anthropic's data terms for API inputs must match the sentence above.** Check the current commercial terms in the Anthropic Console when the key is created. It needs the same lawyer's review as the rest of the policy.

## Backend changes I'm asking about (not done in this PR)

1. **Scan limit 30 → 15 a day.**
   - One-line migration that replaces `claim_food_scan`.
   - Your choice: yes, or keep 30.
2. **Delete kept photos after N = 30 days.**
   - Proposed: a tiny scheduled Edge Function `food-photo-cleanup`. It lists `food-photos` objects older than 30 days, deletes them through the Storage API, and sets `food_scans.image_path` to null.
   - It runs daily from pg_cron, which is already used for the weekly summary.
   - No new table.
   - Why 30: long enough to look back at last month's meals, short enough to keep little.
   - Shorter, say 7 days, is fine if you prefer.
3. **Consent on the web.**
   - The phone remembers consent on the device; the web will use the browser's storage the same way.
   - Recording consent on the server would need a new column, so I'm asking first. Not needed for launch.

## 5. What you set up, and what I do

**You (in the Supabase dashboard; never paste keys in chat):**

1. **Database setup first:** the food migrations must be applied on project `umwqmwnnhpqgdijpzuyt`. This is still blocked: the Supabase connector here is signed in to another account. Either reconnect it with the right account or run the setup SQL yourself.
2. **Edge Function secret** (Project Settings → Edge Functions → Secrets):
   - `ANTHROPIC_API_KEY`: a key from the Claude Console (console.anthropic.com). Create a separate key for this app and set a monthly spend limit there.
   - That is the only secret you set. `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions automatically. Check they show under Secrets. If your project has turned off the legacy anon and service_role keys, tell me: the function reads those names.
3. **Deploy the function:**
   - `supabase functions deploy food-scan --project-ref umwqmwnnhpqgdijpzuyt`, from the repo root after `supabase login`.
   - Or I deploy it once the Supabase connector is on the right account.
   - Keep "Verify JWT" on.

**Me (next PRs, after your go-ahead):**

1. Web scan screen:
   - the button opens a consent sheet first;
   - camera or file input, resized to 1024 px in the browser;
   - calls the existing `food-scan`;
   - reuses the phone's edit screen logic;
   - saves via `log_meal`;
   - shows a server error or manual add when the scan fails;
   - success only when the server says yes.
2. Core: the "fits your day" rule, the low-intake notice, the under-18 wording, the oil/ghee choice and personal portions, all pure functions with tests.
3. The two migrations above, only if you say yes.
4. Accuracy test set and the model comparison, only with your yes on the cost.

## Decisions for you

- Daily scan limit: keep 30, or 15?
- Kept-photo retention: 30 days, or shorter?
- Run the model comparison (about ₹300–₹500)?
- Stay on Opus 5.5 for now? I recommend yes until the comparison says otherwise.
