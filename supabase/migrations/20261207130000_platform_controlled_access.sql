-- Platform-owned provisioning: no public organisation or account self-service.

alter table public.profiles
  add column if not exists account_status text not null default 'active'
    check (account_status in ('active', 'inactive'));

alter table public.organisations
  drop constraint if exists organisations_status_check;

update public.organisations
set status = case
  when status = 'approved' then 'active'
  when status in ('pending', 'rejected') then 'suspended'
  else status
end;

alter table public.organisations
  alter column status set default 'active',
  add constraint organisations_status_check check (status in ('active', 'suspended'));

create or replace function public.is_account_active()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select account_status = 'active'
    from public.profiles
    where id = auth.uid()
  ), true);
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_account_active()
    and coalesce((
      select platform_role = 'super_admin'
      from public.profiles
      where id = auth.uid()
    ), false);
$$;

create or replace function public.is_org_member(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_account_active()
    and exists (
      select 1
      from public.organisations o
      join public.profiles p on p.id = auth.uid()
      where o.id = p_organisation_id
        and o.status = 'active'
        and p.active_organisation_id = p_organisation_id
        and (
          public.is_platform_admin()
          or exists (
            select 1
            from public.organisation_members m
            where m.organisation_id = o.id
              and m.user_id = auth.uid()
              and m.status = 'active'
          )
        )
    );
$$;

create or replace function public.is_org_member_any(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_account_active()
    and exists (
      select 1
      from public.organisations o
      where o.id = p_organisation_id
        and o.status = 'active'
        and (
          public.is_platform_admin()
          or exists (
            select 1
            from public.organisation_members m
            where m.organisation_id = o.id
              and m.user_id = auth.uid()
              and m.status = 'active'
          )
        )
    );
$$;

create or replace function public.is_org_admin(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_account_active()
    and exists (
      select 1
      from public.organisations o
      join public.profiles p on p.id = auth.uid()
      where o.id = p_organisation_id
        and o.status = 'active'
        and p.active_organisation_id = p_organisation_id
        and (
          public.is_platform_admin()
          or exists (
            select 1
            from public.organisation_members m
            where m.organisation_id = o.id
              and m.user_id = auth.uid()
              and m.status = 'active'
              and m.role in ('owner', 'admin')
          )
        )
    );
$$;

create or replace function public.switch_organisation(p_organisation_id uuid)
returns public.organisations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_organisation public.organisations%rowtype;
  v_full_name text;
  v_email text;
begin
  if auth.uid() is null or not public.is_account_active() then
    raise exception 'An active authenticated account is required.';
  end if;

  if not public.is_platform_admin()
    and not exists (
      select 1
      from public.organisation_members m
      where m.organisation_id = p_organisation_id
        and m.user_id = auth.uid()
        and m.status = 'active'
    ) then
    raise exception 'You are not an active member of this organisation.';
  end if;

  select * into v_organisation
  from public.organisations
  where id = p_organisation_id and status = 'active';
  if not found then
    raise exception 'Organisation is not available.';
  end if;

  select
    coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(split_part(u.email, '@', 1), ''), 'User'),
    u.email
  into v_full_name, v_email
  from auth.users u
  where u.id = auth.uid();

  insert into public.profiles (id, full_name, email, active_organisation_id)
  values (auth.uid(), v_full_name, v_email, p_organisation_id)
  on conflict (id) do update
  set active_organisation_id = excluded.active_organisation_id,
      updated_at = now();

  return v_organisation;
end;
$$;

drop policy if exists "Authenticated users submit organisation applications" on public.organisations;
drop policy if exists "Organisation admins update their organisation" on public.organisations;
drop policy if exists "Platform admins manage organisations" on public.organisations;
create policy "Platform admins manage organisations"
  on public.organisations for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists "Admins manage organisation membership" on public.organisation_members;
create policy "Platform admins manage organisation membership"
  on public.organisation_members for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists "Admins manage organisation invitations" on public.organisation_invitations;
create policy "Platform admins manage organisation invitations"
  on public.organisation_invitations for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists "Admins manage organisation settings" on public.organisation_settings;
drop policy if exists "Platform admins manage organisation settings" on public.organisation_settings;
create policy "Platform admins manage organisation settings"
  on public.organisation_settings for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists "Organisation admins read organisation logos" on storage.objects;
drop policy if exists "Organisation admins upload organisation logos" on storage.objects;
drop policy if exists "Organisation admins update organisation logos" on storage.objects;
drop policy if exists "Organisation admins delete organisation logos" on storage.objects;
drop policy if exists "Organisation members read organisation logos" on storage.objects;
drop policy if exists "Platform admins read organisation logos" on storage.objects;
create policy "Organisation members read organisation logos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'organisation-logos'
    and public.is_org_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Platform admins upload organisation logos" on storage.objects;
create policy "Platform admins upload organisation logos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'organisation-logos'
    and public.is_platform_admin()
  );

drop policy if exists "Platform admins update organisation logos" on storage.objects;
create policy "Platform admins update organisation logos"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'organisation-logos'
    and public.is_platform_admin()
  )
  with check (
    bucket_id = 'organisation-logos'
    and public.is_platform_admin()
  );

drop policy if exists "Platform admins delete organisation logos" on storage.objects;
create policy "Platform admins delete organisation logos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'organisation-logos'
    and public.is_platform_admin()
  );

drop policy if exists "Users manage own profile" on public.profiles;
drop policy if exists "Users read organisation profiles" on public.profiles;
drop policy if exists "Users read own profile" on public.profiles;
drop policy if exists "Users insert own profile" on public.profiles;
drop policy if exists "Users update own profile" on public.profiles;
create policy "Users read own profile"
  on public.profiles for select
  using (auth.uid() = id);
create policy "Users update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

revoke insert, update, delete on public.profiles from authenticated;
grant update (full_name, email, organisation, assistant_name, report_tone, default_export_format, logo_path, updated_at)
  on public.profiles to authenticated;
grant select on public.profiles to authenticated;

create or replace function public.set_record_organisation_id()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_organisation_id uuid;
  v_active_organisation_id uuid;
  v_row jsonb := to_jsonb(new);
begin
  v_organisation_id := nullif(v_row ->> 'organisation_id', '')::uuid;

  case tg_table_name
    when 'messages' then
      select organisation_id into v_organisation_id
      from public.conversations
      where id = (v_row ->> 'conversation_id')::uuid;
    when 'report_versions' then
      select organisation_id into v_organisation_id
      from public.reports
      where id = (v_row ->> 'report_id')::uuid;
    when 'event_occurrences' then
      select organisation_id into v_organisation_id
      from public.event_schedules
      where id = (v_row ->> 'schedule_id')::uuid;
    when 'event_notification_jobs' then
      select organisation_id into v_organisation_id
      from public.event_occurrences
      where id = (v_row ->> 'occurrence_id')::uuid;
    when 'in_app_notifications' then
      select organisation_id into v_organisation_id
      from public.event_notification_jobs
      where id = (v_row ->> 'source_job_id')::uuid;
    else
      null;
  end case;

  if auth.uid() is not null then
    select active_organisation_id into v_active_organisation_id
    from public.profiles
    where id = auth.uid();
    if v_active_organisation_id is null or not public.is_account_active() then
      raise exception 'An active organisation workspace is required.';
    end if;
    if v_organisation_id is null then
      v_organisation_id := v_active_organisation_id;
    elsif v_organisation_id is distinct from v_active_organisation_id then
      raise exception 'The record organisation does not match the active workspace.';
    end if;
  end if;

  if v_organisation_id is null then
    raise exception 'Could not determine the organisation for this record.';
  end if;

  new := jsonb_populate_record(new, jsonb_build_object('organisation_id', v_organisation_id));
  return new;
end;
$$;

drop trigger if exists set_activities_organisation_id on public.activities;
create trigger set_activities_organisation_id before insert on public.activities
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_reports_organisation_id on public.reports;
create trigger set_reports_organisation_id before insert on public.reports
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_report_versions_organisation_id on public.report_versions;
create trigger set_report_versions_organisation_id before insert on public.report_versions
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_conversations_organisation_id on public.conversations;
create trigger set_conversations_organisation_id before insert on public.conversations
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_messages_organisation_id on public.messages;
create trigger set_messages_organisation_id before insert on public.messages
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_assistant_actions_organisation_id on public.assistant_pending_actions;
create trigger set_assistant_actions_organisation_id before insert on public.assistant_pending_actions
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_notifications_organisation_id on public.in_app_notifications;
create trigger set_notifications_organisation_id before insert on public.in_app_notifications
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_event_schedules_organisation_id on public.event_schedules;
create trigger set_event_schedules_organisation_id before insert on public.event_schedules
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_event_occurrences_organisation_id on public.event_occurrences;
create trigger set_event_occurrences_organisation_id before insert on public.event_occurrences
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_event_jobs_organisation_id on public.event_notification_jobs;
create trigger set_event_jobs_organisation_id before insert on public.event_notification_jobs
  for each row execute function public.set_record_organisation_id();
drop trigger if exists set_push_subscriptions_organisation_id on public.push_subscriptions;
create trigger set_push_subscriptions_organisation_id before insert on public.push_subscriptions
  for each row execute function public.set_record_organisation_id();

create or replace function public.sync_event_occurrences(p_schedule_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_schedule public.event_schedules%rowtype;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null and auth.role() <> 'service_role' then
    raise exception 'Sign in to sync event occurrences.';
  end if;

  select * into v_schedule
  from public.event_schedules
  where id = p_schedule_id;
  if not found then
    raise exception 'The event schedule was not found.';
  end if;

  if v_user_id is not null then
    if v_schedule.user_id <> v_user_id
      or not public.is_org_member(v_schedule.organisation_id) then
      raise exception 'This event schedule is not available in the active workspace.';
    end if;
  else
    v_user_id := v_schedule.user_id;
  end if;

  return public._sync_event_occurrences(p_schedule_id, v_user_id);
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
  if auth.uid() is null or not public.is_account_active() then
    raise exception 'Sign in with an active account before confirming this activity.';
  end if;
  if jsonb_typeof(p_activity) <> 'object' then
    raise exception 'The activity preview is invalid.';
  end if;

  select * into v_occurrence
  from public.event_occurrences
  where id = p_occurrence_id
    and user_id = auth.uid()
    and public.is_org_member(organisation_id)
  for update;
  if not found then
    raise exception 'This event occurrence is not available in the active workspace.';
  end if;

  select id, status into v_activity_id, v_activity_status
  from public.activities
  where event_occurrence_id = p_occurrence_id
    and user_id = auth.uid()
    and organisation_id = v_occurrence.organisation_id;
  if v_activity_id is not null then
    if v_activity_status <> 'confirmed' then
      raise exception 'The linked Activity History record is not confirmed.';
    end if;
    perform set_config('iac.confirming_event_occurrence', 'true', true);
    update public.event_occurrences
    set status = 'completed', last_outcome = 'happened', updated_at = now()
    where id = p_occurrence_id
      and user_id = auth.uid()
      and organisation_id = v_occurrence.organisation_id;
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
    user_id, organisation_id, title, category, facility, description, activity_date,
    start_time, end_time, participants, organisation, challenges,
    additional_notes, status, event_occurrence_id
  )
  values (
    auth.uid(), v_occurrence.organisation_id, v_title, v_category,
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
  where id = p_occurrence_id
    and user_id = auth.uid()
    and organisation_id = v_occurrence.organisation_id;

  return v_activity_id;
end;
$$;

create or replace function public.guard_activity_occurrence_link()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_active_organisation_id uuid;
  v_occurrence_organisation_id uuid;
begin
  if tg_op = 'UPDATE' and new.event_occurrence_id is not distinct from old.event_occurrence_id then
    return new;
  end if;
  if new.event_occurrence_id is null then
    return new;
  end if;
  if current_setting('iac.confirming_event_occurrence', true) is distinct from 'true'
    or new.user_id is distinct from auth.uid() then
    raise exception 'Link scheduled activities through the occurrence confirmation workflow.';
  end if;

  select active_organisation_id into v_active_organisation_id
  from public.profiles
  where id = auth.uid();
  select organisation_id into v_occurrence_organisation_id
  from public.event_occurrences
  where id = new.event_occurrence_id
    and user_id = auth.uid();
  if v_occurrence_organisation_id is null
    or v_occurrence_organisation_id is distinct from v_active_organisation_id
    or (new.organisation_id is not null and new.organisation_id is distinct from v_active_organisation_id) then
    raise exception 'The scheduled occurrence is not in the active organisation workspace.';
  end if;
  return new;
end;
$$;

