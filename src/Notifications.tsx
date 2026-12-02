import { useEffect, useState } from 'react'
import { Bell, Check, LoaderCircle } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { User } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'

type AppNotification = {
  id: string
  kind: 'reminder' | 'follow_up'
  title: string
  body: string
  url: string
  created_at: string
  read_at: string | null
}

export default function Notifications({ user }: { user: User }) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [items, setItems] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const client = supabase
    if (!client) return
    let active = true
    const load = async () => {
      setLoading(true)
      setError('')
      const { data, error: loadError } = await client.from('in_app_notifications')
        .select('id,kind,title,body,url,created_at,read_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(100)
      if (!active) return
      if (loadError) setError(`Could not load notifications: ${loadError.message}`)
      else setItems(data ?? [])
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [user.id])

  const markRead = async (item: AppNotification) => {
    const client = supabase
    if (!client || item.read_at || savingId) return
    setSavingId(item.id)
    setError('')
    const readAt = new Date().toISOString()
    const { data, error: updateError } = await client.from('in_app_notifications')
      .update({ read_at: readAt })
      .eq('id', item.id)
      .eq('user_id', user.id)
      .is('read_at', null)
      .select('id')
      .maybeSingle()
    if (updateError) setError(`Could not mark the notification as read: ${updateError.message}`)
    else if (!data) setError('The notification was not updated; it may already have been read.')
    else setItems(current => current.map(row => row.id === item.id ? { ...row, read_at: readAt } : row))
    setSavingId(null)
  }

  const openNotification = (item: AppNotification) => {
    const url = new URL(item.url, window.location.origin)
    const localPath = `${url.pathname}${url.search}`
    if (url.pathname === '/events') navigate(localPath)
    else navigate('/events')
    if (!item.read_at) void markRead(item)
  }

  const highlightedId = searchParams.get('notification_id')
  const unreadCount = items.filter(item => !item.read_at).length

  return <>
    <div className="page-heading"><div><p className="eyebrow">EVENT UPDATES</p><h1>Notifications</h1></div><span className="notification-count">{unreadCount} unread</span></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <div className="dashboard-loading"><LoaderCircle className="spin" size={20}/>Loading notifications…</div>
      : items.length === 0 ? <section className="card notifications-empty"><Bell size={24}/><strong>You’re all caught up</strong><span>Event reminders and follow-ups will appear here.</span></section>
        : <section className="card notifications-list">{items.map(item => <article className={`notification-row${item.read_at ? ' read' : ' unread'}${highlightedId === item.id ? ' highlighted' : ''}`} key={item.id}>
          <div className="notification-icon"><Bell size={17}/></div>
          <div className="notification-copy"><div className="notification-title"><strong>{item.title}</strong><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time></div><p>{item.body}</p><div className="notification-actions">
            <button className="text-button" onClick={() => openNotification(item)}>Open event</button>
            {!item.read_at && <button className="text-button" onClick={() => void markRead(item)} disabled={savingId === item.id}>{savingId === item.id ? 'Saving…' : <><Check size={14}/>Mark read</>}</button>}
          </div></div>
          {!item.read_at && <span className="notification-unread-dot" aria-label="Unread"/>}
        </article>)}</section>}
  </>
}
