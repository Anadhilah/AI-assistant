create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

create table if not exists public.event_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  category text not null check (char_length(btrim(category)) between 1 and 100),
  facility text,
  description text,
  start_date date not null,
  end_date date,
  start_time time not null,
  end_time time not null,
  time_zone text not null default 'Africa/Accra',
  recurrence text not null default 'once' check (recurrence in ('once', 'daily', 'weekly', 'monthly')),
  selected_days smallint[] not null default '{}',
  reminder_minutes_before integer default 15,
  follow_up_minutes_after integer not null default 60,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  check (end_time > start_time),
  check (time_zone <> ''),
  check (reminder_minutes_before is null or reminder_minutes_before between 5 and 10080),
  check (follow_up_minutes_after between 5 and 10080),
  check (selected_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  check (
    (recurrence = 'weekly' and cardinality(selected_days) > 0)
    or (recurrence <> 'weekly' and cardinality(selected_days) = 0)
  )
);

create table if not exists public.event_occurrences (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.event_schedules(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  series_date date not null,
  occurrence_date date not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  category text not null check (char_length(btrim(category)) between 1 and 100),
  facility text,
  description text,
  start_time time not null,
  end_time time not null,
  time_zone text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'needs_details', 'completed', 'cancelled')),
  last_outcome text check (last_outcome in ('happened', 'postponed', 'cancelled', 'changed')),
  outcome_notes text,
  rescheduled_from_date date,
  has_overrides boolean not null default false,
  reminder_notified_at timestamptz,
  follow_up_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time),
  check (ends_at > starts_at)
);

alter table public.event_occurrences add column if not exists series_date date;
update public.event_occurrences set series_date = occurrence_date where series_date is null;
alter table public.event_occurrences alter column series_date set not null;
create unique index if not exists event_occurrences_schedule_series_date_idx
  on public.event_occurrences(schedule_id, series_date);

alter table public.activities
  add column if not exists event_occurrence_id uuid
  references public.event_occurrences(id) on delete set null;

create unique index if not exists activities_event_occurrence_idx
  on public.activities(event_occurrence_id)
  where event_occurrence_id is not null;

create or replace function public.guard_activity_occurrence_link()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.event_occurrence_id is not distinct from old.event_occurrence_id then
    return new;
  end if;
  if new.event_occurrence_id is not null
    and (
      current_setting('iac.confirming_event_occurrence', true) is distinct from 'true'
      or new.user_id is distinct from auth.uid()
    ) then
    raise exception 'Link scheduled activities through the occurrence confirmation workflow.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_activity_occurrence_link on public.activities;
create trigger guard_activity_occurrence_link
  before insert or update of event_occurrence_id
  on public.activities
  for each row execute function public.guard_activity_occurrence_link();

create table if not exists public.event_notification_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  occurrence_id uuid not null references public.event_occurrences(id) on delete cascade,
  kind text not null check (kind in ('reminder', 'follow_up')),
  due_at timestamptz not null,
  email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'skipped', 'failed')),
  push_status text not null default 'pending' check (push_status in ('pending', 'sent', 'skipped', 'failed')),
  email_attempts integer not null default 0,
  push_attempts integer not null default 0,
  email_error text,
  push_error text,
  claimed_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (occurrence_id, kind)
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists event_schedules_user_status_idx
  on public.event_schedules(user_id, status, start_date);
create index if not exists event_occurrences_user_start_idx
  on public.event_occurrences(user_id, starts_at desc);
create index if not exists event_notification_jobs_due_idx
  on public.event_notification_jobs(due_at, claimed_until)
  where email_status in ('pending', 'failed') or push_status in ('pending', 'failed');
create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions(user_id);

create or replace function public.validate_event_schedule()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.time_zone) then
    raise exception 'Choose a valid time zone.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists validate_event_schedule on public.event_schedules;
create trigger validate_event_schedule
  before insert or update on public.event_schedules
  for each row execute function public.validate_event_schedule();

alter table public.event_schedules enable row level security;
alter table public.event_occurrences enable row level security;
alter table public.event_notification_jobs enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists "Users manage own event schedules" on public.event_schedules;
drop policy if exists "Users read own event schedules" on public.event_schedules;
drop policy if exists "Users create own event schedules" on public.event_schedules;
drop policy if exists "Users update own event schedules" on public.event_schedules;
create policy "Users read own event schedules"
  on public.event_schedules for select
  using (auth.uid() = user_id);
create policy "Users create own event schedules"
  on public.event_schedules for insert
  with check (auth.uid() = user_id);
create policy "Users update own event schedules"
  on public.event_schedules for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own event occurrences" on public.event_occurrences;
drop policy if exists "Users read own event occurrences" on public.event_occurrences;
drop policy if exists "Users update own event occurrences" on public.event_occurrences;
create policy "Users read own event occurrences"
  on public.event_occurrences for select
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.event_schedules s
      where s.id = schedule_id and s.user_id = auth.uid()
    )
  );
create policy "Users update own event occurrences"
  on public.event_occurrences for update
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.event_schedules s
      where s.id = schedule_id and s.user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.event_schedules s
      where s.id = schedule_id and s.user_id = auth.uid()
    )
  );

drop policy if exists "Users manage own push subscriptions" on public.push_subscriptions;
create policy "Users manage own push subscriptions"
  on public.push_subscriptions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.event_notification_jobs from anon, authenticated;
grant select, insert, update on public.event_schedules to authenticated;
grant select on public.event_occurrences to authenticated;
revoke update on public.event_occurrences from authenticated;
grant update (
  occurrence_date, title, category, facility, description, start_time, end_time,
  time_zone, status, last_outcome, outcome_notes, rescheduled_from_date, has_overrides
) on public.event_occurrences to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.event_schedules, public.event_occurrences, public.event_notification_jobs, public.push_subscriptions to service_role;

create or replace function public.set_event_occurrence_times()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.time_zone) then
    raise exception 'Choose a valid time zone.';
  end if;
  new.starts_at := (new.occurrence_date + new.start_time) at time zone new.time_zone;
  new.ends_at := (new.occurrence_date + new.end_time) at time zone new.time_zone;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists set_event_occurrence_times on public.event_occurrences;
create trigger set_event_occurrence_times
  before insert or update of occurrence_date, start_time, end_time, time_zone
  on public.event_occurrences
  for each row execute function public.set_event_occurrence_times();

create or replace function public.touch_event_occurrence_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists touch_event_occurrence_updated_at on public.event_occurrences;
create trigger touch_event_occurrence_updated_at
  before update on public.event_occurrences
  for each row execute function public.touch_event_occurrence_updated_at();

create or replace function public.guard_event_occurrence_completion()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.status = 'completed' and new.status <> 'completed' then
    raise exception 'A completed occurrence cannot be reopened.';
  end if;
  if new.status = 'completed'
    and old.status is distinct from 'completed'
    and current_setting('iac.confirming_event_occurrence', true) is distinct from 'true' then
    raise exception 'Confirm the Activity History record before completing this occurrence.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_event_occurrence_completion on public.event_occurrences;
create trigger guard_event_occurrence_completion
  before update of status
  on public.event_occurrences
  for each row execute function public.guard_event_occurrence_completion();

create or replace function public.sync_event_notification_jobs()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_schedule public.event_schedules%rowtype;
begin
  select * into v_schedule
  from public.event_schedules
  where id = new.schedule_id;

  if new.status <> 'scheduled' or not found or v_schedule.status <> 'active' then
    update public.event_notification_jobs
    set email_status = case when email_status in ('pending', 'failed') then 'skipped' else email_status end,
        push_status = case when push_status in ('pending', 'failed') then 'skipped' else push_status end,
        claimed_until = null,
        updated_at = now()
    where occurrence_id = new.id;
    return new;
  end if;

  if v_schedule.reminder_minutes_before is null then
    update public.event_notification_jobs
    set email_status = case when email_status in ('pending', 'failed') then 'skipped' else email_status end,
        push_status = case when push_status in ('pending', 'failed') then 'skipped' else push_status end,
        claimed_until = null,
        updated_at = now()
    where occurrence_id = new.id and kind = 'reminder';
  else
    insert into public.event_notification_jobs (user_id, occurrence_id, kind, due_at)
    values (new.user_id, new.id, 'reminder', new.starts_at - make_interval(mins => v_schedule.reminder_minutes_before))
    on conflict (occurrence_id, kind) do update
      set due_at = excluded.due_at,
          email_status = 'pending',
          push_status = 'pending',
          email_attempts = 0,
          push_attempts = 0,
          email_error = null,
          push_error = null,
          claimed_until = null,
          updated_at = now()
      where public.event_notification_jobs.due_at is distinct from excluded.due_at;
  end if;

  insert into public.event_notification_jobs (user_id, occurrence_id, kind, due_at)
  values (new.user_id, new.id, 'follow_up', new.ends_at + make_interval(mins => v_schedule.follow_up_minutes_after))
  on conflict (occurrence_id, kind) do update
    set due_at = excluded.due_at,
        email_status = 'pending',
        push_status = 'pending',
        email_attempts = 0,
        push_attempts = 0,
        email_error = null,
        push_error = null,
        claimed_until = null,
        updated_at = now()
    where public.event_notification_jobs.due_at is distinct from excluded.due_at;

  return new;
end;
$$;

drop trigger if exists sync_event_notification_jobs on public.event_occurrences;
create trigger sync_event_notification_jobs
  after insert or update of status, occurrence_date, start_time, end_time, time_zone, starts_at, ends_at
  on public.event_occurrences
  for each row execute function public.sync_event_notification_jobs();

create or replace function public.refresh_event_schedule_notification_jobs()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.reminder_minutes_before is null then
    update public.event_notification_jobs j
    set email_status = case when j.email_status in ('pending', 'failed') then 'skipped' else j.email_status end,
        push_status = case when j.push_status in ('pending', 'failed') then 'skipped' else j.push_status end,
        claimed_until = null,
        updated_at = now()
    from public.event_occurrences o
    where j.occurrence_id = o.id and o.schedule_id = new.id
      and o.status = 'scheduled' and j.kind = 'reminder';
  else
    update public.event_notification_jobs j
    set due_at = o.starts_at - make_interval(mins => new.reminder_minutes_before),
        email_status = 'pending',
        push_status = 'pending',
        email_attempts = 0,
        push_attempts = 0,
        email_error = null,
        push_error = null,
        claimed_until = null,
        updated_at = now()
    from public.event_occurrences o
    where j.occurrence_id = o.id and o.schedule_id = new.id
      and o.status = 'scheduled' and j.kind = 'reminder'
      and (
        j.due_at is distinct from o.starts_at - make_interval(mins => new.reminder_minutes_before)
        or old.reminder_minutes_before is null
      );
  end if;

  update public.event_notification_jobs j
  set due_at = o.ends_at + make_interval(mins => new.follow_up_minutes_after),
      email_status = 'pending',
      push_status = 'pending',
      email_attempts = 0,
      push_attempts = 0,
      email_error = null,
      push_error = null,
      claimed_until = null,
      updated_at = now()
  from public.event_occurrences o
  where j.occurrence_id = o.id and o.schedule_id = new.id
    and o.status = 'scheduled' and j.kind = 'follow_up'
    and j.due_at is distinct from o.ends_at + make_interval(mins => new.follow_up_minutes_after);

  return new;
end;
$$;

drop trigger if exists refresh_event_schedule_notification_jobs on public.event_schedules;
create trigger refresh_event_schedule_notification_jobs
  after update of reminder_minutes_before, follow_up_minutes_after
  on public.event_schedules
  for each row execute function public.refresh_event_schedule_notification_jobs();

create or replace function public._sync_event_occurrences(p_schedule_id uuid, p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_schedule public.event_schedules%rowtype;
  v_today date;
  v_from date;
  v_until date;
  v_rows integer;
begin
  select * into v_schedule
  from public.event_schedules
  where id = p_schedule_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'The event schedule was not found.';
  end if;

  v_today := (now() at time zone v_schedule.time_zone)::date;
  if v_schedule.status = 'cancelled' then
    update public.event_occurrences
    set status = 'cancelled', last_outcome = 'cancelled', updated_at = now()
    where schedule_id = p_schedule_id and status = 'scheduled' and starts_at > now();
    return 0;
  end if;

  if v_schedule.recurrence = 'once' then
    v_from := v_schedule.start_date;
    v_until := v_schedule.start_date;
  else
    v_from := greatest(v_schedule.start_date, v_today);
    v_until := least(coalesce(v_schedule.end_date, v_today + 90), v_today + 90);
  end if;

  if v_until < v_from then
    update public.event_occurrences
    set status = 'cancelled', last_outcome = 'changed', updated_at = now()
    where schedule_id = p_schedule_id
      and status = 'scheduled'
      and not has_overrides
      and starts_at > now();
    return 0;
  end if;

  update public.event_occurrences o
  set status = 'cancelled', last_outcome = 'changed', updated_at = now()
  where o.schedule_id = p_schedule_id
    and o.status = 'scheduled'
    and not o.has_overrides
    and o.starts_at > now()
    and not exists (
      select 1
      from generate_series(v_from::timestamp, v_until::timestamp, interval '1 day') as days(day_value)
      where days.day_value::date = o.series_date
        and (
          v_schedule.recurrence = 'once'
          or v_schedule.recurrence = 'daily'
          or (v_schedule.recurrence = 'weekly' and extract(dow from days.day_value)::smallint = any(v_schedule.selected_days))
          or (
            v_schedule.recurrence = 'monthly'
            and extract(day from days.day_value) = least(
              extract(day from v_schedule.start_date),
              extract(day from (date_trunc('month', days.day_value) + interval '1 month' - interval '1 day'))
            )
          )
        )
    );

  update public.event_occurrences o
  set title = v_schedule.title,
      category = v_schedule.category,
      facility = v_schedule.facility,
      description = v_schedule.description,
      start_time = v_schedule.start_time,
      end_time = v_schedule.end_time,
      time_zone = v_schedule.time_zone,
      updated_at = now()
  from generate_series(v_from::timestamp, v_until::timestamp, interval '1 day') as days(day_value)
  where o.schedule_id = p_schedule_id
    and o.series_date = days.day_value::date
    and o.status = 'scheduled'
    and not o.has_overrides
    and (
      v_schedule.recurrence = 'once'
      or v_schedule.recurrence = 'daily'
      or (v_schedule.recurrence = 'weekly' and extract(dow from days.day_value)::smallint = any(v_schedule.selected_days))
      or (
        v_schedule.recurrence = 'monthly'
        and extract(day from days.day_value) = least(
          extract(day from v_schedule.start_date),
          extract(day from (date_trunc('month', days.day_value) + interval '1 month' - interval '1 day'))
        )
      )
    )
    and (o.title, o.category, o.facility, o.description, o.start_time, o.end_time, o.time_zone)
      is distinct from
      (v_schedule.title, v_schedule.category, v_schedule.facility, v_schedule.description, v_schedule.start_time, v_schedule.end_time, v_schedule.time_zone);

  insert into public.event_occurrences (
    schedule_id, user_id, series_date, occurrence_date, title, category, facility, description,
    start_time, end_time, time_zone, starts_at, ends_at
  )
  select
    p_schedule_id, p_user_id, days.day_value::date, days.day_value::date, v_schedule.title, v_schedule.category,
    v_schedule.facility, v_schedule.description, v_schedule.start_time, v_schedule.end_time,
    v_schedule.time_zone,
    (days.day_value::date + v_schedule.start_time) at time zone v_schedule.time_zone,
    (days.day_value::date + v_schedule.end_time) at time zone v_schedule.time_zone
  from generate_series(v_from::timestamp, v_until::timestamp, interval '1 day') as days(day_value)
  where
    v_schedule.recurrence = 'once'
    or v_schedule.recurrence = 'daily'
    or (v_schedule.recurrence = 'weekly' and extract(dow from days.day_value)::smallint = any(v_schedule.selected_days))
    or (
      v_schedule.recurrence = 'monthly'
      and extract(day from days.day_value) = least(
        extract(day from v_schedule.start_date),
        extract(day from (date_trunc('month', days.day_value) + interval '1 month' - interval '1 day'))
      )
    )
  on conflict (schedule_id, series_date) do nothing;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

create or replace function public.sync_event_occurrences(p_schedule_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null and auth.role() <> 'service_role' then
    raise exception 'Sign in to sync event occurrences.';
  end if;

  if v_user_id is not null then
    return public._sync_event_occurrences(p_schedule_id, v_user_id);
  end if;

  select user_id into v_user_id from public.event_schedules where id = p_schedule_id;
  if v_user_id is null then
    raise exception 'The event schedule was not found.';
  end if;
  return public._sync_event_occurrences(p_schedule_id, v_user_id);
end;
$$;

create or replace function public.sync_all_event_occurrences()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_schedule record;
  v_total integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required.';
  end if;
  for v_schedule in select id, user_id from public.event_schedules where status = 'active'
  loop
    v_total := v_total + public._sync_event_occurrences(v_schedule.id, v_schedule.user_id);
  end loop;
  return v_total;
end;
$$;

create or replace function public.confirm_event_occurrence(p_occurrence_id uuid, p_activity jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_occurrence public.event_occurrences%rowtype;
  v_activity_id uuid;
  v_activity_status text;
  v_title text;
  v_category text;
  v_date date;
begin
  if auth.uid() is null then
    raise exception 'Sign in before confirming this activity.';
  end if;
  if jsonb_typeof(p_activity) <> 'object' then
    raise exception 'The activity preview is invalid.';
  end if;

  select * into v_occurrence
  from public.event_occurrences
  where id = p_occurrence_id and user_id = auth.uid()
  for update;
  if not found then
    raise exception 'This event occurrence is not available in your account.';
  end if;

  select id, status into v_activity_id, v_activity_status
  from public.activities
  where event_occurrence_id = p_occurrence_id and user_id = auth.uid();
  if v_activity_id is not null then
    if v_activity_status <> 'confirmed' then
      raise exception 'The linked Activity History record is not confirmed.';
    end if;
    perform set_config('iac.confirming_event_occurrence', 'true', true);
    update public.event_occurrences
    set status = 'completed', last_outcome = 'happened', updated_at = now()
    where id = p_occurrence_id and user_id = auth.uid();
    return v_activity_id;
  end if;
  if v_occurrence.status <> 'needs_details' then
    raise exception 'Mark this occurrence as happened before confirming its activity record.';
  end if;

  v_title := btrim(coalesce(p_activity ->> 'title', ''));
  v_category := btrim(coalesce(p_activity ->> 'category', ''));
  v_date := nullif(p_activity ->> 'activity_date', '')::date;
  if v_title = '' or v_category = '' or v_date is null then
    raise exception 'The activity preview needs a title, category, and date.';
  end if;

  perform set_config('iac.confirming_event_occurrence', 'true', true);
  insert into public.activities (
    user_id, title, category, facility, description, activity_date,
    start_time, end_time, participants, organisation, challenges,
    additional_notes, status, event_occurrence_id
  )
  values (
    auth.uid(), v_title, v_category,
    nullif(btrim(coalesce(p_activity ->> 'facility', '')), ''),
    nullif(btrim(coalesce(p_activity ->> 'description', '')), ''),
    v_date,
    nullif(p_activity ->> 'start_time', '')::time,
    nullif(p_activity ->> 'end_time', '')::time,
    nullif(p_activity ->> 'participants', '')::integer,
    nullif(btrim(coalesce(p_activity ->> 'organisation', '')), ''),
    nullif(btrim(coalesce(p_activity ->> 'challenges', '')), ''),
    nullif(btrim(coalesce(p_activity ->> 'additional_notes', '')), ''),
    'confirmed', p_occurrence_id
  )
  returning id into v_activity_id;

  update public.event_occurrences
  set status = 'completed', last_outcome = 'happened', updated_at = now()
  where id = p_occurrence_id and user_id = auth.uid();

  return v_activity_id;
end;
$$;

create or replace function public.claim_event_notification_jobs(p_limit integer default 25)
returns table (
  id uuid,
  user_id uuid,
  occurrence_id uuid,
  kind text,
  title text,
  category text,
  facility text,
  occurrence_date date,
  starts_at timestamptz,
  ends_at timestamptz,
  time_zone text
)
language sql
security definer
set search_path = public, pg_temp
as $$
  with candidates as (
    select j.id
    from public.event_notification_jobs j
    join public.event_occurrences o on o.id = j.occurrence_id
    where j.due_at <= now()
      and (j.claimed_until is null or j.claimed_until <= now())
      and (
        (j.email_status in ('pending', 'failed') and j.email_attempts < 5)
        or (j.push_status in ('pending', 'failed') and j.push_attempts < 5)
      )
      and o.status = 'scheduled'
      and ((j.kind = 'reminder' and o.starts_at > now()) or j.kind = 'follow_up')
    order by j.due_at
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    for update of j skip locked
  ),
  claimed as (
    update public.event_notification_jobs j
    set claimed_until = now() + interval '10 minutes',
        updated_at = now()
    from candidates c
    where j.id = c.id
    returning j.id, j.user_id, j.occurrence_id, j.kind
  )
  select c.id, c.user_id, c.occurrence_id, c.kind, o.title, o.category, o.facility,
         o.occurrence_date, o.starts_at, o.ends_at, o.time_zone
  from claimed c
  join public.event_occurrences o on o.id = c.occurrence_id;
$$;

create or replace function public.complete_event_notification_delivery(
  p_job_id uuid,
  p_channel text,
  p_result text,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.event_notification_jobs%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required.';
  end if;
  if p_channel not in ('email', 'push') or p_result not in ('sent', 'skipped', 'failed') then
    raise exception 'Invalid notification delivery result.';
  end if;

  if p_channel = 'email' then
    update public.event_notification_jobs
    set email_status = p_result,
        email_attempts = email_attempts + case when p_result = 'failed' then 1 else 0 end,
        email_error = case when p_result = 'failed' then left(p_error, 1000) else null end,
        claimed_until = case when p_result = 'failed' then now() + interval '5 minutes' else claimed_until end,
        updated_at = now()
    where id = p_job_id;
  else
    update public.event_notification_jobs
    set push_status = p_result,
        push_attempts = push_attempts + case when p_result = 'failed' then 1 else 0 end,
        push_error = case when p_result = 'failed' then left(p_error, 1000) else null end,
        claimed_until = case when p_result = 'failed' then now() + interval '5 minutes' else claimed_until end,
        updated_at = now()
    where id = p_job_id;
  end if;

  select * into v_job from public.event_notification_jobs where id = p_job_id;
  if (v_job.email_status in ('sent', 'skipped') or v_job.email_attempts >= 5)
    and (v_job.push_status in ('sent', 'skipped') or v_job.push_attempts >= 5) then
    update public.event_notification_jobs
    set claimed_until = null, updated_at = now()
    where id = p_job_id;
    update public.event_occurrences
    set reminder_notified_at = case when v_job.kind = 'reminder' and (v_job.email_status = 'sent' or v_job.push_status = 'sent') then now() else reminder_notified_at end,
        follow_up_notified_at = case when v_job.kind = 'follow_up' and (v_job.email_status = 'sent' or v_job.push_status = 'sent') then now() else follow_up_notified_at end,
        updated_at = now()
    where id = v_job.occurrence_id;
  end if;
end;
$$;

revoke all on function public._sync_event_occurrences(uuid, uuid) from public, anon, authenticated;
revoke all on function public.sync_event_occurrences(uuid) from public, anon;
revoke all on function public.sync_all_event_occurrences() from public, anon, authenticated;
revoke all on function public.confirm_event_occurrence(uuid, jsonb) from public, anon;
revoke all on function public.claim_event_notification_jobs(integer) from public, anon, authenticated;
revoke all on function public.complete_event_notification_delivery(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.sync_event_occurrences(uuid) to authenticated, service_role;
grant execute on function public.sync_all_event_occurrences() to service_role;
grant execute on function public.confirm_event_occurrence(uuid, jsonb) to authenticated;
grant execute on function public.claim_event_notification_jobs(integer) to service_role;
grant execute on function public.complete_event_notification_delivery(uuid, text, text, text) to service_role;
