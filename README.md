# IAC Report Assistant

A React and TypeScript application for recording Ghana-Korea Information Access Center activities and preparing institutional reports.

## Local development

1. Install dependencies:

   ```sh
   npm install
   ```

2. Copy `.env.example` to `.env` and provide the Supabase project URL and anon key.
3. Start the Vite development server:

   ```sh
   npm run dev
   ```

Build the production bundle with `npm run build`.

## Environment and secrets

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are used for browser-side Supabase configuration.
- Keep `GEMINI_API_KEY` and `OPENROUTER_API_KEY` server-side. Do not expose them through `VITE_` variables. The Edge Function does not read the Vite app's `.env`; configure keys in Supabase **Edge Functions → Secrets**.
- `.env` files are ignored by Git. Never commit credentials.

## Supabase

The initial PostgreSQL schema, including tables, indexes, and row-level security policies, is in [`supabase/schema.sql`](./supabase/schema.sql). Apply it to your Supabase project before connecting the application. For an existing project, apply `supabase/migrations/20261202110000_daily_conversation_history.sql` in the Supabase SQL Editor, or run `npx supabase db push` after linking the project.

### Gemini chat Edge Function

The assistant calls `supabase/functions/gemini-chat` through an authenticated Supabase Edge Function. Its model selector supports Gemini 4 Hydrogen, Gemini 3.5 Flash-Lite, Qwen3 14B (`qwen/qwen3-14b:free`) through OpenRouter, and OpenRouter's `openrouter/free` router. Automatic mode tries Gemini first and falls back only to free models when a provider reports a temporary outage or rate limit. Selecting Qwen tries Qwen first, then uses the same free-model fallbacks if it is temporarily unavailable. It never falls back to paid models. Free-tier quotas and model availability are not guaranteed.

Set `GEMINI_API_KEY` under **Supabase Dashboard → Edge Functions → Secrets**. To enable Qwen or OpenRouter fallback, create an OpenRouter API key and also set `OPENROUTER_API_KEY` in the same Supabase secrets page. The Qwen option uses OpenRouter's free `qwen/qwen3-14b:free` model; the generic OpenRouter option uses the `openrouter/free` router. OpenRouter free-tier request limits apply. Then deploy or update the function:

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase functions deploy gemini-chat
```

The function uses `store: false` for Gemini; it sends the selected day's conversation context with each request and does not rely on Gemini-side conversation storage. The app saves conversations and provider/model labels in Supabase, organized by calendar date, so users can return to prior daily logs. The Reports page drafts and saves reports from conversation records in a selected date range. Review each AI-generated draft for accuracy before use.

For local function testing, the Supabase CLI can load the ignored root `.env`:

```sh
npx supabase functions serve gemini-chat --env-file .env
```

The function requires an authenticated Supabase session. Chat messages and report drafts are stored in Supabase under the signed-in user's account. Activity lookup and activity saving are not connected in this stage. Activity sample records are illustrative and are not genuine historical IAC records.
