import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Bell, CalendarDays, Check, Clock3, LoaderCircle, Pencil, Plus, RefreshCw, X } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { useOrganisation } from './lib/organisation'

type Recurrence = 'once' | 'daily' | 'weekly' | 'monthly'
type OccurrenceStatus = 'scheduled' | 'needs_details' | 'completed' | 'cancelled'
type Outcome = 'happened' | 'postponed' | 'cancelled' | 'changed'

type EventSchedule = {
  id: string
  user_id: string
  title: string
  category: string
  facility: string | null
  description: string | null
  start_date: string
  end_date: string | null
  start_time: string
  end_time: string
  time_zone: string
  recurrence: Recurrence
  selected_days: number[]
  reminder_minutes_before: number[]
  follow_up_minutes_after: number
  status: 'active' | 'cancelled'
}

type EventOccurrence = {
  id: string
  schedule_id: string
  user_id: string
  occurrence_date: string
  title: string
  category: string
  facility: string | null
  description: string | null
  start_time: string
  end_time: string
  time_zone: string
  starts_at: string
  ends_at: string
  status: OccurrenceStatus
  last_outcome: Outcome | null
  outcome_notes: string | null
  rescheduled_from_date: string | null
  reminder_notified_at: string | null
  follow_up_notified_at: string | null
}

type ScheduleForm = {
  title: string
  category: string
  facility: string
  description: string
  start_date: string
  end_date: string
  start_time: string
  end_time: string
  time_zone: string
  recurrence: Recurrence
  selected_days: number[]
  reminder_minutes_before: number[]
  follow_up_minutes_after: string
}

type ActivityDraft = {
  title: string
  category: string
  facility: string | null
  description: string | null
  activity_date: string
  start_time: string | null
  end_time: string | null
  participants: number | null
  organisation: string | null
  challenges: string | null
  additional_notes: string | null
}

const weekdays = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
]

const reminderOptions = [
  { value: 5, label: '5 minutes' },
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 60, label: '1 hour' },
  { value: 120, label: '2 hours' },
  { value: 360, label: '6 hours' },
  { value: 720, label: '12 hours' },
  { value: 1440, label: '1 day' },
  { value: 2880, label: '2 days' },
  { value: 10080, label: '7 days' },
]

function formatReminderOffset(minutes: number) {
  return reminderOptions.find(option => option.value === minutes)?.label ?? `${minutes} minutes`
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function shiftDateKey(value: string, days: number) {
  const date = new Date(`${value}T12:00:00`)
  date.setDate(date.getDate() + days)
  return localDateKey(date)
}

function defaultScheduleForm(): ScheduleForm {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Accra'
  return {
    title: '',
    category: '',
    facility: '',
    description: '',
    start_date: localDateKey(),
    end_date: '',
    start_time: '09:00',
    end_time: '10:00',
    time_zone: timeZone,
    recurrence: 'once',
    selected_days: [],
    reminder_minutes_before: [15],
    follow_up_minutes_after: '60',
  }
}

function formatOccurrenceDate(occurrence: EventOccurrence) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: occurrence.time_zone,
  }).format(new Date(occurrence.starts_at))
}

function formatOccurrenceEnd(occurrence: EventOccurrence) {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: occurrence.time_zone,
  }).format(new Date(occurrence.ends_at))
}

function formatRecurrence(schedule: EventSchedule) {
  if (schedule.recurrence === 'once') return 'One time'
  if (schedule.recurrence === 'daily') return 'Every day'
  if (schedule.recurrence === 'weekly') {
    return `Every ${weekdays.filter(day => schedule.selected_days.includes(day.value)).map(day => day.label).join(', ')}`
  }
  const day = Number(schedule.start_date.slice(-2))
  return day > 28 ? `Monthly on day ${day} (last day in shorter months)` : `Monthly on day ${day}`
}

function decodeBase64Url(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function encodeBase64Url(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function parseActivityDraft(value: unknown): ActivityDraft | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const activity = value as Record<string, unknown>
  if (
    typeof activity.title !== 'string' || !activity.title.trim()
    || typeof activity.category !== 'string' || !activity.category.trim()
    || typeof activity.activity_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(activity.activity_date)
  ) return null

  const optionalText = (key: string) => typeof activity[key] === 'string' ? activity[key] as string : null
  const optionalTime = (key: string) => typeof activity[key] === 'string' ? activity[key] as string : null
  const participants = typeof activity.participants === 'number' && Number.isInteger(activity.participants)
    ? activity.participants
    : null
  return {
    title: activity.title.trim(),
    category: activity.category.trim(),
    facility: optionalText('facility'),
    description: optionalText('description'),
    activity_date: activity.activity_date,
    start_time: optionalTime('start_time'),
    end_time: optionalTime('end_time'),
    participants,
    organisation: optionalText('organisation'),
    challenges: optionalText('challenges'),
    additional_notes: optionalText('additional_notes'),
  }
}

function getFunctionError(error: { message: string; context?: unknown }) {
  if (error.context instanceof Response) {
    return error.context.clone().json().then((body: unknown) => {
      if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
        return body.error
      }
      return error.message
    }).catch(() => error.message)
  }
  return Promise.resolve(error.message)
}

export function EventsPage({ user }: { user: User }) {
  const { activeOrganisation } = useOrganisation()
  const activeOrganisationId = activeOrganisation?.id
  const [searchParams, setSearchParams] = useSearchParams()
  const client = supabase
  const today = localDateKey()
  const [schedules, setSchedules] = useState<EventSchedule[]>([])
  const [occurrences, setOccurrences] = useState<EventOccurrence[]>([])
  const [loading, setLoading] = useState(Boolean(client))
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [scheduleEditorOpen, setScheduleEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [scheduleForm, setScheduleForm] = useState<ScheduleForm>(defaultScheduleForm)
  const [savingSchedule, setSavingSchedule] = useState(false)
  const [selectedOccurrence, setSelectedOccurrence] = useState<EventOccurrence | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [outcomeDate, setOutcomeDate] = useState('')
  const [outcomeStartTime, setOutcomeStartTime] = useState('')
  const [outcomeEndTime, setOutcomeEndTime] = useState('')
  const [outcomeTitle, setOutcomeTitle] = useState('')
  const [outcomeCategory, setOutcomeCategory] = useState('')
  const [outcomeFacility, setOutcomeFacility] = useState('')
  const [outcomeDescription, setOutcomeDescription] = useState('')
  const [outcomeNotes, setOutcomeNotes] = useState('')
  const [activityDetails, setActivityDetails] = useState('')
  const [assistantReply, setAssistantReply] = useState('')
  const [activityDraft, setActivityDraft] = useState<ActivityDraft | null>(null)
  const [preparingActivity, setPreparingActivity] = useState(false)
  const [confirmingActivity, setConfirmingActivity] = useState(false)
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushError, setPushError] = useState('')
  const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim() ?? ''

  useEffect(() => {
    if (!client || !activeOrganisationId) return

    let active = true
    const load = async () => {
      setError('')
      try {
        const [scheduleResult, firstOccurrencePage] = await Promise.all([
          client.from('event_schedules').select('*').eq('organisation_id', activeOrganisationId).eq('user_id', user.id).order('start_date', { ascending: true }),
          client.from('event_occurrences').select('*', { count: 'exact' }).eq('organisation_id', activeOrganisationId).eq('user_id', user.id)
            .or(`status.in.(scheduled,needs_details),and(status.eq.completed,occurrence_date.gte.${shiftDateKey(today, -30)})`)
            .order('starts_at', { ascending: true })
            .range(0, 999),
        ])
        if (scheduleResult.error) throw new Error(`Could not load event schedules: ${scheduleResult.error.message}`)
        if (firstOccurrencePage.error) throw new Error(`Could not load event occurrences: ${firstOccurrencePage.error.message}`)
        if (firstOccurrencePage.data === null || firstOccurrencePage.count === null) {
          throw new Error('Supabase returned an incomplete event occurrence list.')
        }
        const allOccurrences = firstOccurrencePage.data
        const pageSize = 1000
        for (let offset = pageSize; offset < firstOccurrencePage.count; offset += pageSize) {
          const { data, error: pageError } = await client.from('event_occurrences').select('*')
            .eq('organisation_id', activeOrganisationId)
            .eq('user_id', user.id)
            .or(`status.in.(scheduled,needs_details),and(status.eq.completed,occurrence_date.gte.${shiftDateKey(today, -30)})`)
            .order('starts_at', { ascending: true })
            .range(offset, offset + pageSize - 1)
          if (pageError) throw new Error(`Could not load event occurrence page: ${pageError.message}`)
          if (data === null) throw new Error('Supabase returned an incomplete event occurrence page.')
          allOccurrences.push(...data)
        }
        if (!active) return
        setSchedules(scheduleResult.data ?? [])
        setOccurrences(allOccurrences)
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unexpected error loading event schedules.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [client, revision, today, user.id, activeOrganisationId])

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return
    let active = true
    void navigator.serviceWorker.getRegistration().then(async registration => {
      if (!registration) return
      const subscription = await registration.pushManager.getSubscription()
      if (!subscription || !client) {
        if (active) setPushEnabled(false)
        return
      }
      const { data, error: subscriptionError } = await client.from('push_subscriptions')
        .select('id')
        .eq('user_id', user.id)
        .eq('endpoint', subscription.endpoint)
        .maybeSingle()
      if (subscriptionError) throw new Error(`Could not check the saved push subscription: ${subscriptionError.message}`)
      if (active) setPushEnabled(Boolean(data))
    }).catch(subscriptionError => {
      if (active) setPushError(subscriptionError instanceof Error ? subscriptionError.message : 'Could not check browser notification status.')
    })
    return () => { active = false }
  }, [client, user.id])

  const deepLinkOccurrenceId = searchParams.get('occurrence')
  const deepLinkScheduleId = searchParams.get('schedule_id')
  const deepLinkMissing = Boolean(deepLinkOccurrenceId && !loading && !occurrences.some(item => item.id === deepLinkOccurrenceId))
  const deepLinkScheduleMissing = Boolean(deepLinkScheduleId && !loading && !schedules.some(item => item.id === deepLinkScheduleId))
  useEffect(() => {
    if (!deepLinkOccurrenceId || loading) return
    const occurrence = occurrences.find(item => item.id === deepLinkOccurrenceId)
    if (!occurrence) return
    openOutcome(occurrence)
    setSearchParams(params => {
      params.delete('occurrence')
      return params
    }, { replace: true })
  }, [deepLinkOccurrenceId, loading, occurrences, setSearchParams])

  useEffect(() => {
    if (!deepLinkScheduleId || loading) return
    const schedule = schedules.find(item => item.id === deepLinkScheduleId)
    if (!schedule) return
    openScheduleEditor(schedule)
    setSearchParams(params => {
      params.delete('schedule_id')
      return params
    }, { replace: true })
  }, [deepLinkScheduleId, loading, schedules, setSearchParams])

  const activeSchedules = useMemo(() => schedules.filter(schedule => schedule.status === 'active'), [schedules])
  const visibleOccurrences = useMemo(() => occurrences.filter(occurrence => occurrence.status !== 'cancelled'), [occurrences])
  const pushSupported = typeof window !== 'undefined'
    && window.isSecureContext
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window

  function openOutcome(occurrence: EventOccurrence) {
    setSelectedOccurrence(occurrence)
    setOutcome(occurrence.status === 'needs_details' ? 'happened' : null)
    setOutcomeDate(occurrence.occurrence_date)
    setOutcomeStartTime(occurrence.start_time.slice(0, 5))
    setOutcomeEndTime(occurrence.end_time.slice(0, 5))
    setOutcomeTitle(occurrence.title)
    setOutcomeCategory(occurrence.category)
    setOutcomeFacility(occurrence.facility ?? '')
    setOutcomeDescription(occurrence.description ?? '')
    setOutcomeNotes(occurrence.outcome_notes ?? '')
    setActivityDetails(occurrence.outcome_notes ?? '')
    setAssistantReply('')
    setActivityDraft(null)
    setError('')
  }

  function closeOutcome() {
    setSelectedOccurrence(null)
    setOutcome(null)
    setAssistantReply('')
    setActivityDraft(null)
  }

  function openScheduleEditor(schedule?: EventSchedule) {
    setError('')
    setNotice('')
    setScheduleEditorOpen(true)
    setEditingId(schedule?.id ?? null)
    setScheduleForm(schedule ? {
      title: schedule.title,
      category: schedule.category,
      facility: schedule.facility ?? '',
      description: schedule.description ?? '',
      start_date: schedule.start_date,
      end_date: schedule.end_date ?? '',
      start_time: schedule.start_time.slice(0, 5),
      end_time: schedule.end_time.slice(0, 5),
      time_zone: schedule.time_zone,
      recurrence: schedule.recurrence,
      selected_days: schedule.selected_days ?? [],
      reminder_minutes_before: schedule.reminder_minutes_before ?? [],
      follow_up_minutes_after: String(schedule.follow_up_minutes_after),
    } : defaultScheduleForm())
  }

  async function saveSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client || savingSchedule) return
    if (scheduleForm.recurrence === 'weekly' && scheduleForm.selected_days.length === 0) {
      setError('Select at least one weekday for a weekly schedule.')
      return
    }
    if (scheduleForm.end_date && scheduleForm.end_date < scheduleForm.start_date) {
      setError('The schedule end date cannot be before its start date.')
      return
    }
    if (scheduleForm.end_time <= scheduleForm.start_time) {
      setError('The end time must be later than the start time.')
      return
    }
    setSavingSchedule(true)
    setError('')
    setNotice('')
    let savedId: string | null = null
    try {
      const payload = {
        user_id: user.id,
        organisation_id: activeOrganisation?.id,
        title: scheduleForm.title.trim(),
        category: scheduleForm.category.trim(),
        facility: scheduleForm.facility.trim() || null,
        description: scheduleForm.description.trim() || null,
        start_date: scheduleForm.start_date,
        end_date: scheduleForm.recurrence === 'once' || !scheduleForm.end_date ? null : scheduleForm.end_date,
        start_time: scheduleForm.start_time,
        end_time: scheduleForm.end_time,
        time_zone: scheduleForm.time_zone.trim(),
        recurrence: scheduleForm.recurrence,
        selected_days: scheduleForm.recurrence === 'weekly' ? scheduleForm.selected_days : [],
        reminder_minutes_before: scheduleForm.reminder_minutes_before,
        follow_up_minutes_after: Number(scheduleForm.follow_up_minutes_after),
        status: 'active',
        updated_at: new Date().toISOString(),
      }
      if (editingId) {
        const { data, error: updateError } = await client.from('event_schedules').update(payload)
          .eq('id', editingId).eq('user_id', user.id).select('id').single()
        if (updateError) throw new Error(`Could not update the event schedule: ${updateError.message}`)
        savedId = data.id
      } else {
        const { data, error: insertError } = await client.from('event_schedules').insert(payload).select('id').single()
        if (insertError) throw new Error(`Could not create the event schedule: ${insertError.message}`)
        savedId = data.id
      }
      const { error: syncError } = await client.rpc('sync_event_occurrences', { p_schedule_id: savedId })
      if (syncError) throw new Error(`The schedule was saved, but its occurrences could not be prepared: ${syncError.message}`)
      setNotice(editingId ? 'Schedule updated. Existing occurrence outcomes were preserved.' : 'Schedule created and upcoming occurrences prepared.')
      setScheduleEditorOpen(false)
      setEditingId(null)
      setRevision(value => value + 1)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unexpected error saving the schedule.')
      if (savedId) {
        setScheduleEditorOpen(false)
        setEditingId(null)
        setRevision(value => value + 1)
      }
    } finally {
      setSavingSchedule(false)
    }
  }

  async function cancelSchedule(schedule: EventSchedule) {
    if (!client || !window.confirm(`Cancel "${schedule.title}" and its future occurrences? Past outcomes will be kept.`)) return
    setError('')
    setNotice('')
    try {
      const { error: updateError } = await client.from('event_schedules')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('id', schedule.id).eq('user_id', user.id)
      if (updateError) throw new Error(`Could not cancel the schedule: ${updateError.message}`)
      const { error: syncError } = await client.rpc('sync_event_occurrences', { p_schedule_id: schedule.id })
      if (syncError) throw new Error(`The schedule was cancelled, but future occurrences could not be synchronized: ${syncError.message}`)
      setNotice('Schedule cancelled. Past occurrence records were kept.')
      setRevision(value => value + 1)
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : 'Unexpected error cancelling the schedule.')
      setRevision(value => value + 1)
    }
  }

  async function saveOccurrenceUpdate(values: Record<string, unknown>, successMessage: string) {
    if (!client || !selectedOccurrence) return
    setError('')
    const { error: updateError } = await client.from('event_occurrences').update(values)
      .eq('id', selectedOccurrence.id).eq('user_id', user.id)
    if (updateError) throw new Error(`Could not update this occurrence: ${updateError.message}`)
    setNotice(successMessage)
    setRevision(value => value + 1)
    closeOutcome()
  }

  async function saveOutcome() {
    if (!selectedOccurrence || !outcome) return
    try {
      if (outcome === 'cancelled') {
        await saveOccurrenceUpdate({
          status: 'cancelled',
          last_outcome: 'cancelled',
          outcome_notes: outcomeNotes.trim() || null,
        }, 'Occurrence cancelled. Other occurrences in the series are unchanged.')
      } else if (outcome === 'postponed') {
        await saveOccurrenceUpdate({
          occurrence_date: outcomeDate,
          start_time: outcomeStartTime,
          end_time: outcomeEndTime,
          has_overrides: true,
          status: 'scheduled',
          last_outcome: 'postponed',
          outcome_notes: outcomeNotes.trim() || null,
          rescheduled_from_date: selectedOccurrence.occurrence_date,
        }, 'Occurrence rescheduled. Its reminder and follow-up times were recalculated.')
      } else if (outcome === 'changed') {
        await saveOccurrenceUpdate({
          occurrence_date: outcomeDate,
          start_time: outcomeStartTime,
          end_time: outcomeEndTime,
          title: outcomeTitle.trim(),
          category: outcomeCategory.trim(),
          facility: outcomeFacility.trim() || null,
          description: outcomeDescription.trim() || null,
          has_overrides: true,
          status: 'scheduled',
          last_outcome: 'changed',
          outcome_notes: outcomeNotes.trim() || null,
        }, 'Occurrence updated. The rest of the series is unchanged.')
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unexpected error saving the occurrence outcome.')
    }
  }

  async function prepareActivityPreview() {
    if (!client || !selectedOccurrence || !activityDetails.trim() || preparingActivity) return
    setPreparingActivity(true)
    setError('')
    setAssistantReply('')
    setActivityDraft(null)
    try {
      if (selectedOccurrence.status !== 'needs_details') {
        const { error: occurrenceError } = await client.from('event_occurrences').update({
          status: 'needs_details',
          last_outcome: 'happened',
          outcome_notes: activityDetails.trim(),
        }).eq('id', selectedOccurrence.id).eq('user_id', user.id)
        if (occurrenceError) throw new Error(`Could not mark this occurrence as happened: ${occurrenceError.message}`)
        setRevision(value => value + 1)
      }

      const prompt = [
        'A scheduled activity has happened. Prepare a create preview for Activity History using only the facts below.',
        'Do not invent participant counts, organisations, challenges, or other missing facts. Ask a focused follow-up question if the title, category, or actual date is unclear.',
        `Scheduled activity: ${selectedOccurrence.title}`,
        `Category: ${selectedOccurrence.category}`,
        `Facility: ${selectedOccurrence.facility ?? 'Not provided'}`,
        `Scheduled local date: ${selectedOccurrence.occurrence_date}`,
        `Scheduled time: ${selectedOccurrence.start_time.slice(0, 5)}-${selectedOccurrence.end_time.slice(0, 5)} (${selectedOccurrence.time_zone})`,
        `Actual details provided by the user: ${activityDetails.trim()}`,
        'Use the scheduled date and time only when the user has not provided different actual details.',
      ].join('\n')
      const { data, error: invokeError } = await client.functions.invoke<{
        reply: string
        action: { type: string; activity?: unknown } | null
      }>('gemini-chat', {
        body: {
          organisation_id: activeOrganisation?.id,
          target: 'auto',
          activityAssistant: true,
          today: localDateKey(),
          messages: [{ role: 'user', content: prompt }],
        },
      })
      if (invokeError) throw new Error(await getFunctionError(invokeError))
      if (!data || typeof data.reply !== 'string') throw new Error('The AI returned an incomplete activity response.')
      setAssistantReply(data.reply)
      if (data.action?.type === 'create') {
        const parsed = parseActivityDraft(data.action.activity)
        if (!parsed) {
          setError('The AI response did not contain a complete activity preview. Add more details and try again.')
          return
        }
        setActivityDraft(parsed)
      }
    } catch (prepareError) {
      setError(prepareError instanceof Error ? prepareError.message : 'Unexpected error preparing the activity preview.')
    } finally {
      setPreparingActivity(false)
    }
  }

  async function confirmActivity() {
    if (!client || !selectedOccurrence || !activityDraft || confirmingActivity) return
    setConfirmingActivity(true)
    setError('')
    try {
      const { data, error: confirmationError } = await client.rpc('confirm_event_occurrence', {
        p_occurrence_id: selectedOccurrence.id,
        p_activity: activityDraft,
      })
      if (confirmationError) throw new Error(`Could not confirm the activity: ${confirmationError.message}`)
      if (typeof data !== 'string' || !data) throw new Error('The activity confirmation returned no record ID.')
      setNotice('Activity confirmed and saved to Activity History. It can now be included in reports.')
      closeOutcome()
      setRevision(value => value + 1)
    } catch (confirmError) {
      setError(confirmError instanceof Error ? confirmError.message : 'Unexpected error confirming the activity.')
    } finally {
      setConfirmingActivity(false)
    }
  }

  async function enablePush() {
    if (!client || !pushSupported || !vapidPublicKey || pushBusy) return
    setPushBusy(true)
    setPushError('')
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('Browser notification permission was not granted.')
      const registration = await navigator.serviceWorker.register('/push-notifications.js')
      let subscription = await registration.pushManager.getSubscription()
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeBase64Url(vapidPublicKey),
        })
      }
      const p256dh = subscription.getKey('p256dh')
      const auth = subscription.getKey('auth')
      if (!p256dh || !auth) throw new Error('The browser returned an incomplete push subscription.')
      const { error: saveError } = await client.from('push_subscriptions').upsert({
        user_id: user.id,
        organisation_id: activeOrganisation?.id,
        endpoint: subscription.endpoint,
        p256dh: encodeBase64Url(p256dh),
        auth: encodeBase64Url(auth),
      }, { onConflict: 'endpoint' })
      if (saveError) throw new Error(`Could not save your push subscription: ${saveError.message}`)
      setPushEnabled(true)
    } catch (subscribeError) {
      setPushError(subscribeError instanceof Error ? subscribeError.message : 'Unexpected error enabling push notifications.')
    } finally {
      setPushBusy(false)
    }
  }

  async function disablePush() {
    if (!client || pushBusy) return
    setPushBusy(true)
    setPushError('')
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      const subscription = await registration?.pushManager.getSubscription()
      if (!subscription) {
        setPushEnabled(false)
        return
      }
      const { error: deleteError } = await client.from('push_subscriptions')
        .delete().eq('user_id', user.id).eq('endpoint', subscription.endpoint)
      if (deleteError) throw new Error(`Could not remove your push subscription: ${deleteError.message}`)
      await subscription.unsubscribe()
      setPushEnabled(false)
    } catch (unsubscribeError) {
      setPushError(unsubscribeError instanceof Error ? unsubscribeError.message : 'Unexpected error disabling push notifications.')
    } finally {
      setPushBusy(false)
    }
  }

  const updateScheduleField = <K extends keyof ScheduleForm>(field: K, value: ScheduleForm[K]) => {
    setScheduleForm(current => ({ ...current, [field]: value }))
  }

  const updateDraftField = <K extends keyof ActivityDraft>(field: K, value: ActivityDraft[K]) => {
    setActivityDraft(current => current ? { ...current, [field]: value } : current)
  }

  return <>
    <div className="page-heading events-page-heading">
      <div><p className="eyebrow">PLAN & FOLLOW UP</p><h1>Events &amp; Schedules</h1><p>Create recurring activities and track each occurrence separately.</p></div>
      <button className="primary" onClick={() => openScheduleEditor()}><Plus size={16}/>New schedule</button>
    </div>

    {notice && <p className="events-notice" role="status"><Check size={16}/>{notice}<button className="icon-button" onClick={() => setNotice('')} aria-label="Dismiss message"><X size={15}/></button></p>}
    {error && <p className="form-error events-error" role="alert">{error}</p>}
    {deepLinkMissing && <p className="form-error events-error" role="alert">This notification refers to an occurrence that is no longer available in the recent activity list.</p>}
    {deepLinkScheduleMissing && <p className="form-error events-error" role="alert">That event schedule was not found in your account.</p>}

    <section className="events-notification-card">
      <div className="events-notification-copy">
        <span className="events-notification-icon"><Bell size={19}/></span>
        <div><strong>Reminders &amp; follow-ups</strong><p>Email uses your sign-in address. Browser push works after you enable it here.</p></div>
      </div>
      {!vapidPublicKey
        ? <span className="events-setup-label">Push setup required</span>
        : !pushSupported
          ? <span className="events-setup-label">Browser push unavailable</span>
          : pushEnabled
            ? <button className="secondary" onClick={() => void disablePush()} disabled={pushBusy}>{pushBusy ? 'Updating…' : 'Disable browser push'}</button>
            : <button className="secondary" onClick={() => void enablePush()} disabled={pushBusy}>{pushBusy ? 'Enabling…' : 'Enable browser push'}</button>}
      {(!vapidPublicKey || !pushSupported) && <small className="events-notification-help">
        {!vapidPublicKey ? 'An administrator must configure the VAPID public key and server notification secrets.' : 'Use a supported browser on HTTPS to enable push notifications.'}
      </small>}
      {pushError && <p className="form-error events-push-error" role="alert">{pushError}</p>}
    </section>

    {loading
      ? <div className="events-loading"><LoaderCircle className="spin" size={22}/>Loading schedules…</div>
      : <>
        <section className="events-section">
          <div className="events-section-heading"><div><h2>Active schedules</h2><p>{activeSchedules.length} schedule{activeSchedules.length === 1 ? '' : 's'} · each occurrence has its own outcome</p></div></div>
          {activeSchedules.length === 0
            ? <div className="events-empty"><CalendarDays size={23}/><strong>No schedules yet</strong><span>Create a one-time event or a recurring class, workshop, or meeting.</span><button className="primary" onClick={() => openScheduleEditor()}><Plus size={15}/>Create a schedule</button></div>
            : <div className="event-schedule-grid">{activeSchedules.map(schedule => {
              const nextOccurrence = occurrences.find(item =>
                item.schedule_id === schedule.id
                && item.status === 'scheduled'
                && new Date(item.starts_at).getTime() >= Date.now(),
              )
              return <article className="event-schedule-card" key={schedule.id}>
                <div className="event-card-heading"><span className="event-category-dot"/><span className="event-category">{schedule.category}</span><div className="event-card-actions"><button className="icon-button" onClick={() => openScheduleEditor(schedule)} aria-label={`Edit ${schedule.title}`}><Pencil size={15}/></button><button className="icon-button event-cancel-icon" onClick={() => void cancelSchedule(schedule)} aria-label={`Cancel ${schedule.title}`}><X size={16}/></button></div></div>
                <h3>{schedule.title}</h3>
                <p className="event-recurrence">{formatRecurrence(schedule)}</p>
                <div className="event-schedule-meta"><Clock3 size={14}/><span>{schedule.start_time.slice(0, 5)}–{schedule.end_time.slice(0, 5)} · {schedule.time_zone}</span></div>
                {schedule.facility && <p className="event-facility">{schedule.facility}</p>}
                <div className="event-next-occurrence">
                  <span>Next occurrence</span>
                  <strong>{nextOccurrence ? formatOccurrenceDate(nextOccurrence) : 'Preparing upcoming dates…'}</strong>
                </div>
                <div className="event-reminder-badges">
                  <span><Bell size={12}/>{schedule.reminder_minutes_before.length === 0 ? 'No reminder' : `${schedule.reminder_minutes_before.map(formatReminderOffset).join(', ')} before`}</span>
                  <span>Follow-up {schedule.follow_up_minutes_after} min after</span>
                </div>
              </article>
            })}</div>}
        </section>

        <section className="events-section events-occurrence-section">
          <div className="events-section-heading"><div><h2>Upcoming &amp; recent occurrences</h2><p>Record what happened for one occurrence without changing its series.</p></div></div>
          {visibleOccurrences.length === 0
            ? <div className="events-empty events-empty-short"><span>No upcoming occurrences have been prepared yet.</span></div>
            : <div className="event-occurrence-list">{visibleOccurrences.map(occurrence => (
              <article className="event-occurrence-row" key={occurrence.id}>
                <div className="event-occurrence-date"><CalendarDays size={16}/><div><strong>{formatOccurrenceDate(occurrence)}</strong><span>Ends {formatOccurrenceEnd(occurrence)} · {occurrence.time_zone}</span></div></div>
                <div className="event-occurrence-main"><strong>{occurrence.title}</strong><span>{occurrence.category}{occurrence.facility ? ` · ${occurrence.facility}` : ''}</span></div>
                <div className={`event-occurrence-status ${occurrence.status}`}><span/>{occurrence.status === 'needs_details' ? 'Needs details' : occurrence.status === 'completed' ? 'Recorded' : 'Scheduled'}</div>
                {occurrence.follow_up_notified_at && occurrence.status === 'scheduled' && <span className="event-follow-up-pending">Follow-up sent</span>}
                {occurrence.status !== 'completed' && <button className="secondary event-outcome-button" onClick={() => openOutcome(occurrence)}>{occurrence.status === 'needs_details' ? 'Finish activity' : 'Update outcome'}</button>}
              </article>
            ))}</div>}
        </section>
      </>}

    {scheduleEditorOpen && <div className="modal-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget && !savingSchedule) setScheduleEditorOpen(false)
    }}>
      <form className="modal event-modal" onSubmit={event => void saveSchedule(event)}>
        <div className="modal-heading"><div><p className="eyebrow">{editingId ? 'EDIT SCHEDULE' : 'NEW SCHEDULE'}</p><h2>{editingId ? 'Update schedule' : 'Create schedule'}</h2></div><button type="button" className="icon-button" onClick={() => setScheduleEditorOpen(false)} aria-label="Close schedule editor"><X size={18}/></button></div>
        <div className="event-form-grid">
          <label className="event-form-wide">Activity title<input required maxLength={200} value={scheduleForm.title} onChange={event => updateScheduleField('title', event.target.value)}/></label>
          <label>Category<input required maxLength={100} value={scheduleForm.category} onChange={event => updateScheduleField('category', event.target.value)} placeholder="Class, workshop, meeting…"/></label>
          <label>Facility or location<input value={scheduleForm.facility} onChange={event => updateScheduleField('facility', event.target.value)}/></label>
          <label>Start date<input type="date" required min={editingId ? undefined : today} value={scheduleForm.start_date} onChange={event => updateScheduleField('start_date', event.target.value)}/></label>
          <label>Recurrence<select value={scheduleForm.recurrence} onChange={event => updateScheduleField('recurrence', event.target.value as Recurrence)}><option value="once">One time</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
          {scheduleForm.recurrence !== 'once' && <label>End date (optional)<input type="date" min={scheduleForm.start_date} value={scheduleForm.end_date} onChange={event => updateScheduleField('end_date', event.target.value)}/></label>}
          {scheduleForm.recurrence === 'weekly' && <fieldset className="event-weekday-fieldset"><legend>Repeat on</legend><div className="event-weekday-options">{weekdays.map(day => <label key={day.value}><input type="checkbox" checked={scheduleForm.selected_days.includes(day.value)} onChange={event => updateScheduleField('selected_days', event.target.checked ? [...scheduleForm.selected_days, day.value].sort() : scheduleForm.selected_days.filter(value => value !== day.value))}/><span>{day.label}</span></label>)}</div></fieldset>}
          {scheduleForm.recurrence === 'monthly' && <p className="event-form-hint event-form-wide">{Number(scheduleForm.start_date.slice(-2)) > 28 ? `Repeats on day ${Number(scheduleForm.start_date.slice(-2))}; shorter months use their final day.` : `Repeats on day ${Number(scheduleForm.start_date.slice(-2))} of each month.`}</p>}
          <label>Start time<input type="time" required value={scheduleForm.start_time} onChange={event => updateScheduleField('start_time', event.target.value)}/></label>
          <label>End time<input type="time" required value={scheduleForm.end_time} onChange={event => updateScheduleField('end_time', event.target.value)}/></label>
          <label className="event-form-wide">Time zone<input required value={scheduleForm.time_zone} onChange={event => updateScheduleField('time_zone', event.target.value)} placeholder="Africa/Accra"/></label>
          <fieldset className="event-weekday-fieldset">
            <legend>Reminders before (select any)</legend>
            <div className="event-weekday-options">{reminderOptions.map(option => <label key={option.value}>
              <input
                type="checkbox"
                checked={scheduleForm.reminder_minutes_before.includes(option.value)}
                onChange={event => updateScheduleField(
                  'reminder_minutes_before',
                  event.target.checked
                    ? [...scheduleForm.reminder_minutes_before, option.value].sort((a, b) => a - b)
                    : scheduleForm.reminder_minutes_before.filter(value => value !== option.value),
                )}
              />
              <span>{option.label}</span>
            </label>)}</div>
          </fieldset>
          <label>Follow-up after<select required value={scheduleForm.follow_up_minutes_after} onChange={event => updateScheduleField('follow_up_minutes_after', event.target.value)}><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option><option value="120">2 hours</option><option value="1440">1 day</option></select></label>
          <label className="event-form-wide">Description<textarea value={scheduleForm.description} onChange={event => updateScheduleField('description', event.target.value)}/></label>
        </div>
        <p className="event-form-hint">Occurrence generation keeps a rolling 90-day window for schedules without an end date. Editing the series preserves outcomes and changes made to individual occurrences.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="preview-actions"><button type="button" className="secondary" onClick={() => setScheduleEditorOpen(false)} disabled={savingSchedule}>Cancel</button><button className="primary" type="submit" disabled={savingSchedule}>{savingSchedule ? 'Saving…' : editingId ? 'Save changes' : 'Create schedule'}</button></div>
      </form>
    </div>}

    {selectedOccurrence && <div className="modal-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget && !preparingActivity && !confirmingActivity) closeOutcome()
    }}>
      <div className="modal event-modal event-outcome-modal">
        <div className="modal-heading"><div><p className="eyebrow">OCCURRENCE FOLLOW-UP</p><h2>{selectedOccurrence.title}</h2></div><button className="icon-button" onClick={closeOutcome} aria-label="Close outcome dialog"><X size={18}/></button></div>
        <p className="event-outcome-date">{formatOccurrenceDate(selectedOccurrence)} · {selectedOccurrence.category}</p>
        {!outcome && <div className="event-outcome-options">
          <button onClick={() => setOutcome('happened')}><Check size={17}/><span><strong>It happened</strong><small>Prepare an activity preview for confirmation.</small></span></button>
          <button onClick={() => setOutcome('postponed')}><RefreshCw size={17}/><span><strong>Postponed</strong><small>Choose the new date and time for this occurrence.</small></span></button>
          <button onClick={() => setOutcome('cancelled')}><X size={17}/><span><strong>Cancelled</strong><small>Cancel only this occurrence.</small></span></button>
          <button onClick={() => setOutcome('changed')}><Pencil size={17}/><span><strong>Changed</strong><small>Update details for this occurrence only.</small></span></button>
        </div>}
        {outcome === 'happened' && <>
          <p className="event-form-hint">Tell the assistant what actually happened. It will prepare a preview; nothing is added to Activity History until you confirm it.</p>
          <label className="event-field-label">Actual activity details<textarea className="event-details-input" value={activityDetails} onChange={event => setActivityDetails(event.target.value)} placeholder="What took place? Include any actual date, participants, outcomes, or challenges you want recorded."/></label>
          <button className="primary event-prepare-button" onClick={() => void prepareActivityPreview()} disabled={!activityDetails.trim() || preparingActivity}>{preparingActivity ? <><LoaderCircle className="spin" size={15}/>Preparing…</> : 'Prepare activity preview'}</button>
          {assistantReply && <div className="event-ai-reply"><strong>Assistant</strong><p>{assistantReply}</p></div>}
          {activityDraft && <div className="event-activity-preview">
            <div className="event-preview-heading"><div><span className="eyebrow">REVIEW BEFORE SAVING</span><strong>Activity History preview</strong></div><span className="event-confirmed-pill">Awaiting your confirmation</span></div>
            <div className="event-form-grid">
              <label>Title<input required value={activityDraft.title} onChange={event => updateDraftField('title', event.target.value)}/></label>
              <label>Category<input required value={activityDraft.category} onChange={event => updateDraftField('category', event.target.value)}/></label>
              <label>Date<input type="date" required value={activityDraft.activity_date} onChange={event => updateDraftField('activity_date', event.target.value)}/></label>
              <label>Facility<input value={activityDraft.facility ?? ''} onChange={event => updateDraftField('facility', event.target.value || null)}/></label>
              <label>Start time<input type="time" value={activityDraft.start_time?.slice(0, 5) ?? ''} onChange={event => updateDraftField('start_time', event.target.value || null)}/></label>
              <label>End time<input type="time" value={activityDraft.end_time?.slice(0, 5) ?? ''} onChange={event => updateDraftField('end_time', event.target.value || null)}/></label>
              <label>Participants<input type="number" min="0" value={activityDraft.participants ?? ''} onChange={event => updateDraftField('participants', event.target.value === '' ? null : Number(event.target.value))}/></label>
              <label>Organisation<input value={activityDraft.organisation ?? ''} onChange={event => updateDraftField('organisation', event.target.value || null)}/></label>
              <label className="event-form-wide">Description<textarea value={activityDraft.description ?? ''} onChange={event => updateDraftField('description', event.target.value || null)}/></label>
              <label className="event-form-wide">Challenges<textarea value={activityDraft.challenges ?? ''} onChange={event => updateDraftField('challenges', event.target.value || null)}/></label>
              <label className="event-form-wide">Additional notes<textarea value={activityDraft.additional_notes ?? ''} onChange={event => updateDraftField('additional_notes', event.target.value || null)}/></label>
            </div>
            <div className="preview-actions"><button className="secondary" onClick={() => setActivityDraft(null)} disabled={confirmingActivity}>Discard preview</button><button className="primary" onClick={() => void confirmActivity()} disabled={confirmingActivity}>{confirmingActivity ? 'Saving…' : 'Confirm & save activity'}</button></div>
          </div>}
        </>}
        {(outcome === 'postponed' || outcome === 'changed') && <div className="event-form-grid event-outcome-form">
          <label>Date<input type="date" required value={outcomeDate} onChange={event => setOutcomeDate(event.target.value)}/></label>
          {outcome === 'changed' && <label>Title<input required value={outcomeTitle} onChange={event => setOutcomeTitle(event.target.value)}/></label>}
          {outcome === 'changed' && <label>Category<input required value={outcomeCategory} onChange={event => setOutcomeCategory(event.target.value)}/></label>}
          <label>Start time<input type="time" required value={outcomeStartTime} onChange={event => setOutcomeStartTime(event.target.value)}/></label>
          <label>End time<input type="time" required value={outcomeEndTime} onChange={event => setOutcomeEndTime(event.target.value)}/></label>
          {outcome === 'changed' && <label>Facility<input value={outcomeFacility} onChange={event => setOutcomeFacility(event.target.value)}/></label>}
          {outcome === 'changed' && <label className="event-form-wide">Description<textarea value={outcomeDescription} onChange={event => setOutcomeDescription(event.target.value)}/></label>}
          <label className="event-form-wide">Notes<textarea value={outcomeNotes} onChange={event => setOutcomeNotes(event.target.value)} placeholder="Optional update or reason"/></label>
          <div className="event-form-wide preview-actions"><button className="secondary" onClick={() => setOutcome(null)}>Back</button><button className="primary" onClick={() => void saveOutcome()}>{outcome === 'postponed' ? 'Reschedule this occurrence' : 'Save occurrence changes'}</button></div>
        </div>}
        {outcome === 'cancelled' && <div className="event-cancel-outcome">
          <p>This cancels only this occurrence. The rest of the recurring schedule remains active.</p>
          <label className="event-field-label">Notes (optional)<textarea className="event-details-input" value={outcomeNotes} onChange={event => setOutcomeNotes(event.target.value)}/></label>
          <div className="preview-actions"><button className="secondary" onClick={() => setOutcome(null)}>Back</button><button className="danger-button" onClick={() => void saveOutcome()}>Cancel occurrence</button></div>
        </div>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </div>}
  </>
}
