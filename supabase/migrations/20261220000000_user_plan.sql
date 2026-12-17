-- Solo level plan (Beginner / Intermediate / Advanced). Practice only: self-reported, never XP, never rank or matchmaking.
-- NOT applied by the PR that adds it; the owner applies it. The apps fall back to localStorage until these tables exist.

create table public.user_plan (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  level text not null default 'beginner' check (level in ('beginner', 'intermediate', 'advanced')),
  next_day integer not null default 1 check (next_day between 1 and 3),
  hit_streak integer not null default 0 check (hit_streak between 0 and 3),
  updated_at timestamptz not null default now()
);

create table public.plan_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  level text not null check (level in ('beginner', 'intermediate', 'advanced')),
  day integer not null check (day between 1 and 3),
  goal_met boolean not null,
  results jsonb not null default '{}'::jsonb check (jsonb_typeof(results) = 'object' and pg_column_size(results) <= 16384),
  created_at timestamptz not null default now()
);

create index plan_sessions_user_created on public.plan_sessions (user_id, created_at desc);

alter table public.user_plan enable row level security;
alter table public.plan_sessions enable row level security;

-- Own rows only. No public read, no anon access, no delete.
revoke all on public.user_plan from anon;
revoke all on public.plan_sessions from anon;
revoke delete on public.user_plan from authenticated;
revoke update, delete on public.plan_sessions from authenticated;

create policy "own plan read" on public.user_plan for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own plan insert" on public.user_plan for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own plan update" on public.user_plan for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own sessions read" on public.plan_sessions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own sessions insert" on public.plan_sessions for insert to authenticated
  with check (user_id = (select auth.uid()));
