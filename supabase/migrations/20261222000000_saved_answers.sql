-- Remember a user's answers (goal, level, training days) on their account, so a reinstall or a new phone never asks again.
-- Already applied to the live database by the owner (checked 2026-12-27): do not run it there again. On a database without
-- it, the app saves goal and level (columns that already exist) and keeps training days on the phone.
-- Target weight is deliberately NOT here: it stays on the phone.

alter table public.profiles
  add column training_days smallint check (training_days between 3 and 7), -- null = not told
  add column answers_at timestamptz; -- when the questions were answered or skipped; null = never

comment on column public.profiles.training_days is 'Training days a week the user told us (3 to 7). Used for the calorie estimate only.';
comment on column public.profiles.answers_at is 'When the goal, level and training days questions were last answered or skipped.';

-- Own row only. profiles already has row level security with "own profile read" and "own profile update" (init.sql):
-- they cover every column of the row, these two included. No insert or delete policy: sign-up creates the row. No anon policy: signed out sees nothing.
alter table public.profiles enable row level security;
