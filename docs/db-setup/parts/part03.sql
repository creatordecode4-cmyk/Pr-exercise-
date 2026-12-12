-- PR Exercise database setup: PART 03 of 09 (from old chunk 01). Paste the WHOLE file, then Run.
-- Last line must be: commit;   Run parts in order, each once.
begin;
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
insert into supabase_migrations.schema_migrations (version, name) values ('20261213000000', 'your_pace');

commit;
