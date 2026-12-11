import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Activity, CalendarDays, ChevronLeft, ChevronRight, List, LoaderCircle, Plus, Search, X } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { formatDate, localDateKey } from './lib/date'
import { useOrganisation } from './lib/organisation'

type ActivityStatus = 'Draft' | 'Confirmed' | 'Archived'
type IacActivity = {
  id: string; title: string; category: string; facility: string; description: string
  date: string; startTime?: string; endTime?: string; participants?: number
  organisation?: string; challenges?: string; status: ActivityStatus
}

function History({ user }: { user: User }) {
  const { activeOrganisation } = useOrganisation()
  const activeOrganisationId = activeOrganisation?.id
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedActivityId = searchParams.get('activity_id')
  const [items, setItems] = useState<IacActivity[]>([])
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list')
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [editing, setEditing] = useState<IacActivity | null>(null)
  const [viewingId, setViewingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<IacActivity | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const client = supabase
  const fields = 'id,title,category,facility,description,activity_date,start_time,end_time,participants,organisation,challenges,status'

  useEffect(() => {
    if (!client || !activeOrganisationId) return
    let active = true
    const loadActivities = async () => {
      setLoading(true)
      setError('')
      try {
        const pageSize = 1000
        const getPage = (from: number, to: number) => client.from('activities')
          .select(fields, { count: 'exact' })
          .eq('organisation_id', activeOrganisationId)
          .eq('user_id', user.id)
          .order('activity_date', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)
        const { data: firstPage, count, error: loadError } = await getPage(0, pageSize - 1)
        if (loadError) throw new Error(`Could not load activities: ${loadError.message}`)
        if (firstPage === null || count === null) throw new Error('Supabase returned an incomplete activity list.')
        const rows = firstPage
        for (let offset = pageSize; offset < count; offset += pageSize) {
          const { data, error: pageError } = await getPage(offset, offset + pageSize - 1)
          if (pageError) throw new Error(`Could not load activities: ${pageError.message}`)
          if (data === null) throw new Error('Supabase returned an incomplete activity page.')
          rows.push(...data)
        }
        if (active) setItems(rows.map(row => ({
          id: row.id,
          title: row.title,
          category: row.category,
          facility: row.facility ?? '',
          description: row.description ?? '',
          date: row.activity_date,
          ...(row.start_time ? { startTime: row.start_time } : {}),
          ...(row.end_time ? { endTime: row.end_time } : {}),
          ...(row.participants !== null ? { participants: row.participants } : {}),
          ...(row.organisation ? { organisation: row.organisation } : {}),
          ...(row.challenges ? { challenges: row.challenges } : {}),
          status: row.status === 'confirmed' ? 'Confirmed' : row.status === 'archived' ? 'Archived' : 'Draft',
        })))
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unexpected error loading activities.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadActivities()
    return () => { active = false }
  }, [client, fields, user.id, activeOrganisationId])

  const viewing = requestedActivityId
    ? items.find(item => item.id === requestedActivityId) ?? null
    : items.find(item => item.id === viewingId) ?? null
  const activityLinkMissing = Boolean(requestedActivityId && !loading && !items.some(item => item.id === requestedActivityId))

  const closeDetails = () => {
    setViewingId(null)
    setSearchParams(params => {
      params.delete('activity_id')
      return params
    }, { replace: true })
  }
  const openDetails = (activity: IacActivity) => {
    setViewingId(activity.id)
    if (requestedActivityId) {
      setSearchParams(params => {
        params.delete('activity_id')
        return params
      }, { replace: true })
    }
  }

  const save = async (activity: IacActivity) => {
    if (!client || saving) return
    setSaving(true)
    setError('')
    const values = {
      title: activity.title.trim(),
      category: activity.category.trim(),
      facility: activity.facility.trim() || null,
      description: activity.description.trim() || null,
      activity_date: activity.date,
      start_time: activity.startTime || null,
      end_time: activity.endTime || null,
      participants: activity.participants ?? null,
      organisation: activity.organisation ?? null,
      challenges: activity.challenges ?? null,
      status: activity.status.toLowerCase(),
      updated_at: new Date().toISOString(),
    }
    try {
      const result = activity.id
        ? await client.from('activities').update(values).eq('id', activity.id).eq('user_id', user.id).select(fields).single()
        : await client.from('activities').insert({ ...values, user_id: user.id, organisation_id: activeOrganisation?.id }).select(fields).single()
      if (result.error) throw new Error(`Could not save the activity: ${result.error.message}`)
      const row = result.data
      const saved: IacActivity = {
        id: row.id,
        title: row.title,
        category: row.category,
        facility: row.facility ?? '',
        description: row.description ?? '',
        date: row.activity_date,
        ...(row.start_time ? { startTime: row.start_time } : {}),
        ...(row.end_time ? { endTime: row.end_time } : {}),
        ...(row.participants !== null ? { participants: row.participants } : {}),
        ...(row.organisation ? { organisation: row.organisation } : {}),
        ...(row.challenges ? { challenges: row.challenges } : {}),
        status: row.status === 'confirmed' ? 'Confirmed' : row.status === 'archived' ? 'Archived' : 'Draft',
      }
      setItems(current => current.some(item => item.id === saved.id)
        ? current.map(item => item.id === saved.id ? saved : item)
        : [saved, ...current])
      setEditing(null)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unexpected error saving the activity.')
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!client || !deleting || saving) return
    setSaving(true)
    setError('')
    try {
      const { data, error: deleteError } = await client.from('activities')
        .delete()
        .eq('id', deleting.id)
        .eq('user_id', user.id)
        .select('id')
        .maybeSingle()
      if (deleteError) throw new Error(`Could not delete the activity: ${deleteError.message}`)
      if (!data) throw new Error('The activity was not deleted; it may already have been removed.')
      setItems(current => current.filter(item => item.id !== deleting.id))
      setDeleting(null)
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Unexpected error deleting the activity.')
    } finally {
      setSaving(false)
    }
  }

  const filteredItems = items.filter(activity =>
    (category === 'All' || activity.category === category) &&
    `${activity.title} ${activity.description} ${activity.facility}`.toLowerCase().includes(search.toLowerCase()),
  )
  const displayedItems = selectedDate
    ? filteredItems.filter(activity => activity.date === selectedDate)
    : filteredItems
  const confirmedCount = items.filter(activity => activity.status === 'Confirmed').length
  const draftCount = items.filter(activity => activity.status === 'Draft').length
  const archivedCount = items.filter(activity => activity.status === 'Archived').length
  const calendarYear = calendarMonth.getFullYear()
  const calendarMonthIndex = calendarMonth.getMonth()
  const calendarMonthLabel = calendarMonth.toLocaleDateString('en', { month: 'long', year: 'numeric' })
  const calendarOffset = (new Date(calendarYear, calendarMonthIndex, 1).getDay() + 6) % 7
  const calendarDayCount = new Date(calendarYear, calendarMonthIndex + 1, 0).getDate()
  const calendarCellCount = Math.ceil((calendarOffset + calendarDayCount) / 7) * 7
  const calendarCells = Array.from({ length: calendarCellCount }, (_, index) => {
    const day = index - calendarOffset + 1
    return day > 0 && day <= calendarDayCount
      ? localDateKey(new Date(calendarYear, calendarMonthIndex, day))
      : null
  })
  const calendarActivityCounts = new Map<string, number>()
  for (const activity of filteredItems) {
    if (activity.date.startsWith(`${calendarYear}-${String(calendarMonthIndex + 1).padStart(2, '0')}`)) {
      calendarActivityCounts.set(activity.date, (calendarActivityCounts.get(activity.date) ?? 0) + 1)
    }
  }
  const selectedDayItems = selectedDate
    ? displayedItems.filter(activity => activity.date === selectedDate)
    : []

  return <>
    <div className="history-page-heading">
      <div><p className="eyebrow">YOUR ORGANISATION RECORDS</p><h1>Activity History</h1><p>Browse confirmed activities, drafts, and archived records by date.</p></div>
      <button className="primary" onClick={() => setEditing({ id: '', title: '', category: 'Training', facility: '', description: '', date: localDateKey(), status: 'Draft' })}><Plus size={18}/>New activity</button>
    </div>
    <div className="history-summary">
      <div className="history-summary-card"><span className="summary-mark confirmed-mark"/><span>Confirmed</span><strong>{loading ? '—' : confirmedCount}</strong></div>
      <div className="history-summary-card"><span className="summary-mark draft-mark"/><span>Drafts</span><strong>{loading ? '—' : draftCount}</strong></div>
      <div className="history-summary-card"><span className="summary-mark archived-mark"/><span>Archived</span><strong>{loading ? '—' : archivedCount}</strong></div>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {activityLinkMissing && <p className="form-error" role="alert">That activity was not found in your account.</p>}
    <div className="history-toolbar">
      <div className="history-filters">
        <div className="search-box"><Search size={17}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search activities"/></div>
        <select value={category} onChange={event => setCategory(event.target.value)} aria-label="Filter by category"><option>All</option><option>Training</option><option>Conference</option><option>Internet Lounge</option><option>General</option></select>
      </div>
      <div className="history-view-toggle" role="group" aria-label="Activity display">
        <button className={viewMode === 'list' ? 'active' : ''} aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}><List size={16}/>List</button>
        <button className={viewMode === 'calendar' ? 'active' : ''} aria-pressed={viewMode === 'calendar'} onClick={() => setViewMode('calendar')}><CalendarDays size={16}/>Calendar</button>
      </div>
    </div>
    {selectedDate && <div className="history-date-filter"><span>Showing records for <strong>{formatDate(selectedDate)}</strong></span><button onClick={() => setSelectedDate(null)}>Clear date</button></div>}
    {editing && <div className="modal-backdrop"><div className="modal"><div className="modal-heading"><h2>{editing.id ? 'Edit activity' : 'Create activity'}</h2><button className="icon-button" onClick={() => setEditing(null)} aria-label="Close activity form"><X size={18}/></button></div>{error && <p className="form-error" role="alert">{error}</p>}<ActivityForm key={editing.id || 'new'} activity={editing} onSave={activity => void save(activity)} saving={saving}/></div></div>}
    {deleting && <div className="modal-backdrop"><div className="modal confirm-delete-modal"><div className="modal-heading"><h2>Delete activity?</h2><button className="icon-button" onClick={() => setDeleting(null)} aria-label="Cancel delete"><X size={18}/></button></div><p><strong>{deleting.title}</strong> from {formatDate(deleting.date)} will be permanently deleted.</p><div className="preview-actions"><button className="secondary" onClick={() => setDeleting(null)} disabled={saving}>Cancel</button><button className="danger-button" onClick={() => void confirmDelete()} disabled={saving}>{saving ? 'Deleting…' : 'Confirm delete'}</button></div></div></div>}
    {viewing && <div className="modal-backdrop"><section className="modal activity-details-modal">
      <div className="modal-heading"><div><p className="eyebrow">ACTIVITY RECORD</p><h2>{viewing.title}</h2></div><button className="icon-button" onClick={closeDetails} aria-label="Close activity details"><X size={18}/></button></div>
      <div className="activity-details-meta"><span className={`status ${viewing.status.toLowerCase()}`}>{viewing.status}</span><span>{viewing.category}</span><span>{formatDate(viewing.date)}</span></div>
      <dl className="activity-details-list">{[
        ['Facility', viewing.facility], ['Description', viewing.description], ['Start time', viewing.startTime],
        ['End time', viewing.endTime], ['Participants', viewing.participants], ['Organisation', viewing.organisation],
        ['Challenges', viewing.challenges],
      ].filter(([, value]) => value !== undefined && value !== '').map(([label, value]) => <div key={String(label)}><dt>{label}</dt><dd>{String(value)}</dd></div>)}</dl>
      <div className="preview-actions"><button className="secondary" onClick={closeDetails}>Close</button><button className="primary" onClick={() => { setEditing(viewing); closeDetails() }}>Edit activity</button></div>
    </section></div>}
    {viewMode === 'calendar' ? <div className="activity-calendar-layout">
      <section className="card activity-calendar">
        <div className="activity-calendar-heading">
          <div><p className="eyebrow">ACTIVITY CALENDAR</p><h2>{calendarMonthLabel}</h2></div>
          <div className="calendar-month-nav">
            <button aria-label="Previous month" onClick={() => { setSelectedDate(null); setCalendarMonth(month => new Date(month.getFullYear(), month.getMonth() - 1, 1)) }}><ChevronLeft size={18}/></button>
            <button aria-label="Next month" onClick={() => { setSelectedDate(null); setCalendarMonth(month => new Date(month.getFullYear(), month.getMonth() + 1, 1)) }}><ChevronRight size={18}/></button>
          </div>
        </div>
        <div className="calendar-weekdays">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <span key={day}>{day}</span>)}</div>
        <div className="calendar-day-grid">
          {calendarCells.map((date, index) => {
            if (!date) return <span className="calendar-day empty" key={`empty-${index}`}/>
            const count = calendarActivityCounts.get(date) ?? 0
            return <button
              className={`calendar-day${count ? ' has-activity' : ''}${selectedDate === date ? ' selected' : ''}${date === localDateKey() ? ' today' : ''}`}
              key={date}
              aria-pressed={selectedDate === date}
              aria-label={`${formatDate(date)}, ${count} ${count === 1 ? 'activity' : 'activities'}`}
              onClick={() => setSelectedDate(current => current === date ? null : date)}
            ><span>{Number(date.slice(-2))}</span>{count > 0 && <small>{count}</small>}</button>
          })}
        </div>
        <div className="calendar-legend"><span/><span>Days with activity records</span><strong>{filteredItems.length} matching record(s)</strong></div>
      </section>
      <section className="card selected-day-panel">
        <div className="selected-day-heading"><p className="eyebrow">{selectedDate ? 'SELECTED DAY' : 'DAY DETAILS'}</p><h2>{selectedDate ? formatDate(selectedDate) : 'Choose a date'}</h2></div>
        {loading ? <div className="empty-state"><LoaderCircle className="spin" size={22}/>Loading activities…</div>
          : selectedDate && selectedDayItems.length > 0 ? <div className="selected-day-activities">{selectedDayItems.map(activity => <article className="calendar-activity-card" key={activity.id}>
            <div className="calendar-activity-meta"><span className={`status ${activity.status.toLowerCase()}`}>{activity.status}</span><span>{activity.category}</span></div>
            <h3>{activity.title}</h3>
            <p>{activity.facility || 'Facility not specified'} · {activity.startTime || formatDate(activity.date)}</p>
            {activity.description && <p className="calendar-activity-description">{activity.description}</p>}
            <div className="calendar-activity-actions"><button className="row-action" onClick={() => setEditing(activity)}>Edit</button><button className="row-action danger-text" onClick={() => setDeleting(activity)}>Delete</button></div>
          </article>)}</div>
          : selectedDate ? <div className="empty-state calendar-no-activities"><CalendarDays size={28}/><strong>No matching activities</strong><span>Try another date or adjust your filters.</span></div>
            : <div className="empty-state calendar-no-activities"><CalendarDays size={28}/><strong>Your activity, by day</strong><span>Select a date with a marker to see its records.</span></div>}
      </section>
    </div> : <div className="table-card"><table><thead><tr><th>Activity</th><th>Category</th><th>Facility</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead><tbody>{displayedItems.map(activity=><tr key={activity.id}><td><strong>{activity.title}</strong><span>{activity.description}</span></td><td>{activity.category}</td><td>{activity.facility}</td><td>{formatDate(activity.date)}</td><td><span className={`status ${activity.status.toLowerCase()}`}>{activity.status}</span></td><td><button className="row-action" onClick={() => openDetails(activity)}>View</button><button className="row-action" onClick={() => setEditing(activity)}>Edit</button><button className="row-action danger-text" onClick={() => setDeleting(activity)}>Delete</button></td></tr>)}</tbody></table>{loading ? <div className="empty-state"><LoaderCircle className="spin" size={22}/>Loading activities…</div> : displayedItems.length === 0 && <div className="empty-state"><Activity size={28}/><strong>No activities match this view</strong><span>Try clearing a filter or add a new activity.</span></div>}</div>}
  </>
}

function ActivityForm({activity,onSave,saving}:{activity:IacActivity;onSave:(a:IacActivity)=>void;saving:boolean}) {
  const [form,setForm]=useState(activity)
  const update=(key:keyof IacActivity,value:any)=>setForm({...form,[key]:value})
  return <div className="activity-form"><div className="form-grid"><label>Title<input value={form.title} onChange={e=>update('title',e.target.value)} required/></label><label>Date<input type="date" value={form.date} onChange={e=>update('date',e.target.value)} required/></label></div><div className="form-grid"><label>Category<select value={form.category} onChange={e=>update('category',e.target.value)}><option>Training</option><option>Conference</option><option>Internet Lounge</option><option>General</option></select></label><label>Facility<input value={form.facility} onChange={e=>update('facility',e.target.value)}/></label></div><label>Description<textarea value={form.description} onChange={e=>update('description',e.target.value)}/></label><label>Participants<input type="number" min="0" value={form.participants??''} onChange={e=>update('participants',e.target.value?Number(e.target.value):undefined)}/></label><div className="preview-actions"><button className="secondary" disabled={!form.title.trim()||!form.date||saving} onClick={()=>onSave({...form,status:'Draft'})}>Save draft</button><button className="primary" disabled={!form.title.trim()||!form.date||saving} onClick={()=>onSave({...form,status:'Confirmed'})}>{saving?'Saving…':'Confirm & save'}</button></div></div>
}

export default History
