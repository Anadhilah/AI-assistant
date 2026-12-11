alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

insert into public.profiles (id, full_name, email, must_change_password)
select
  u.id,
  coalesce(
    nullif(u.raw_user_meta_data ->> 'full_name', ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'User'
  ),
  u.email,
  false
from auth.users u
on conflict (id) do nothing;

alter table public.profiles
  alter column must_change_password set default true;

create or replace function public.create_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, full_name, email, must_change_password)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'User'
    ),
    new.email,
    true
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists create_profile_for_auth_user on auth.users;
create trigger create_profile_for_auth_user
  after insert on auth.users
  for each row execute function public.create_profile_for_auth_user();

create or replace function public.is_account_active()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select account_status = 'active' and not must_change_password
    from public.profiles
    where id = auth.uid()
  ), false);
$$;

create or replace function public.get_platform_admin_overview()
returns table (
  organisation_id uuid,
  name text,
  slug text,
  organisation_type text,
  status text,
  created_at timestamptz,
  active_members bigint,
  activity_count bigint,
  report_count bigint,
  upcoming_event_count bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Platform administrator access is required.';
  end if;

  return query
  select
    o.id,
    o.name,
    o.slug,
    o.organisation_type,
    o.status,
    o.created_at,
    (select count(*) from public.organisation_members m
      where m.organisation_id = o.id and m.status = 'active'),
    (select count(*) from public.activities a
      where a.organisation_id = o.id),
    (select count(*) from public.reports r
      where r.organisation_id = o.id),
    (select count(*) from public.event_occurrences e
      where e.organisation_id = o.id and e.status = 'scheduled' and e.starts_at > now())
  from public.organisations o
  order by o.created_at desc, o.name;
end;
$$;

revoke all on function public.get_platform_admin_overview() from public, anon;
grant execute on function public.get_platform_admin_overview() to authenticated;
