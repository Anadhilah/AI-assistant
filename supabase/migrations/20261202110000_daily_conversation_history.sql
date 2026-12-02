alter table public.conversations
  add column if not exists conversation_date date;

update public.conversations
set conversation_date = (created_at at time zone 'UTC')::date
where conversation_date is null;

alter table public.conversations
  alter column conversation_date set default current_date,
  alter column conversation_date set not null;

alter table public.messages
  add column if not exists provider text,
  add column if not exists model text;

create index if not exists conversations_user_date_idx
  on public.conversations(user_id, conversation_date desc);
