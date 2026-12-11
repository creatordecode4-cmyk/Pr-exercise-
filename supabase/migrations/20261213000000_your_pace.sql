-- Phase 5: "Your Pace". No fixed-length plan anywhere: the plan is THIS week only, adapted weekly.
-- Reuses the existing tables: transformation_plans = the plan state (one row per user),
-- daily_tasks = this week's planned training days (one row per date). Logic: packages/core/plan.ts.
-- These rows are personal (no XP, no ranking), so the owner writes them; shapes are still checked here.

-- ---------- 1. transformation_plans: plan state, not a 90-day calendar ----------
alter table public.transformation_plans drop column days;
alter table public.transformation_plans
  add constraint transformation_plans_one_per_user unique (user_id),
  add column pace text not null default 'steady' check (pace in ('slow', 'steady', 'fast')),
  add column equipment text[] not null default '{}' check (equipment <@ array['pullup_bar']::text[]),
  add column stage smallint not null default 0 check (stage between 0 and 4),
  -- per-exercise target per set, e.g. {"pushup": 7.5}
  add column loads jsonb not null default '{}'::jsonb
    check (jsonb_typeof(loads) = 'object' and octet_length(loads::text) <= 1024),
  add column baseline_done boolean not null default false,
  add column active_weeks integer not null default 0 check (active_weeks >= 0),
  add column since_test integer not null default 0 check (since_test >= 0),
  add column missed_run integer not null default 0 check (missed_run >= 0),
  -- Monday of the week the current plan is for; the app rolls over when a new week starts
  add column week_start date,
  add column last_verdict text check (last_verdict in ('easy', 'hard', 'missed', 'paused')),
  -- [{"from": "2026-12-01", "to": "2026-12-05" | null}], null "to" = paused now
  add column pauses jsonb not null default '[]'::jsonb
    check (jsonb_typeof(pauses) = 'array' and octet_length(pauses::text) <= 4096);

-- ---------- 2. daily_tasks: planned days by date, not "day N" ----------
alter table public.daily_tasks add column on_date date;
update public.daily_tasks t set on_date = p.start_date + (t.day - 1)
  from public.transformation_plans p where p.id = t.plan_id;
alter table public.daily_tasks
  alter column on_date set not null,
  drop column day,
  add column kind text not null default 'train' check (kind in ('train', 'test')),
  -- [{"exerciseId": "squat", "sets": 3, "target": 12, "unit": "reps"}]
  add column tasks jsonb not null default '[]'::jsonb
    check (jsonb_typeof(tasks) = 'array' and jsonb_array_length(tasks) <= 12 and octet_length(tasks::text) <= 4096),
  add constraint daily_tasks_one_per_date unique (plan_id, on_date);
drop index if exists public.daily_tasks_plan_id_day_idx;

-- ---------- 3. profiles: sex, only for the calorie estimate ----------
alter table public.profiles
  add column sex text check (sex in ('male', 'female', 'unspecified'));

-- ---------- 4. workout_sessions.form_avg: needed for weekly adaptation ----------
-- Set when finish_session() closes the session (clients cannot update sessions themselves).
alter table public.workout_sessions
  add column form_avg real check (form_avg between 0 and 1);

create function public.set_session_form_avg()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.ended_at is not null and old.ended_at is null then
    select avg(r.form_score) into new.form_avg
    from public.rep_events r where r.session_id = new.id and r.valid;
  end if;
  return new;
end;
$$;
create trigger session_form_avg before update of ended_at on public.workout_sessions
  for each row execute function public.set_session_form_avg();
