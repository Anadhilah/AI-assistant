# Application Assistant setup

The application assistant uses the signed-in user's Supabase session for database access and calls OpenRouter only from an Edge Function. It does not expose a service-role key or allow the model to issue SQL.

## Database and Edge Functions

From the repository root, apply pending migrations in timestamp order:

```powershell
supabase link --project-ref your-supabase-project-ref
supabase db push
```

The `20261202150000_application_assistant.sql` migration requires the existing event tables from `20261202130000_events_and_schedules.sql`. It adds assistant conversation separation, confirmation records, and in-app notification storage.
The `20261202160000_multiple_event_reminders.sql` migration updates event schedules and notification jobs to support multiple reminder offsets while preserving existing reminder settings.
Apply `20261207120000_multi_tenant_foundation.sql`, `20261207130000_platform_controlled_access.sql`, `20261211130000_multi_organisation_workspaces.sql`, `20261211150000_first_login_password_and_platform_dashboard.sql`, and `20261211160000_platform_password_function_permissions.sql` to enable organisation-scoped records, settings, users, roles, storage policies, first-login password setup, and the platform overview.

Configure the server-side OpenRouter key and deploy the functions:

```powershell
supabase secrets set OPENROUTER_API_KEY=your-openrouter-key
supabase functions deploy set-initial-password
supabase functions deploy application-assistant
supabase functions deploy gemini-chat
supabase functions deploy process-event-notifications
```

The application assistant uses `openrouter/free` by default. The Qwen option falls back to `openrouter/free` when that model is unavailable. The function accepts only these configured model IDs.
If a model returns neither response text nor a tool call, the function retries with the alternate configured model. Event schedules support multiple pre-event reminders.
Both AI functions verify the signed-in user's active organisation and load that organisation's name, context, terminology, and report preferences. Keep organisation provisioning and platform-role changes in Supabase; do not expose a service-role key to the browser.
Auth users created after the first-login migration are required to choose their own password before accessing organisation data. The `set-initial-password` Edge Function checks the authenticated account and clears only its own first-login flag; confirm `SUPABASE_SERVICE_ROLE_KEY` is available to the Edge Function runtime.

Voice requests also require the existing `transcribe-audio` function and its server-side Groq key. Microphone access requires HTTPS or localhost and the user's permission.

## Notifications page

The notification worker creates an in-app notification when it claims an event reminder or follow-up. Email and browser push still require the event notification provider secrets described in [events-and-schedules-setup.md](./events-and-schedules-setup.md).

Production migrations and functions must be applied/deployed to the same Supabase project configured by the app's `VITE_SUPABASE_URL`.

## Troubleshooting Edge Function connection errors

If the app reports that it could not send a request to an Edge Function:

1. In the Supabase Dashboard, confirm `application-assistant` is deployed in the project used by `VITE_SUPABASE_URL`. The function files in this repository are not deployed automatically.
2. If it is missing or outdated, link the Supabase CLI to that project, then run `supabase functions deploy application-assistant` from the repository root.
3. Check that the signed-in session is valid and that the browser is online. Inspect the browser's Network/Console panels for the failed function request, and check that project's Edge Function logs for the matching invocation.
4. If the function is reached but returns an error, use its response/log details: confirm the `OPENROUTER_API_KEY` secret is set for that same project and that `supabase db push` completed.

The generic “Failed to send a request to the Edge Function” message usually means the browser could not complete the request; it does not identify whether the function is undeployed, the project URL is wrong, or the request was blocked by network/CORS. Use the checks above to distinguish these causes.
