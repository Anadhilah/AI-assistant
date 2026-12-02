alter table public.conversations
  add column if not exists conversation_type text not null default 'daily_log'
    check (conversation_type in ('daily_log', 'application_assistant'));

create index if not exists conversations_user_type_updated_idx
  on public.conversations(user_id, conversation_type, updated_at desc);

alter table public.activities add column if not exists assistant_action_id uuid;
alter table public.reports add column if not exists assistant_action_id uuid;
alter table public.event_schedules add column if not exists assistant_action_id uuid;
create unique index if not exists activities_assistant_action_idx
  on public.activities(assistant_action_id) where assistant_action_id is not null;
create unique index if not exists reports_assistant_action_idx
  on public.reports(assistant_action_id) where assistant_action_id is not null;
create unique index if not exists event_schedules_assistant_action_idx
  on public.event_schedules(assistant_action_id) where assistant_action_id is not null;

create table if not exists public.assistant_pending_actions (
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

create index if not exists assistant_pending_actions_user_status_idx
  on public.assistant_pending_actions(user_id, status, created_at desc);

alter table public.assistant_pending_actions enable row level security;
drop policy if exists "Users read own assistant actions" on public.assistant_pending_actions;
drop policy if exists "Users create own assistant actions" on public.assistant_pending_actions;
drop policy if exists "Users update own assistant action status" on public.assistant_pending_actions;
create policy "Users read own assistant actions"
  on public.assistant_pending_actions for select
  using (auth.uid() = user_id);
create policy "Users create own assistant actions"
  on public.assistant_pending_actions for insert
  with check (auth.uid() = user_id);
create policy "Users update own assistant action status"
  on public.assistant_pending_actions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert on public.assistant_pending_actions to authenticated;
grant update (status, result, applied_at) on public.assistant_pending_actions to authenticated;
grant all on public.assistant_pending_actions to service_role;

create table if not exists public.in_app_notifications (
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

create index if not exists in_app_notifications_user_unread_idx
  on public.in_app_notifications(user_id, created_at desc)
  where read_at is null;

alter table public.in_app_notifications enable row level security;
drop policy if exists "Users read own in-app notifications" on public.in_app_notifications;
drop policy if exists "Users mark own in-app notifications read" on public.in_app_notifications;
create policy "Users read own in-app notifications"
  on public.in_app_notifications for select
  using (auth.uid() = user_id);
create policy "Users mark own in-app notifications read"
  on public.in_app_notifications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select on public.in_app_notifications to authenticated;
grant update (read_at) on public.in_app_notifications to authenticated;
grant all on public.in_app_notifications to service_role;
