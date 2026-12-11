alter table public.profiles
  alter column organisation set default 'Organisation',
  alter column assistant_name set default 'Organisation Assistant';

alter table public.organisations
  add column if not exists report_heading text not null default 'Activity Report';

alter table public.organisation_settings
  add column if not exists organisation_context text not null default '',
  add column if not exists report_structure text not null default 'Executive summary
Activities
Outcomes
Challenges
Items needing confirmation',
  add column if not exists terminology text not null default '',
  add column if not exists report_guidance text not null default '';

with latest_profile_preferences as (
  select distinct on (active_organisation_id)
    active_organisation_id,
    assistant_name,
    report_tone,
    default_export_format
  from public.profiles
  where active_organisation_id is not null
  order by active_organisation_id, updated_at desc
)
update public.organisation_settings settings
set assistant_name = case
      when preferences.assistant_name = 'IAC Assistant' then 'Organisation Assistant'
      else preferences.assistant_name
    end,
    report_tone = preferences.report_tone,
    default_export_format = preferences.default_export_format,
    updated_at = now()
from latest_profile_preferences preferences
where settings.organisation_id = preferences.active_organisation_id;

drop policy if exists "Platform admins manage organisations" on public.organisations;
create policy "Platform admins manage organisations"
  on public.organisations for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());
create policy "Organisation admins update their organisation"
  on public.organisations for update
  using (public.is_org_admin(id))
  with check (public.is_org_admin(id));

revoke insert, update, delete on public.organisations from authenticated;
grant update (
  name, organisation_type, official_email, contact_phone, address, website,
  logo_path, report_heading, primary_color, secondary_color, accent_color, updated_at
) on public.organisations to authenticated;

drop policy if exists "Platform admins manage organisation settings" on public.organisation_settings;
drop policy if exists "Admins manage organisation settings" on public.organisation_settings;
create policy "Platform admins manage organisation settings"
  on public.organisation_settings for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());
create policy "Organisation admins manage organisation settings"
  on public.organisation_settings for all
  using (public.is_org_admin(organisation_id))
  with check (public.is_org_admin(organisation_id));

drop policy if exists "Platform admins manage organisation membership" on public.organisation_members;
drop policy if exists "Admins manage organisation membership" on public.organisation_members;
create policy "Platform admins manage organisation membership"
  on public.organisation_members for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());
create policy "Organisation admins add non-owner members"
  on public.organisation_members for insert
  with check (
    public.is_org_admin(organisation_id)
    and role in ('admin', 'member', 'viewer')
  );
create policy "Organisation admins update non-owner members"
  on public.organisation_members for update
  using (public.is_org_admin(organisation_id) and role <> 'owner')
  with check (
    public.is_org_admin(organisation_id)
    and role in ('admin', 'member', 'viewer')
  );
create policy "Organisation admins remove non-owner members"
  on public.organisation_members for delete
  using (public.is_org_admin(organisation_id) and role <> 'owner');

create or replace function public.ensure_active_organisation_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_other_admins integer;
begin
  if auth.uid() is null or public.is_platform_admin() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if old.status = 'active'
    and old.role in ('owner', 'admin')
    and (
      tg_op = 'DELETE'
      or new.status <> 'active'
      or new.role not in ('owner', 'admin')
      or new.organisation_id is distinct from old.organisation_id
    ) then
    select count(*) into v_other_admins
    from public.organisation_members m
    where m.organisation_id = old.organisation_id
      and m.user_id <> old.user_id
      and m.status = 'active'
      and m.role in ('owner', 'admin');
    if v_other_admins = 0 then
      raise exception 'Keep at least one active organisation owner or administrator.';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists ensure_active_organisation_admin on public.organisation_members;
create trigger ensure_active_organisation_admin
  before update or delete on public.organisation_members
  for each row execute function public.ensure_active_organisation_admin();

create or replace function public.is_org_contributor(p_organisation_id uuid)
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
              and m.role in ('owner', 'admin', 'member')
          )
        )
    );
$$;

create or replace function public.add_organisation_member(p_email text, p_role text default 'member')
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_organisation_id uuid;
  v_user_id uuid;
  v_member_id uuid;
begin
  if auth.uid() is null or not public.is_account_active() then
    raise exception 'An active authenticated account is required.';
  end if;

  select active_organisation_id into v_organisation_id
  from public.profiles
  where id = auth.uid();

  if v_organisation_id is null or not public.is_org_admin(v_organisation_id) then
    raise exception 'Organisation administrator access is required.';
  end if;
  if p_role not in ('admin', 'member', 'viewer') then
    raise exception 'Choose admin, member, or viewer for the new membership.';
  end if;
  if nullif(btrim(p_email), '') is null then
    raise exception 'Enter the email address of an existing Supabase account.';
  end if;

  select id into v_user_id
  from auth.users
  where lower(email) = lower(btrim(p_email))
  limit 1;
  if v_user_id is null then
    raise exception 'No Supabase account exists for that email. Ask the platform administrator to create the account first.';
  end if;

  insert into public.profiles (id, full_name, email)
  select
    u.id,
    coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(split_part(u.email, '@', 1), ''), 'User'),
    u.email
  from auth.users u
  where u.id = v_user_id
  on conflict (id) do nothing;

  insert into public.organisation_members (organisation_id, user_id, role, status)
  values (v_organisation_id, v_user_id, p_role, 'active')
  on conflict (organisation_id, user_id) do update
    set role = excluded.role, status = 'active', updated_at = now()
    where public.organisation_members.role <> 'owner'
  returning user_id into v_member_id;

  if v_member_id is null then
    raise exception 'Owner memberships can only be changed by the platform administrator.';
  end if;
  return v_member_id;
end;
$$;

revoke all on function public.add_organisation_member(text, text) from public, anon;
grant execute on function public.add_organisation_member(text, text) to authenticated;

drop policy if exists "Users create organisation activities" on public.activities;
drop policy if exists "Users update organisation activities" on public.activities;
drop policy if exists "Users delete organisation activities" on public.activities;
create policy "Users create organisation activities"
  on public.activities for insert
  with check (public.is_org_contributor(organisation_id) and user_id = auth.uid());
create policy "Users update organisation activities"
  on public.activities for update
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)))
  with check (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));
create policy "Users delete organisation activities"
  on public.activities for delete
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));

drop policy if exists "Users create organisation reports" on public.reports;
drop policy if exists "Users update organisation reports" on public.reports;
drop policy if exists "Users delete organisation reports" on public.reports;
create policy "Users create organisation reports"
  on public.reports for insert
  with check (public.is_org_contributor(organisation_id) and user_id = auth.uid());
create policy "Users update organisation reports"
  on public.reports for update
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)))
  with check (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));
create policy "Users delete organisation reports"
  on public.reports for delete
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));

drop policy if exists "Users manage organisation conversations" on public.conversations;
create policy "Organisation members read conversations"
  on public.conversations for select
  using (public.is_org_member(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));
create policy "Contributors create organisation conversations"
  on public.conversations for insert
  with check (public.is_org_contributor(organisation_id) and user_id = auth.uid());
create policy "Contributors update organisation conversations"
  on public.conversations for update
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)))
  with check (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));
create policy "Contributors delete organisation conversations"
  on public.conversations for delete
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));

drop policy if exists "Users manage organisation messages" on public.messages;
create policy "Organisation members read messages"
  on public.messages for select
  using (public.is_org_member(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));
create policy "Contributors create organisation messages"
  on public.messages for insert
  with check (public.is_org_contributor(organisation_id) and user_id = auth.uid());
create policy "Contributors update organisation messages"
  on public.messages for update
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)))
  with check (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));
create policy "Contributors delete organisation messages"
  on public.messages for delete
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));

drop policy if exists "Users manage organisation assistant actions" on public.assistant_pending_actions;
create policy "Users read organisation assistant actions"
  on public.assistant_pending_actions for select
  using (public.is_org_member(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));
create policy "Contributors create organisation assistant actions"
  on public.assistant_pending_actions for insert
  with check (public.is_org_contributor(organisation_id) and user_id = auth.uid());
create policy "Contributors update organisation assistant actions"
  on public.assistant_pending_actions for update
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)))
  with check (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));

drop policy if exists "Users create organisation event schedules" on public.event_schedules;
drop policy if exists "Users update organisation event schedules" on public.event_schedules;
create policy "Users create organisation event schedules"
  on public.event_schedules for insert
  with check (public.is_org_contributor(organisation_id) and user_id = auth.uid());
create policy "Users update organisation event schedules"
  on public.event_schedules for update
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)))
  with check (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));

drop policy if exists "Users update organisation event occurrences" on public.event_occurrences;
create policy "Users update organisation event occurrences"
  on public.event_occurrences for update
  using (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)))
  with check (public.is_org_contributor(organisation_id) and (user_id = auth.uid() or public.is_org_admin(organisation_id)));

drop policy if exists "Users manage organisation push subscriptions" on public.push_subscriptions;
create policy "Contributors manage organisation push subscriptions"
  on public.push_subscriptions for all
  using (public.is_org_contributor(organisation_id) and user_id = auth.uid())
  with check (public.is_org_contributor(organisation_id) and user_id = auth.uid());

drop policy if exists "Organisation members read report versions" on public.report_versions;
drop policy if exists "Users manage organisation report versions" on public.report_versions;
create policy "Organisation members read report versions"
  on public.report_versions for select
  using (public.is_org_member(organisation_id));
create policy "Contributors create organisation report versions"
  on public.report_versions for insert
  with check (
    public.is_org_contributor(organisation_id)
    and exists (
      select 1 from public.reports r
      where r.id = report_id and r.organisation_id = report_versions.organisation_id
        and (r.user_id = auth.uid() or public.is_org_admin(r.organisation_id))
    )
  );
create policy "Contributors update organisation report versions"
  on public.report_versions for update
  using (
    public.is_org_contributor(organisation_id)
    and exists (
      select 1 from public.reports r
      where r.id = report_id and r.organisation_id = report_versions.organisation_id
        and (r.user_id = auth.uid() or public.is_org_admin(r.organisation_id))
    )
  )
  with check (
    public.is_org_contributor(organisation_id)
    and exists (
      select 1 from public.reports r
      where r.id = report_id and r.organisation_id = report_versions.organisation_id
        and (r.user_id = auth.uid() or public.is_org_admin(r.organisation_id))
    )
  );
create policy "Contributors delete organisation report versions"
  on public.report_versions for delete
  using (
    public.is_org_contributor(organisation_id)
    and exists (
      select 1 from public.reports r
      where r.id = report_id and r.organisation_id = organisation_id
        and (r.user_id = auth.uid() or public.is_org_admin(r.organisation_id))
    )
  );

drop policy if exists "Organisation members read organisation logos" on storage.objects;
drop policy if exists "Platform admins upload organisation logos" on storage.objects;
drop policy if exists "Platform admins update organisation logos" on storage.objects;
drop policy if exists "Platform admins delete organisation logos" on storage.objects;
drop policy if exists "Organisation admins read organisation logos" on storage.objects;
drop policy if exists "Organisation admins upload organisation logos" on storage.objects;
drop policy if exists "Organisation admins update organisation logos" on storage.objects;
drop policy if exists "Organisation admins delete organisation logos" on storage.objects;
create policy "Organisation members read organisation logos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'organisation-logos'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_org_member((storage.foldername(name))[1]::uuid)
  );
create policy "Organisation admins upload organisation logos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'organisation-logos'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_org_admin((storage.foldername(name))[1]::uuid)
  );
create policy "Organisation admins update organisation logos"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'organisation-logos'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_org_admin((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'organisation-logos'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_org_admin((storage.foldername(name))[1]::uuid)
  );
create policy "Organisation admins delete organisation logos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'organisation-logos'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_org_admin((storage.foldername(name))[1]::uuid)
  );

create or replace function public.is_profile_in_active_organisation(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_account_active()
    and exists (
      select 1
      from public.profiles viewer_profile
      join public.organisation_members viewer
        on viewer.organisation_id = viewer_profile.active_organisation_id
      join public.organisation_members peer
        on peer.organisation_id = viewer.organisation_id
      where viewer_profile.id = auth.uid()
        and viewer_profile.account_status = 'active'
        and viewer.status = 'active'
        and peer.user_id = p_profile_id
        and peer.status = 'active'
    );
$$;

revoke all on function public.is_profile_in_active_organisation(uuid) from public, anon;
grant execute on function public.is_profile_in_active_organisation(uuid) to authenticated;

drop policy if exists "Users read organisation profiles" on public.profiles;
create policy "Users read organisation profiles"
  on public.profiles for select
  using (auth.uid() = id or public.is_profile_in_active_organisation(id));
