create extension if not exists "pgcrypto";

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text,
  organisation text not null default 'Ghana-Korea Information Access Center',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null,
  created_at timestamptz not null default now()
);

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
create index if not exists messages_conversation_idx on messages(conversation_id, created_at);
create index if not exists reports_user_period_idx on reports(user_id, period_start, period_end);

alter table profiles enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table activities enable row level security;
alter table reports enable row level security;
alter table report_versions enable row level security;

create policy "Users manage own profile" on profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "Users manage own conversations" on conversations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own messages" on messages for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own activities" on activities for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own reports" on reports for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage report versions" on report_versions for all using (
  exists (select 1 from reports r where r.id = report_id and r.user_id = auth.uid())
) with check (
  exists (select 1 from reports r where r.id = report_id and r.user_id = auth.uid())
);
