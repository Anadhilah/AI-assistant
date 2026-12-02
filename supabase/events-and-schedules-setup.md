# Events & Schedules setup

The feature stores schedules, individual occurrences, and notification jobs in Supabase. Applying the database migration or deploying its Edge Function changes production resources; do those steps only when you are ready.

## Database and Edge Function

1. Apply `migrations/20261202130000_events_and_schedules.sql` after the existing Supabase schema/migrations.
2. Apply pending migrations in timestamp order, including `migrations/20261202160000_multiple_event_reminders.sql` to enable multiple reminder offsets.
3. Create and configure the notification secrets below.
4. Deploy `process-event-notifications` with the Supabase CLI.
5. Replace the placeholders in `schedule_event_notifications.sql` (including the public anon key) and run that SQL once in the Supabase SQL Editor. It stores the function URL and cron authorization token in Vault, then schedules the worker every five minutes.

The Edge Function has JWT verification disabled so Supabase Cron can invoke it. It rejects requests unless the `Authorization: Bearer ...` value matches `EVENTS_CRON_SECRET`. The public anon key is included as the gateway `apikey`; it is not a service-role credential.

## Notification credentials

Both email and browser push are enabled by the worker:

- Create a Resend account, verify a sending domain, and provide its API key as `RESEND_API_KEY`. Set `EMAIL_FROM` to a sender address on that verified domain.
- Generate a VAPID key pair with `npx --yes web-push generate-vapid-keys`. Set the public key as `VITE_VAPID_PUBLIC_KEY` in the frontend build environment and as `VAPID_PUBLIC_KEY` in Supabase. Keep `VAPID_PRIVATE_KEY` server-side only.
- Set `VAPID_SUBJECT` to a contact URI such as `mailto:admin@example.com`.
- Set `APP_URL` to the deployed app origin, without a trailing slash.
- Generate a long random `EVENTS_CRON_SECRET`; configure the same value as an Edge Function secret and in the two Vault placeholders in `schedule_event_notifications.sql`.

The Supabase Edge Function runtime provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Do not expose the service-role key or VAPID private key in a `VITE_` variable.

For local development, put only the VAPID public key and the Supabase browser keys in the local `.env`. Never put the server notification secrets in the frontend environment.

## Behavior

- One-time, daily, weekly, and monthly schedules create separate occurrence records. Weekly schedules use selected weekdays; monthly schedules use the start date's day and clamp to the last day of shorter months.
- Open-ended recurring schedules are generated 90 days ahead by the five-minute worker. Occurrence times are stored with the selected IANA time zone.
- Editing or cancelling a series preserves past outcomes and per-occurrence changes. Rescheduling or changing one occurrence does not change the rest of the series.
- Each occurrence can have multiple reminder jobs and one follow-up job. Delivery failures are retried; expired browser push subscriptions are removed.
- Marking an occurrence as happened opens an AI-generated activity preview. The `confirm_event_occurrence` database function atomically creates the confirmed Activity History row and marks the occurrence complete. Reports continue to include only confirmed activity records.
