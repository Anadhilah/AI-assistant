-- Run once in the Supabase SQL Editor after applying the Events & Schedules migration.
-- Replace both placeholders. Use the same EVENTS_CRON_SECRET set for the Edge Function.
select vault.create_secret(
  'https://<project-ref>.supabase.co/functions/v1/process-event-notifications',
  'events_function_url',
  'Events & Schedules notification worker endpoint'
);

select vault.create_secret(
  '<EVENTS_CRON_SECRET>',
  'events_cron_secret',
  'Authorization secret for the scheduled notification worker'
);

select vault.create_secret(
  '<SUPABASE_ANON_KEY>',
  'events_function_anon_key',
  'Public API key used to route the scheduled Edge Function request'
);

select cron.unschedule(jobid)
from cron.job
where jobname = 'iac-event-notifications';

select cron.schedule(
  'iac-event-notifications',
  '*/5 * * * *',
  $$
    select net.http_post(
      url := (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'events_function_url'
        limit 1
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'events_function_anon_key'
          limit 1
        ),
        'Authorization', 'Bearer ' || (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'events_cron_secret'
          limit 1
        )
      ),
      body := jsonb_build_object('source', 'pg_cron')
    );
  $$
);
