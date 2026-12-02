alter table public.profiles
  add column if not exists assistant_name text not null default 'IAC Assistant'
    check (char_length(btrim(assistant_name)) between 1 and 80),
  add column if not exists report_tone text not null default 'Professional'
    check (report_tone in ('Professional', 'Formal', 'Concise')),
  add column if not exists default_export_format text not null default 'pdf'
    check (default_export_format in ('pdf', 'docx')),
  add column if not exists logo_path text;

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

drop policy if exists "Users read their IAC organisation logo" on storage.objects;
create policy "Users read their IAC organisation logo"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'iac-organisation-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users upload their IAC organisation logo" on storage.objects;
create policy "Users upload their IAC organisation logo"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'iac-organisation-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users update their IAC organisation logo" on storage.objects;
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

drop policy if exists "Users delete their IAC organisation logo" on storage.objects;
create policy "Users delete their IAC organisation logo"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'iac-organisation-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
