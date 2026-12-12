# Web sign-in / sign-up checklist

Automated (Playwright, static build, Supabase mocked at the network layer) covers every row marked **auto**.
Rows marked **live** need a real Supabase project and a real browser on the deployed URL.

## One-time Supabase setup (live)
1. Authentication > URL Configuration > Redirect URLs: add `https://<your-domain>/auth/callback` (and `http://localhost:3000/auth/callback` for local dev).
2. Authentication > Providers > Google: enable, paste the Google OAuth client id/secret.
   Google Cloud console > OAuth client > Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Deploy migration `supabase/migrations/20261219000000_signup_name.sql` (the profile trigger reads the `name` the web sign-up sends).
4. Vercel env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` only. Never the service_role key.

## Checks
| # | Step | Expected | How |
|---|------|----------|-----|
| 1 | Sign in tab, email + password | Lands on `/`; Back does not return to the form | auto + live |
| 2 | Sign up tab, 16+ ticked, email confirmation OFF | Lands on `/`; a `profiles` row exists with that name | auto (redirect) + live (row) |
| 3 | Sign up, email confirmation ON | "Check your email to confirm your account."; stays on `/login` | auto + live |
| 4 | Open the confirmation email link **in the same browser** | Lands on `/` | live |
| 5 | "Continue with Google" (Sign in) / "Sign up with Google" (Sign up) | Google chooser, then lands on `/`; button disabled while it opens | auto (mocked Google) + live |
| 6 | Google provider switched off in Supabase | Inline "Google sign-in is not set up yet."; no raw JSON page | auto + live |
| 7 | Open `/login` while signed in | Goes to `/` | auto |
| 8 | Open `/` while signed out | Goes to `/login` | auto |
| 9 | Open `/auth/callback` with no `?code` | `/login?error=auth` + "Sign-in did not finish. Please try again." (no loop back to Google) | auto |
| 10 | Forgot password > open the email link in the same browser | "New password" form; saving goes to `/` | auto (request) + live (link) |
| 11 | Wrong password | "Email or password is wrong, or no account exists. Try Sign up." | auto + live |

Known limit (PKCE): an email link opened in a **different** browser or device than the one that asked for it cannot finish
sign-in; it lands on check 9's message. The user then signs in normally (their email is already confirmed).
