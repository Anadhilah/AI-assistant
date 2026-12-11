-- Stage 1: multi-organisation database foundation

create table if not exists public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  organisation_type text not null default 'organisation',
  official_email text,
  contact_phone text,
  address text,
  website text,
  logo_path text,
  primary_color text not null default '#2f63d4',
  secondary_color text not null default '#1f2937',
  accent_color text not null default '#22a06b',
  status text not null default 'active'
    check (status in ('active', 'suspended')),
  subscription_status text not null default 'free'
    check (subscription_status in ('free', 'trial', 'active', 'past_due', 'cancelled')),
  subscription_plan text not null default 'free',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organisation_members (
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member'
    check (role in ('owner', 'admin', 'member', 'viewer')),
  status text not null default 'active'
    check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organisation_id, user_id)
);

create table if not exists public.organisation_invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  email text not null,
  role text not null default 'member'
    check (role in ('owner', 'admin', 'member', 'viewer')),
  invited_by uuid not null references auth.users(id),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  token_hash text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (organisation_id, email)
);

create table if not exists public.organisation_settings (
  organisation_id uuid primary key references public.organisations(id) on delete cascade,
  report_tone text not null default 'Professional'
    check (report_tone in ('Professional', 'Formal', 'Concise')),
  default_export_format text not null default 'pdf'
    check (default_export_format in ('pdf', 'docx')),
  assistant_name text not null default 'Organisation Assistant'
    check (char_length(btrim(assistant_name)) between 1 and 80),
  timezone text not null default 'UTC',
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists active_organisation_id uuid references public.organisations(id),
  add column if not exists platform_role text
    check (platform_role is null or platform_role in ('super_admin'));

insert into public.organisations (
  name, slug, organisation_type, official_email, status, subscription_status, primary_color, secondary_color
)
values (
  'Ghana-Korea Information Access Center',
  'iac',
  'Information Access Center',
  null,
  'active',
  'free',
  '#2f63d4',
  '#1f2937'
)
on conflict (slug) do nothing;

insert into public.organisation_settings (organisation_id)
select id from public.organisations where slug = 'iac'
on conflict (organisation_id) do nothing;

do $$
declare
  v_iac_id uuid;
begin
  select id into v_iac_id from public.organisations where slug = 'iac';

  insert into public.organisation_members (organisation_id, user_id, role, status)
  select v_iac_id, u.id, 'admin', 'active'
  from (
    select id from public.profiles
    union
    select user_id as id from public.activities
    union
    select user_id as id from public.reports
    union
    select user_id as id from public.conversations
    union
    select user_id as id from public.event_schedules
  ) u
  on conflict (organisation_id, user_id) do nothing;

  update public.profiles
  set active_organisation_id = coalesce(active_organisation_id, v_iac_id),
      updated_at = now()
  where active_organisation_id is null;
end;
$$;

-- Backfill organisation-owned tables. Existing records belong to IAC.
alter table public.activities add column if not exists organisation_id uuid references public.organisations(id);
alter table public.reports add column if not exists organisation_id uuid references public.organisations(id);
alter table public.report_versions add column if not exists organisation_id uuid references public.organisations(id);
alter table public.conversations add column if not exists organisation_id uuid references public.organisations(id);
alter table public.messages add column if not exists organisation_id uuid references public.organisations(id);
alter table public.assistant_pending_actions add column if not exists organisation_id uuid references public.organisations(id);
alter table public.in_app_notifications add column if not exists organisation_id uuid references public.organisations(id);
alter table public.event_schedules add column if not exists organisation_id uuid references public.organisations(id);
alter table public.event_occurrences add column if not exists organisation_id uuid references public.organisations(id);
alter table public.event_notification_jobs add column if not exists organisation_id uuid references public.organisations(id);
alter table public.push_subscriptions add column if not exists organisation_id uuid references public.organisations(id);

do $$
declare
  v_iac_id uuid;
begin
  select id into v_iac_id from public.organisations where slug = 'iac';
  update public.activities set organisation_id = v_iac_id where organisation_id is null;
  update public.reports set organisation_id = v_iac_id where organisation_id is null;
  update public.report_versions rv
  set organisation_id = r.organisation_id
  from public.reports r
  where rv.report_id = r.id and rv.organisation_id is null;
  update public.conversations set organisation_id = v_iac_id where organisation_id is null;
  update public.messages m
  set organisation_id = c.organisation_id
  from public.conversations c
  where m.conversation_id = c.id and m.organisation_id is null;
  update public.assistant_pending_actions set organisation_id = v_iac_id where organisation_id is null;
  update public.in_app_notifications set organisation_id = v_iac_id where organisation_id is null;
  update public.event_schedules set organisation_id = v_iac_id where organisation_id is null;
  update public.event_occurrences eo
  set organisation_id = es.organisation_id
  from public.event_schedules es
  where eo.schedule_id = es.id and eo.organisation_id is null;
  update public.event_notification_jobs ej
  set organisation_id = eo.organisation_id
  from public.event_occurrences eo
  where ej.occurrence_id = eo.id and ej.organisation_id is null;
  update public.push_subscriptions set organisation_id = v_iac_id where organisation_id is null;
end;
$$;

alter table public.activities alter column organisation_id set not null;
alter table public.reports alter column organisation_id set not null;
alter table public.report_versions alter column organisation_id set not null;
alter table public.conversations alter column organisation_id set not null;
alter table public.messages alter column organisation_id set not null;
alter table public.assistant_pending_actions alter column organisation_id set not null;
alter table public.in_app_notifications alter column organisation_id set not null;
alter table public.event_schedules alter column organisation_id set not null;
alter table public.event_occurrences alter column organisation_id set not null;
alter table public.event_notification_jobs alter column organisation_id set not null;
alter table public.push_subscriptions alter column organisation_id set not null;

create index if not exists organisations_status_idx on public.organisations(status);
create index if not exists organisation_members_user_status_idx
  on public.organisation_members(user_id, status);
create index if not exists organisation_invitations_email_status_idx
  on public.organisation_invitations(email, status);
create index if not exists activities_org_date_idx
  on public.activities(organisation_id, activity_date desc);
create index if not exists reports_org_period_idx
  on public.reports(organisation_id, period_start, period_end);
create index if not exists conversations_org_date_idx
  on public.conversations(organisation_id, conversation_date desc);
create index if not exists event_schedules_org_status_idx
  on public.event_schedules(organisation_id, status, start_date);
create index if not exists event_occurrences_org_start_idx
  on public.event_occurrences(organisation_id, starts_at desc);
create index if not exists notifications_org_unread_idx
  on public.in_app_notifications(organisation_id, created_at desc)
  where read_at is null;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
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
  select public.is_platform_admin()
    or exists (
      select 1
      from public.organisation_members m
      join public.organisations o on o.id = m.organisation_id
      join public.profiles p on p.id = auth.uid()
      where m.organisation_id = p_organisation_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and o.status = 'active'
        and p.active_organisation_id = p_organisation_id
    );
$$;

create or replace function public.is_org_member_any(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_platform_admin()
    or exists (
      select 1
      from public.organisation_members m
      join public.organisations o on o.id = m.organisation_id
      where m.organisation_id = p_organisation_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and o.status = 'active'
    );
$$;

create or replace function public.is_org_admin(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_platform_admin()
    or exists (
      select 1
      from public.organisation_members m
      join public.profiles p on p.id = auth.uid()
      where m.organisation_id = p_organisation_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('owner', 'admin')
        and p.active_organisation_id = p_organisation_id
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
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;
  if not public.is_org_member_any(p_organisation_id) then
    raise exception 'You are not an active member of this organisation.';
  end if;
  select * into v_organisation
  from public.organisations
  where id = p_organisation_id
    and status = 'active';
  if not found then
    raise exception 'Organisation is not available.';
  end if;
  update public.profiles
  set active_organisation_id = p_organisation_id,
      updated_at = now()
  where id = auth.uid();
  return v_organisation;
end;
$$;

grant execute on function public.switch_organisation(uuid) to authenticated;

-- Storage for organisation logos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'organisation-logos',
  'organisation-logos',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Organisation admins read organisation logos" on storage.objects;
create policy "Organisation admins read organisation logos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'organisation-logos'
    and public.is_org_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Organisation admins upload organisation logos" on storage.objects;
create policy "Organisation admins upload organisation logos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'organisation-logos'
    and public.is_org_admin((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Organisation admins update organisation logos" on storage.objects;
create policy "Organisation admins update organisation logos"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'organisation-logos'
    and public.is_org_admin((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'organisation-logos'
    and public.is_org_admin((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Organisation admins delete organisation logos" on storage.objects;
create policy "Organisation admins delete organisation logos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'organisation-logos'
    and public.is_org_admin((storage.foldername(name))[1]::uuid)
  );

alter table public.organisations enable row level security;
alter table public.organisation_members enable row level security;
alter table public.organisation_invitations enable row level security;
alter table public.organisation_settings enable row level security;

drop policy if exists "Users read their organisations" on public.organisations;
create policy "Users read their organisations"
  on public.organisations for select
  using (public.is_org_member_any(id));

drop policy if exists "Platform admins manage organisations" on public.organisations;
create policy "Platform admins manage organisations"
  on public.organisations for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists "Organisation admins update their organisation" on public.organisations;
drop policy if exists "Authenticated users submit organisation applications" on public.organisations;

drop policy if exists "Members read organisation membership" on public.organisation_members;
create policy "Members read organisation membership"
  on public.organisation_members for select
  using (public.is_org_member_any(organisation_id));

drop policy if exists "Admins manage organisation membership" on public.organisation_members;
create policy "Admins manage organisation membership"
  on public.organisation_members for all
  using (public.is_org_admin(organisation_id))
  with check (public.is_org_admin(organisation_id));

drop policy if exists "Admins manage organisation invitations" on public.organisation_invitations;
create policy "Admins manage organisation invitations"
  on public.organisation_invitations for all
  using (public.is_org_admin(organisation_id))
  with check (public.is_org_admin(organisation_id));

drop policy if exists "Members read organisation settings" on public.organisation_settings;
create policy "Members read organisation settings"
  on public.organisation_settings for select
  using (public.is_org_member(organisation_id));

drop policy if exists "Admins manage organisation settings" on public.organisation_settings;
create policy "Admins manage organisation settings"
  on public.organisation_settings for all
  using (public.is_org_admin(organisation_id))
  with check (public.is_org_admin(organisation_id));

grant select on public.organisations,
  public.organisation_members,
  public.organisation_invitations,
  public.organisation_settings to authenticated;
grant insert, update, delete on public.organisation_members,
  public.organisation_invitations,
  public.organisation_settings to authenticated;
grant insert, update on public.organisations to authenticated;

-- Replace owner-only organisation record policies with tenant-aware policies.
drop policy if exists "Users manage own activities" on public.activities;
drop policy if exists "Organisation members read activities" on public.activities;
drop policy if exists "Users create organisation activities" on public.activities;
drop policy if exists "Users update organisation activities" on public.activities;
drop policy if exists "Users delete organisation activities" on public.activities;
create policy "Organisation members read activities"
  on public.activities for select
  using (public.is_org_member(organisation_id));
create policy "Users create organisation activities"
  on public.activities for insert
  with check (
    public.is_org_member(organisation_id)
    and user_id = auth.uid()
  );
create policy "Users update organisation activities"
  on public.activities for update
  using (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  )
  with check (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  );
create policy "Users delete organisation activities"
  on public.activities for delete
  using (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  );

drop policy if exists "Users manage own reports" on public.reports;
drop policy if exists "Organisation members read reports" on public.reports;
drop policy if exists "Users create organisation reports" on public.reports;
drop policy if exists "Users update organisation reports" on public.reports;
drop policy if exists "Users delete organisation reports" on public.reports;
create policy "Organisation members read reports"
  on public.reports for select
  using (public.is_org_member(organisation_id));
create policy "Users create organisation reports"
  on public.reports for insert
  with check (public.is_org_member(organisation_id) and user_id = auth.uid());
create policy "Users update organisation reports"
  on public.reports for update
  using (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  )
  with check (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  );
create policy "Users delete organisation reports"
  on public.reports for delete
  using (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  );

drop policy if exists "Users manage own conversations" on public.conversations;
drop policy if exists "Users manage organisation conversations" on public.conversations;
create policy "Users manage organisation conversations"
  on public.conversations for all
  using (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  )
  with check (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  );

drop policy if exists "Users manage own messages" on public.messages;
drop policy if exists "Users manage organisation messages" on public.messages;
create policy "Users manage organisation messages"
  on public.messages for all
  using (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  )
  with check (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  );

drop policy if exists "Users read own assistant actions" on public.assistant_pending_actions;
drop policy if exists "Users create own assistant actions" on public.assistant_pending_actions;
drop policy if exists "Users update own assistant action status" on public.assistant_pending_actions;
drop policy if exists "Users manage organisation assistant actions" on public.assistant_pending_actions;
create policy "Users manage organisation assistant actions"
  on public.assistant_pending_actions for all
  using (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  )
  with check (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  );

drop policy if exists "Users read own in-app notifications" on public.in_app_notifications;
drop policy if exists "Users mark own in-app notifications read" on public.in_app_notifications;
drop policy if exists "Users read organisation notifications" on public.in_app_notifications;
drop policy if exists "Users update organisation notifications" on public.in_app_notifications;
create policy "Users read organisation notifications"
  on public.in_app_notifications for select
  using (public.is_org_member(organisation_id) and user_id = auth.uid());
create policy "Users update organisation notifications"
  on public.in_app_notifications for update
  using (public.is_org_member(organisation_id) and user_id = auth.uid())
  with check (public.is_org_member(organisation_id) and user_id = auth.uid());

drop policy if exists "Users manage own event schedules" on public.event_schedules;
drop policy if exists "Users read own event schedules" on public.event_schedules;
drop policy if exists "Users create own event schedules" on public.event_schedules;
drop policy if exists "Users update own event schedules" on public.event_schedules;
drop policy if exists "Organisation members read event schedules" on public.event_schedules;
drop policy if exists "Users create organisation event schedules" on public.event_schedules;
drop policy if exists "Users update organisation event schedules" on public.event_schedules;
create policy "Organisation members read event schedules"
  on public.event_schedules for select
  using (public.is_org_member(organisation_id));
create policy "Users create organisation event schedules"
  on public.event_schedules for insert
  with check (public.is_org_member(organisation_id) and user_id = auth.uid());
create policy "Users update organisation event schedules"
  on public.event_schedules for update
  using (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  )
  with check (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  );

drop policy if exists "Users manage own event occurrences" on public.event_occurrences;
drop policy if exists "Users read own event occurrences" on public.event_occurrences;
drop policy if exists "Users update own event occurrences" on public.event_occurrences;
drop policy if exists "Organisation members read event occurrences" on public.event_occurrences;
drop policy if exists "Users update organisation event occurrences" on public.event_occurrences;
create policy "Organisation members read event occurrences"
  on public.event_occurrences for select
  using (public.is_org_member(organisation_id));
create policy "Users update organisation event occurrences"
  on public.event_occurrences for update
  using (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  )
  with check (
    public.is_org_member(organisation_id)
    and (user_id = auth.uid() or public.is_org_admin(organisation_id))
  );

drop policy if exists "Users manage own push subscriptions" on public.push_subscriptions;
drop policy if exists "Users manage organisation push subscriptions" on public.push_subscriptions;
create policy "Users manage organisation push subscriptions"
  on public.push_subscriptions for all
  using (public.is_org_member(organisation_id) and user_id = auth.uid())
  with check (public.is_org_member(organisation_id) and user_id = auth.uid());

drop policy if exists "Users manage report versions" on public.report_versions;
drop policy if exists "Organisation members read report versions" on public.report_versions;
drop policy if exists "Users manage organisation report versions" on public.report_versions;
create policy "Organisation members read report versions"
  on public.report_versions for select
  using (public.is_org_member(organisation_id));
create policy "Users manage organisation report versions"
  on public.report_versions for all
  using (
    public.is_org_member(organisation_id)
    and exists (
      select 1
      from public.reports r
      where r.id = report_id
        and (r.user_id = auth.uid() or public.is_org_admin(r.organisation_id))
    )
  )
  with check (
    public.is_org_member(organisation_id)
    and exists (
      select 1
      from public.reports r
      where r.id = report_id
        and (r.user_id = auth.uid() or public.is_org_admin(r.organisation_id))
    )
  );

drop policy if exists "Users read organisation profiles" on public.profiles;
create policy "Users read organisation profiles"
  on public.profiles for select
  using (
    auth.uid() = id
    or exists (
      select 1
      from public.organisation_members viewer
      join public.organisation_members peer
        on peer.organisation_id = viewer.organisation_id
      where viewer.user_id = auth.uid()
        and viewer.status = 'active'
        and peer.user_id = profiles.id
        and peer.status = 'active'
    )
  );

