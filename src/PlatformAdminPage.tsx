import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Activity, Building2, CalendarDays, FileText, LoaderCircle, Users } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { supabase } from './lib/supabase'
import { useOrganisation } from './lib/organisation'

type OrganisationOverview = {
  organisation_id: string
  name: string
  slug: string
  organisation_type: string
  status: 'active' | 'suspended'
  created_at: string
  active_members: number
  activity_count: number
  report_count: number
  upcoming_event_count: number
}

type OverviewResult = { organisations: OrganisationOverview[] } | { error: string }

function PlatformAdminPage() {
  const navigate = useNavigate()
  const { isPlatformAdmin, switchOrganisation } = useOrganisation()
  const [organisations, setOrganisations] = useState<OrganisationOverview[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [switchingId, setSwitchingId] = useState('')
  const client = supabase

  const loadOverview = useCallback(async (): Promise<OverviewResult> => {
    if (!client || !isPlatformAdmin) {
      return { error: 'Platform administrator access is required.' }
    }
    try {
      const { data, error: overviewError } = await client.rpc('get_platform_admin_overview')
      if (overviewError) {
        return { error: `Could not load platform overview: ${overviewError.message}` }
      }
      return { organisations: (data ?? []) as OrganisationOverview[] }
    } catch (overviewError) {
      return { error: overviewError instanceof Error ? overviewError.message : 'Could not load platform overview.' }
    }
  }, [client, isPlatformAdmin])

  useEffect(() => {
    let active = true
    void loadOverview().then(result => {
      if (!active) return
      if ('organisations' in result) setOrganisations(result.organisations)
      setError('error' in result ? result.error : '')
      setLoading(false)
    })
    return () => { active = false }
  }, [loadOverview])

  const totals = organisations.reduce((result, organisation) => ({
    activeOrganisations: result.activeOrganisations + (organisation.status === 'active' ? 1 : 0),
    members: result.members + Number(organisation.active_members),
    activities: result.activities + Number(organisation.activity_count),
    reports: result.reports + Number(organisation.report_count),
    upcomingEvents: result.upcomingEvents + Number(organisation.upcoming_event_count),
  }), { activeOrganisations: 0, members: 0, activities: 0, reports: 0, upcomingEvents: 0 })

  const refreshOverview = async () => {
    setLoading(true)
    setError('')
    const result = await loadOverview()
    if ('organisations' in result) setOrganisations(result.organisations)
    setError('error' in result ? result.error : '')
    setLoading(false)
  }

  const openWorkspace = async (organisationId: string) => {
    setSwitchingId(organisationId)
    setError('')
    try {
      const switched = await switchOrganisation(organisationId)
      if (!switched) {
        setError('Could not open this workspace. Check the organisation status and try again.')
      } else {
        navigate('/')
      }
    } catch (switchError) {
      setError(switchError instanceof Error ? switchError.message : 'Could not open this workspace.')
    } finally {
      setSwitchingId('')
    }
  }

  if (!isPlatformAdmin) {
    return <section className="card dashboard-error" role="alert">
      <h1>Platform administrator access required</h1>
      <p>This overview is available only to the platform administrator.</p>
    </section>
  }

  return <>
    <div className="page-heading">
      <div><p className="eyebrow">PLATFORM</p><h1>Administration</h1></div>
      <button className="secondary" type="button" onClick={() => void refreshOverview()} disabled={loading}>Refresh overview</button>
    </div>
    <p className="platform-admin-intro">Monitor workspace activity across the platform. This page shows aggregate counts only; organisation records remain isolated within their workspaces.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading
      ? <div className="dashboard-loading"><LoaderCircle className="spin" size={22}/>Loading platform overview…</div>
      : <>
        <div className="platform-admin-stats">
          <PlatformStat label="Active organisations" value={totals.activeOrganisations} icon={<Building2 size={20}/>} />
          <PlatformStat label="Active memberships" value={totals.members} icon={<Users size={20}/>} />
          <PlatformStat label="Activities recorded" value={totals.activities} icon={<Activity size={20}/>} />
          <PlatformStat label="Reports saved" value={totals.reports} icon={<FileText size={20}/>} />
          <PlatformStat label="Upcoming events" value={totals.upcomingEvents} icon={<CalendarDays size={20}/>} />
        </div>
        <section className="card platform-organisation-list">
          <div className="card-heading"><div><h2>Organisation workspaces</h2><p>{organisations.length} workspace(s)</p></div></div>
          {organisations.length === 0
            ? <div className="empty-state"><Building2 size={30}/><strong>No organisations have been created</strong><span>Create workspaces in Supabase to see them here.</span></div>
            : <div className="platform-table-scroll"><table>
              <thead><tr>
                <th>Organisation</th><th>Status</th><th>Members</th><th>Activities</th><th>Reports</th><th>Upcoming</th><th></th>
              </tr></thead>
              <tbody>{organisations.map(organisation => <tr key={organisation.organisation_id}>
                <td><strong>{organisation.name}</strong><span>{organisation.organisation_type} · {organisation.slug}</span></td>
                <td><span className={`status ${organisation.status === 'active' ? 'confirmed' : 'archived'}`}>{organisation.status}</span></td>
                <td>{Number(organisation.active_members).toLocaleString()}</td>
                <td>{Number(organisation.activity_count).toLocaleString()}</td>
                <td>{Number(organisation.report_count).toLocaleString()}</td>
                <td>{Number(organisation.upcoming_event_count).toLocaleString()}</td>
                <td><button className="secondary" type="button" disabled={organisation.status !== 'active' || switchingId === organisation.organisation_id} onClick={() => void openWorkspace(organisation.organisation_id)}>
                  {switchingId === organisation.organisation_id ? 'Opening…' : 'Open workspace'}
                </button></td>
              </tr>)}</tbody>
            </table></div>}
        </section>
      </>}
  </>
}

function PlatformStat({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return <article className="card platform-stat">
    <div className="platform-stat-icon">{icon}</div>
    <div><span>{label}</span><strong>{value.toLocaleString()}</strong></div>
  </article>
}

export default PlatformAdminPage
