# PR Exercise (temporary name, see packages/core/brand.ts)

```
npm install
npm test                    # core logic tests (rank maths, onboarding validation)
supabase/tests/run.sh       # applies migrations to a throwaway Postgres and runs RLS tests
npm run web                 # or: cd apps/mobile && npx expo start
```

## Backend setup (Supabase)
1. Create a project. Run `supabase/migrations/*.sql` in the SQL editor (or `supabase db push`).
2. `cp apps/mobile/.env.example apps/mobile/.env` and fill in URL + anon key.
3. Google sign-in: Authentication > Providers > Google (needs a Google Cloud OAuth client).
   Add redirect URLs under Authentication > URL Configuration:
   `prexercise://auth-callback`, `http://localhost:8081`, and `exp://**` for Expo Go.
4. Email: "Confirm email" is on by default; users confirm, then sign in.
