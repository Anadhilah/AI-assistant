create extension if not exists "pgcrypto";

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text,
  organisation text not null default 'Ghana-Korea Information Access Center',
  assistant_name text not null default 'IAC Assistant'
    check (char_length(btrim(assistant_name)) between 1 and 80),
  report_tone text not null default 'Professional'
    check (report_tone in ('Professional', 'Formal', 'Concise')),
  default_export_format text not null default 'pdf'
    check (default_export_format in ('pdf', 'docx')),
  logo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  conversation_type text not null default 'daily_log'
    check (conversation_type in ('daily_log', 'application_assistant')),
  conversation_date date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists assistant_pending_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_type text not null check (action_type in (
    'create_activity', 'update_activity', 'archive_activity', 'delete_activity',
    'create_event_schedule', 'update_event_schedule', 'cancel_event_schedule',
    'reschedule_event_occurrence', 'cancel_event_occurrence',
    'save_report', 'revise_report', 'approve_report'
  )),
  arguments jsonb not null check (jsonb_typeof(arguments) = 'object'),
  preview jsonb not null default '{}'::jsonb check (jsonb_typeof(preview) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'applied', 'cancelled', 'expired')),
  result jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  applied_at timestamptz
);

create table if not exists in_app_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_job_id uuid not null unique,
  kind text not null check (kind in ('reminder', 'follow_up')),
  title text not null,
  body text not null,
  url text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

alter table conversations add column if not exists conversation_date date;
update conversations
set conversation_date = (created_at at time zone 'UTC')::date
where conversation_date is null;
alter table conversations alter column conversation_date set default current_date;
alter table conversations alter column conversation_date set not null;

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null,
  provider text,
  model text,
  created_at timestamptz not null default now()
);

alter table messages add column if not exists provider text;
alter table messages add column if not exists model text;

create table if not exists activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  category text not null,
  facility text,
  description text,
  activity_date date not null,
  start_time time,
  end_time time,
  participants integer check (participants is null or participants >= 0),
  organisation text,
  challenges text,
  additional_notes text,
  assistant_action_id uuid unique,
  status text not null default 'draft' check (status in ('draft','confirmed','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  period_start date not null,
  period_end date not null,
  content jsonb not null default '{}',
  assistant_action_id uuid unique,
  status text not null default 'draft' check (status in ('draft','approved','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists report_versions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references reports(id) on delete cascade,
  version_number integer not null,
  content jsonb not null,
  created_at timestamptz not null default now(),
  unique (report_id, version_number)
);

create index if not exists activities_user_date_idx on activities(user_id, activity_date desc);
create index if not exists activities_category_idx on activities(category);
create index if not exists activities_facility_idx on activities(facility);
create index if not exists conversations_user_date_idx on conversations(user_id, conversation_date desc);
create index if not exists conversations_user_type_updated_idx
  on conversations(user_id, conversation_type, updated_at desc);
create index if not exists assistant_pending_actions_user_status_idx
  on assistant_pending_actions(user_id, status, created_at desc);
create index if not exists in_app_notifications_user_unread_idx
  on in_app_notifications(user_id, created_at desc)
  where read_at is null;
create index if not exists messages_conversation_idx on messages(conversation_id, created_at);
create index if not exists reports_user_period_idx on reports(user_id, period_start, period_end);

alter table profiles enable row level security;
alter table conversations enable row level security;
alter table assistant_pending_actions enable row level security;
alter table in_app_notifications enable row level security;
alter table messages enable row level security;
alter table activities enable row level security;
alter table reports enable row level security;
alter table report_versions enable row level security;

create policy "Users manage own profile" on profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "Users manage own conversations" on conversations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users read own assistant actions" on assistant_pending_actions for select using (auth.uid() = user_id);
create policy "Users create own assistant actions" on assistant_pending_actions for insert with check (auth.uid() = user_id);
create policy "Users update own assistant action status" on assistant_pending_actions for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users read own in-app notifications" on in_app_notifications for select using (auth.uid() = user_id);
create policy "Users mark own in-app notifications read" on in_app_notifications for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own messages" on messages for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own activities" on activities for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own reports" on reports for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage report versions" on report_versions for all using (
  exists (select 1 from reports r where r.id = report_id and r.user_id = auth.uid())
) with check (
  exists (select 1 from reports r where r.id = report_id and r.user_id = auth.uid())
);

grant usage on schema public to authenticated;
grant select, insert, update, delete on table
  public.profiles,
  public.conversations,
  public.assistant_pending_actions,
  public.in_app_notifications,
  public.messages,
  public.activities,
  public.reports,
  public.report_versions
to authenticated;
revoke insert, update, delete on public.assistant_pending_actions from authenticated;
grant insert on public.assistant_pending_actions to authenticated;
grant update (status, result, applied_at) on public.assistant_pending_actions to authenticated;
revoke insert, update, delete on public.in_app_notifications from authenticated;
grant update (read_at) on public.in_app_notifications to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'iac-organisation-logos',
  'iac-organisation-logos',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

grant usage on schema storage to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;

create policy "Users read their IAC organisation logo"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'iac-organisation-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Users upload their IAC organisation logo"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'iac-organisation-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Users update their IAC organisation logo"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'iac-organisation-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'iac-organisation-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Users delete their IAC organisation logo"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'iac-organisation-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
