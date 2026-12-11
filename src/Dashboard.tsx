import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Activity, Bot, CalendarDays, FileText, LoaderCircle, Plus, UserRound } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { User } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { formatDate } from './lib/date'
import { useOrganisation } from './lib/organisation'

type DashboardActivity = {
  id: string
  title: string
  category: string
  facility: string | null
  activity_date: string
}

function Dashboard({ user }: { user: User }) {
  const navigate = useNavigate()
  const { activeOrganisation, logoUrl } = useOrganisation()
  const activeOrganisationId = activeOrganisation?.id
  const [activities, setActivities] = useState<DashboardActivity[]>([])
  const [reportCount, setReportCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const client = supabase
  const [today] = useState(() => new Date())
  const monthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const months = Array.from({ length: 6 }, (_, index) => new Date(today.getFullYear(), today.getMonth() - 5 + index, 1))
  const firstMonth = months[0]
  const fromDate = `${firstMonth.getFullYear()}-${String(firstMonth.getMonth() + 1).padStart(2, '0')}-01`
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

  useEffect(() => {
    if (!client || !activeOrganisationId) return
    let active = true
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const pageSize = 1000
        const getActivityPage = (from: number, to: number) => client.from('activities')
          .select('id,title,category,facility,activity_date', { count: 'exact' })
          .eq('organisation_id', activeOrganisationId)
          .eq('status', 'confirmed')
          .gte('activity_date', fromDate)
          .lte('activity_date', todayKey)
          .order('activity_date', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)
        const [activityResult, reportResult] = await Promise.all([
          getActivityPage(0, pageSize - 1),
          client.from('reports').select('id', { count: 'exact', head: true }).eq('organisation_id', activeOrganisationId),
        ])
        if (!active) return
        if (activityResult.error) throw new Error(`Could not load activities: ${activityResult.error.message}`)
        if (reportResult.error) throw new Error(`Could not load reports: ${reportResult.error.message}`)
        if (activityResult.data === null || activityResult.count === null || reportResult.count === null) {
          throw new Error('Supabase returned an incomplete dashboard response. Please retry.')
        }
        const allActivities = activityResult.data as DashboardActivity[]
        for (let offset = pageSize; offset < activityResult.count; offset += pageSize) {
          const { data, error: pageError } = await getActivityPage(offset, offset + pageSize - 1)
          if (pageError) throw new Error(`Could not load activity records: ${pageError.message}`)
          if (data === null) throw new Error('Supabase returned an incomplete activity page. Please retry.')
          allActivities.push(...data as DashboardActivity[])
        }
        setActivities(allActivities)
        setReportCount(reportResult.count)
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unexpected error loading dashboard data.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [client, fromDate, retry, todayKey, activeOrganisationId])

  const currentMonthActivities = activities.filter(activity => activity.activity_date.startsWith(monthKey))
  const trainingCount = currentMonthActivities.filter(activity => activity.category.toLowerCase().includes('training')).length
  const conferenceCount = currentMonthActivities.filter(activity =>
    activity.category.toLowerCase().includes('conference') || (activity.facility ?? '').toLowerCase().includes('conference room'),
  ).length
  const generalCount = currentMonthActivities.filter(activity => activity.category.toLowerCase().includes('general')).length
  const chart = months.map(month => {
    const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`
    return {
      month: month.toLocaleDateString('en', { month: 'short' }),
      activities: activities.filter(activity => activity.activity_date.startsWith(key)).length,
    }
  })
  const firstName = displayFirstName(user)
  const todayLabel = today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

  if (loading) return <div className="dashboard-loading"><LoaderCircle className="spin" size={24}/>Loading dashboard data…</div>
  if (error) return <section className="card dashboard-error" role="alert"><h2>Dashboard data couldn’t be loaded</h2><p>{error}</p><button className="primary" onClick={() => setRetry(value => value + 1)}>Retry</button></section>

  return <>
    <section className="dashboard-hero">
      <div className="dashboard-hero-content">
        <div className="dashboard-organisation-brand">
          {logoUrl && <img src={logoUrl} alt={`${activeOrganisation?.name ?? 'Organisation'} logo`} />}
          <strong>{activeOrganisation?.name ?? 'Organisation'}</strong>
        </div>
        <p className="dashboard-live-label"><span/>LIVE ACTIVITY SNAPSHOT</p>
        <h1>Welcome back, {firstName}</h1>
        <p className="dashboard-hero-date"><CalendarDays size={15}/>{todayLabel}</p>
        <div className="dashboard-hero-facts">
          <span><Activity size={15}/>{currentMonthActivities.length} confirmed this month</span>
          <span><FileText size={15}/>{reportCount} saved reports</span>
        </div>
        <div className="dashboard-hero-actions">
          <button className="primary" onClick={()=>navigate('/assistant')}><Plus size={17}/>Record activity</button>
          <button className="hero-secondary" onClick={()=>navigate('/reports')}><FileText size={16}/>Draft a report</button>
        </div>
      </div>
      <div className="dashboard-hero-visual" aria-hidden="true"><div className="dashboard-orbit dashboard-orbit-outer"/><div className="dashboard-orbit dashboard-orbit-inner"/><div className="dashboard-hero-orb"/></div>
    </section>
    <div className="stats-grid">
      <Stat label="Activities this month" value={currentMonthActivities.length} icon={<Activity size={20}/>} tone="blue"/>
      <Stat label="Training sessions" value={trainingCount} icon={<span>01</span>} tone="purple"/>
      <Stat label="Conference activities" value={conferenceCount} icon={<CalendarDays size={20}/>} tone="orange"/>
      <Stat label="General activities" value={generalCount} icon={<UserRound size={20}/>} tone="purple"/>
      <Stat label="Reports generated" value={reportCount} icon={<FileText size={20}/>} tone="green"/>
    </div>
    <div className="dashboard-grid">
      <section className="card chart-card"><CardHeading title="Activity overview" subtitle="Past six months · confirmed records"/><ResponsiveContainer width="100%" height={250}><BarChart data={chart} margin={{left:-25,right:8}}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf0f5"/><XAxis dataKey="month" axisLine={false} tickLine={false}/><YAxis allowDecimals={false} axisLine={false} tickLine={false}/><Tooltip/><Bar dataKey="activities" fill="#2f63d4" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></section>
      <section className="card recent-card"><div className="card-heading"><CardHeading title="Recent activities" subtitle="Latest confirmed records"/><button className="text-button" onClick={()=>navigate('/history')}>View all</button></div>{activities.slice(0, 5).length === 0 ? <div className="empty-state">No confirmed activities in the past six months.</div> : activities.slice(0,5).map(activity=><div className="recent-row" key={activity.id}><div className="recent-icon"><Activity size={16}/></div><div><strong>{activity.title}</strong><span>{activity.facility || 'Location not specified'} · {formatDate(activity.activity_date)}</span></div></div>)}</section>
    </div>
    <div className="quick-actions"><button onClick={()=>navigate('/assistant')}><Bot size={20}/><span><strong>Open AI Assistant</strong><small>Record or ask about activities</small></span></button><button onClick={()=>navigate('/history')}><CalendarDays size={20}/><span><strong>Browse activity history</strong><small>Explore records by date or category</small></span></button><button onClick={()=>navigate('/events')}><CalendarDays size={20}/><span><strong>Plan an activity</strong><small>Schedule an event or recurring class</small></span></button></div>
  </>
}

function displayFirstName(user: User) {
  const fullName = user.user_metadata?.full_name
  if (typeof fullName === 'string' && fullName.trim()) return fullName.trim().split(/\s+/)[0]
  return user.email?.split('@')[0] || 'there'
}

function CardHeading({title,subtitle}:{title:string;subtitle:string}){return <div><h2>{title}</h2><p>{subtitle}</p></div>}
function Stat({label,value,icon,tone}:{label:string;value:number;icon:ReactNode;tone:string}){return <div className="stat-card"><div className={`stat-icon ${tone}`}>{icon}</div><div><span>{label}</span><strong>{value}</strong></div></div>}

export default Dashboard
