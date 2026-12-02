import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

type NotificationJob = {
  id: string
  user_id: string
  occurrence_id: string
  kind: 'reminder' | 'follow_up'
  reminder_offset_minutes: number
  title: string
  category: string
  facility: string | null
  occurrence_date: string
  starts_at: string
  ends_at: string
  time_zone: string
}

type DeliveryResult = {
  result: 'sent' | 'skipped' | 'failed'
  error?: string
}

async function attemptDelivery(delivery: Promise<DeliveryResult>): Promise<DeliveryResult> {
  try {
    return await delivery
  } catch (error) {
    return {
      result: 'failed',
      error: error instanceof Error ? error.message : 'Unexpected notification delivery error.',
    }
  }
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character)
}

function eventDate(job: NotificationJob) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: job.time_zone,
  }).format(new Date(job.starts_at))
}

function reminderOffsetLabel(minutes: number) {
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? '' : 's'} before`
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? '' : 's'} before`
  return `${minutes} minutes before`
}

function reminderMessage(job: NotificationJob) {
  return `${reminderOffsetLabel(job.reminder_offset_minutes)} reminder: ${job.title} is scheduled for ${eventDate(job)} (${job.time_zone}).`
}

function appEventUrl(appUrl: string, occurrenceId: string) {
  const url = new URL('/events', appUrl)
  url.searchParams.set('occurrence', occurrenceId)
  return url.toString()
}

async function deliverEmail(
  client: ReturnType<typeof createClient>,
  job: NotificationJob,
  apiKey: string,
  sender: string,
  appUrl: string,
): Promise<DeliveryResult> {
  const { data, error } = await client.auth.admin.getUserById(job.user_id)
  if (error) return { result: 'failed', error: `Could not retrieve recipient email: ${error.message}` }
  const email = data.user?.email
  if (!email) return { result: 'skipped', error: 'The account has no email address.' }

  const reminder = job.kind === 'reminder'
  const subject = reminder ? `${reminderOffsetLabel(job.reminder_offset_minutes)}: ${job.title}` : `Did this activity happen? ${job.title}`
  const url = appEventUrl(appUrl, job.occurrence_id)
  const body = reminder
    ? reminderMessage(job)
    : `Your scheduled activity, ${job.title}, should now be finished. Please record whether it happened, was postponed, cancelled, or changed.`
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: sender,
      to: [email],
      subject,
      text: `${body}\n\n${url}`,
      html: `<p>${escapeHtml(body)}</p><p><a href="${escapeHtml(url)}">${reminder ? 'View schedule' : 'Record the outcome'}</a></p>`,
    }),
  })
  if (!response.ok) {
    const responseText = (await response.text()).slice(0, 800)
    return { result: 'failed', error: `Email provider returned ${response.status}: ${responseText}` }
  }
  return { result: 'sent' }
}

async function deliverPush(
  client: ReturnType<typeof createClient>,
  job: NotificationJob,
  appUrl: string,
): Promise<DeliveryResult> {
  const { data: subscriptions, error } = await client.from('push_subscriptions')
    .select('id,endpoint,p256dh,auth')
    .eq('user_id', job.user_id)
  if (error) return { result: 'failed', error: `Could not load browser subscriptions: ${error.message}` }
  if (!subscriptions?.length) return { result: 'skipped', error: 'No browser push subscription is enabled.' }

  const reminder = job.kind === 'reminder'
  const payload = JSON.stringify({
    title: reminder ? `${reminderOffsetLabel(job.reminder_offset_minutes)}: ${job.title}` : `Did it happen? ${job.title}`,
    body: reminder
      ? reminderMessage(job)
      : 'Choose whether it happened, was postponed, cancelled, or changed.',
    url: appEventUrl(appUrl, job.occurrence_id),
    tag: `iac-event-${job.occurrence_id}-${job.kind}-${job.reminder_offset_minutes}`,
  })
  let delivered = 0
  const failures: string[] = []
  for (const subscription of subscriptions) {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, payload)
      delivered += 1
    } catch (pushError) {
      const errorRecord = pushError as { statusCode?: number; message?: string }
      if (errorRecord.statusCode === 404 || errorRecord.statusCode === 410) {
        const { error: deleteError } = await client.from('push_subscriptions')
          .delete().eq('id', subscription.id).eq('user_id', job.user_id)
        if (deleteError) failures.push(`Could not remove expired subscription: ${deleteError.message}`)
      } else {
        failures.push(errorRecord.message ?? 'Browser push delivery failed.')
      }
    }
  }
  if (delivered > 0) return { result: 'sent' }
  if (failures.length > 0) return { result: 'failed', error: failures.join('; ').slice(0, 1000) }
  return { result: 'skipped', error: 'All browser push subscriptions have expired.' }
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Use POST to process event notifications.' }, 405)

  const cronSecret = Deno.env.get('EVENTS_CRON_SECRET')?.trim()
  if (!cronSecret) return jsonResponse({ error: 'EVENTS_CRON_SECRET is not configured.' }, 500)
  if (request.headers.get('Authorization') !== `Bearer ${cronSecret}`) {
    return jsonResponse({ error: 'Unauthorized notification request.' }, 401)
  }

  const requiredSecrets = [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'RESEND_API_KEY',
    'EMAIL_FROM',
    'APP_URL',
    'VAPID_PUBLIC_KEY',
    'VAPID_PRIVATE_KEY',
    'VAPID_SUBJECT',
  ]
  const missingSecrets = requiredSecrets.filter(name => !Deno.env.get(name)?.trim())
  if (missingSecrets.length > 0) {
    return jsonResponse({ error: `Configure the required notification secrets: ${missingSecrets.join(', ')}.` }, 500)
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!.trim()
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!.trim()
    const resendApiKey = Deno.env.get('RESEND_API_KEY')!.trim()
    const emailFrom = Deno.env.get('EMAIL_FROM')!.trim()
    const appUrl = Deno.env.get('APP_URL')!.trim()
    const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')!.trim()
    const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')!.trim()
    const vapidSubject = Deno.env.get('VAPID_SUBJECT')!.trim()
    const client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    webpush.setVapidDetails(vapidSubject, publicKey, privateKey)

    const { error: syncError } = await client.rpc('sync_all_event_occurrences')
    if (syncError) throw new Error(`Could not generate upcoming occurrences: ${syncError.message}`)

    const { data: jobs, error: claimError } = await client.rpc('claim_event_notification_jobs', { p_limit: 25 })
    if (claimError) throw new Error(`Could not claim notification jobs: ${claimError.message}`)
    if (!jobs) throw new Error('Supabase returned no notification job result.')

    let deliveryFailures = 0
    let deliveryStatusErrors = 0
    for (const job of jobs as NotificationJob[]) {
      try {
        const isReminder = job.kind === 'reminder'
        const { error: inAppError } = await client.from('in_app_notifications').upsert({
          user_id: job.user_id,
          source_job_id: job.id,
          kind: job.kind,
          title: isReminder ? `${reminderOffsetLabel(job.reminder_offset_minutes)}: ${job.title}` : `Did this activity happen? ${job.title}`,
          body: isReminder
            ? reminderMessage(job)
            : 'Record whether it happened, was postponed, cancelled, or changed.',
          url: appEventUrl(appUrl, job.occurrence_id),
        }, { onConflict: 'source_job_id', ignoreDuplicates: true })
        if (inAppError) {
          deliveryStatusErrors += 1
          console.error('Could not create in-app event notification', { jobId: job.id, error: inAppError.message })
        }
        const [email, push] = await Promise.all([
          attemptDelivery(deliverEmail(client, job, resendApiKey, emailFrom, appUrl)),
          attemptDelivery(deliverPush(client, job, appUrl)),
        ])
        const [emailResult, pushResult] = await Promise.all([
          client.rpc('complete_event_notification_delivery', {
            p_job_id: job.id,
            p_channel: 'email',
            p_result: email.result,
            p_error: email.error ?? null,
          }),
          client.rpc('complete_event_notification_delivery', {
            p_job_id: job.id,
            p_channel: 'push',
            p_result: push.result,
            p_error: push.error ?? null,
          }),
        ])
        if (emailResult.error || pushResult.error) {
          deliveryStatusErrors += 1
          console.error('Could not store notification delivery status', {
            jobId: job.id,
            emailError: emailResult.error?.message,
            pushError: pushResult.error?.message,
          })
        }
        if (email.result === 'failed' || push.result === 'failed') {
          deliveryFailures += 1
          console.error('Event notification delivery will be retried', {
            jobId: job.id,
            emailError: email.error,
            pushError: push.error,
          })
        }
      } catch (jobError) {
        deliveryStatusErrors += 1
        console.error('Could not process event notification job', {
          jobId: job.id,
          error: jobError instanceof Error ? jobError.message : String(jobError),
        })
      }
    }

    return jsonResponse({
      synced: true,
      claimed: jobs.length,
      deliveryFailures,
      deliveryStatusErrors,
    }, deliveryFailures + deliveryStatusErrors > 0 ? 500 : 200)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected notification processing error.'
    console.error('Event notification worker failed', message)
    return jsonResponse({ error: message }, 500)
  }
})
