drop trigger if exists refresh_event_schedule_notification_jobs on public.event_schedules;

alter table public.event_schedules
  drop constraint if exists event_schedules_reminder_minutes_before_check;

alter table public.event_schedules
  alter column reminder_minutes_before drop default;

alter table public.event_schedules
  alter column reminder_minutes_before type integer[]
  using case
    when reminder_minutes_before is null then array[]::integer[]
    else array[reminder_minutes_before]
  end;

alter table public.event_schedules
  alter column reminder_minutes_before set default array[15]::integer[],
  alter column reminder_minutes_before set not null;

create or replace function public.valid_event_reminder_offsets(p_offsets integer[])
returns boolean
language sql
immutable
parallel safe
set search_path = pg_catalog, public
as $$
  select cardinality(p_offsets) <= 10
    and array_position(p_offsets, null) is null
    and cardinality(p_offsets) = (
      select count(distinct offset_minutes)
      from unnest(p_offsets) as reminder(offset_minutes)
    )
    and coalesce((
      select bool_and(offset_minutes between 5 and 10080)
      from unnest(p_offsets) as reminder(offset_minutes)
    ), true);
$$;

alter table public.event_schedules
  add constraint event_schedules_reminder_minutes_before_check
  check (public.valid_event_reminder_offsets(reminder_minutes_before));

alter table public.event_notification_jobs
  add column reminder_offset_minutes integer not null default 0;

update public.event_notification_jobs j
set reminder_offset_minutes = case
  when j.kind = 'reminder' then coalesce((
    select s.reminder_minutes_before[1]
    from public.event_occurrences o
    join public.event_schedules s on s.id = o.schedule_id
    where o.id = j.occurrence_id
  ), 15)
  else 0
end;

alter table public.event_notification_jobs
  drop constraint if exists event_notification_jobs_occurrence_id_kind_key;

alter table public.event_notification_jobs
  add constraint event_notification_jobs_reminder_offset_check
  check (
    (kind = 'reminder' and reminder_offset_minutes between 5 and 10080)
    or (kind = 'follow_up' and reminder_offset_minutes = 0)
  ),
  add constraint event_notification_jobs_occurrence_kind_offset_key
  unique (occurrence_id, kind, reminder_offset_minutes);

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

  update public.event_notification_jobs j
  set email_status = case when j.email_status in ('pending', 'failed') then 'skipped' else j.email_status end,
      push_status = case when j.push_status in ('pending', 'failed') then 'skipped' else j.push_status end,
      claimed_until = null,
      updated_at = now()
  where j.occurrence_id = new.id
    and j.kind = 'reminder'
    and not (j.reminder_offset_minutes = any(v_schedule.reminder_minutes_before));

  insert into public.event_notification_jobs (
    user_id, occurrence_id, kind, reminder_offset_minutes, due_at
  )
  select
    new.user_id, new.id, 'reminder', offsets.offset_minutes,
    new.starts_at - make_interval(mins => offsets.offset_minutes)
  from unnest(v_schedule.reminder_minutes_before) as offsets(offset_minutes)
  on conflict (occurrence_id, kind, reminder_offset_minutes) do update
    set due_at = excluded.due_at,
        email_status = 'pending',
        push_status = 'pending',
        email_attempts = 0,
        push_attempts = 0,
        email_error = null,
        push_error = null,
        claimed_until = null,
        updated_at = now()
    where public.event_notification_jobs.due_at is distinct from excluded.due_at
      or (
        public.event_notification_jobs.email_status = 'skipped'
        and public.event_notification_jobs.push_status = 'skipped'
        and excluded.due_at > now()
      );

  insert into public.event_notification_jobs (
    user_id, occurrence_id, kind, reminder_offset_minutes, due_at
  )
  values (
    new.user_id, new.id, 'follow_up', 0,
    new.ends_at + make_interval(mins => v_schedule.follow_up_minutes_after)
  )
  on conflict (occurrence_id, kind, reminder_offset_minutes) do update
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

create or replace function public.refresh_event_schedule_notification_jobs()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.event_notification_jobs j
  set email_status = case when j.email_status in ('pending', 'failed') then 'skipped' else j.email_status end,
      push_status = case when j.push_status in ('pending', 'failed') then 'skipped' else j.push_status end,
      claimed_until = null,
      updated_at = now()
  from public.event_occurrences o
  where j.occurrence_id = o.id
    and o.schedule_id = new.id
    and o.status = 'scheduled'
    and j.kind = 'reminder'
    and not (j.reminder_offset_minutes = any(new.reminder_minutes_before));

  insert into public.event_notification_jobs (
    user_id, occurrence_id, kind, reminder_offset_minutes, due_at
  )
  select
    o.user_id, o.id, 'reminder', offsets.offset_minutes,
    o.starts_at - make_interval(mins => offsets.offset_minutes)
  from public.event_occurrences o
  cross join unnest(new.reminder_minutes_before) as offsets(offset_minutes)
  where o.schedule_id = new.id and o.status = 'scheduled'
  on conflict (occurrence_id, kind, reminder_offset_minutes) do update
    set due_at = excluded.due_at,
        email_status = 'pending',
        push_status = 'pending',
        email_attempts = 0,
        push_attempts = 0,
        email_error = null,
        push_error = null,
        claimed_until = null,
        updated_at = now()
    where public.event_notification_jobs.due_at is distinct from excluded.due_at
      or (
        public.event_notification_jobs.email_status = 'skipped'
        and public.event_notification_jobs.push_status = 'skipped'
        and excluded.due_at > now()
      );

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
  where j.occurrence_id = o.id
    and o.schedule_id = new.id
    and o.status = 'scheduled'
    and j.kind = 'follow_up'
    and j.due_at is distinct from o.ends_at + make_interval(mins => new.follow_up_minutes_after);

  return new;
end;
$$;

drop trigger if exists refresh_event_schedule_notification_jobs on public.event_schedules;
create trigger refresh_event_schedule_notification_jobs
  after update of reminder_minutes_before, follow_up_minutes_after
  on public.event_schedules
  for each row execute function public.refresh_event_schedule_notification_jobs();

update public.event_notification_jobs j
set email_status = case when j.email_status in ('pending', 'failed') then 'skipped' else j.email_status end,
    push_status = case when j.push_status in ('pending', 'failed') then 'skipped' else j.push_status end,
    claimed_until = null,
    updated_at = now()
from public.event_occurrences o
join public.event_schedules s on s.id = o.schedule_id
where j.occurrence_id = o.id
  and j.kind = 'reminder'
  and not (j.reminder_offset_minutes = any(s.reminder_minutes_before));

drop function public.claim_event_notification_jobs(integer);

create function public.claim_event_notification_jobs(p_limit integer default 25)
returns table (
  id uuid,
  user_id uuid,
  occurrence_id uuid,
  kind text,
  reminder_offset_minutes integer,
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
    returning j.id, j.user_id, j.occurrence_id, j.kind, j.reminder_offset_minutes
  )
  select c.id, c.user_id, c.occurrence_id, c.kind, c.reminder_offset_minutes,
         o.title, o.category, o.facility, o.occurrence_date, o.starts_at, o.ends_at, o.time_zone
  from claimed c
  join public.event_occurrences o on o.id = c.occurrence_id;
$$;

revoke all on function public.claim_event_notification_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_event_notification_jobs(integer) to service_role;
