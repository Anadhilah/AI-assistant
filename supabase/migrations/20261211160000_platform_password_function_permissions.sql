grant usage on schema public to service_role;

grant select (id, must_change_password, account_status)
  on table public.profiles to service_role;

grant update (must_change_password, updated_at)
  on table public.profiles to service_role;
