import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type Organisation = {
  id: string
  name: string
  slug: string
  organisation_type: string
  logo_path: string | null
  primary_color: string
  secondary_color: string
  accent_color: string
  status: 'active' | 'suspended'
}

export type OrganisationMembership = {
  role: 'owner' | 'admin' | 'member' | 'viewer'
  organisation: Organisation
}

type OrganisationContextValue = {
  organisations: OrganisationMembership[]
  activeOrganisation: Organisation | null
  activeRole: OrganisationMembership['role'] | null
  isPlatformAdmin: boolean
  accountActive: boolean
  logoUrl: string | null
  loading: boolean
  error: string
  switchOrganisation: (organisationId: string) => Promise<boolean>
  refresh: () => Promise<void>
}

const OrganisationContext = createContext<OrganisationContextValue | null>(null)

export function OrganisationProvider({ user, children }: { user: User; children: ReactNode }) {
  const [organisations, setOrganisations] = useState<OrganisationMembership[]>([])
  const [activeOrganisation, setActiveOrganisation] = useState<Organisation | null>(null)
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false)
  const [accountActive, setAccountActive] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const client = supabase
    if (!client) {
      setLoading(false)
      setError('Supabase is not configured.')
      return
    }
    setError('')
    try {
      const { data: profile, error: profileError } = await client
        .from('profiles')
        .select('active_organisation_id,platform_role,account_status')
        .eq('id', user.id)
        .maybeSingle()
      if (profileError) throw new Error(profileError.message)
      const activeAccount = profile?.account_status !== 'inactive'
      setAccountActive(activeAccount)
      setIsPlatformAdmin(profile?.platform_role === 'super_admin' && activeAccount)
      if (!activeAccount) {
        setOrganisations([])
        setActiveOrganisation(null)
        setLogoUrl(null)
        setError('This account has been deactivated. Contact the platform administrator.')
        return
      }

      const { data, error: membershipError } = await client
        .from('organisation_members')
        .select('role,organisation:organisations(*)')
        .eq('user_id', user.id)
        .eq('status', 'active')
      if (membershipError) throw new Error(membershipError.message)

      const memberships = (data ?? [])
        .map(row => {
          const organisation = row.organisation as Organisation | Organisation[] | null
          return {
            role: row.role as OrganisationMembership['role'],
            organisation: Array.isArray(organisation) ? organisation[0] : organisation,
          }
        })
        .filter((item): item is OrganisationMembership =>
          Boolean(item.organisation && item.organisation.status === 'active'),
        )

      setOrganisations(memberships)
      const preferredId = profile?.active_organisation_id as string | null
      const selected = memberships.find(item => item.organisation.id === preferredId)?.organisation
        ?? (memberships.length === 1 ? memberships[0].organisation : null)
        ?? null
      if (selected && preferredId !== selected.id) {
        const { error: switchError } = await client.rpc('switch_organisation', {
          p_organisation_id: selected.id,
        })
        if (switchError) throw new Error(`Could not activate your workspace: ${switchError.message}`)
      }
      setActiveOrganisation(selected)

      if (selected?.logo_path) {
        const { data: signed, error: logoError } = await client.storage
          .from('organisation-logos')
          .createSignedUrl(selected.logo_path, 60 * 60)
        if (!logoError && signed) setLogoUrl(signed.signedUrl)
        else setLogoUrl(null)
      } else {
        setLogoUrl(null)
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load organisations.')
      setOrganisations([])
      setActiveOrganisation(null)
      setLogoUrl(null)
    } finally {
      setLoading(false)
    }
  }, [user.id])

  useEffect(() => {
    void load()
  }, [load])

  const switchOrganisation = useCallback(async (organisationId: string) => {
    const client = supabase
    if (!client) return false
    setLoading(true)
    const { error: switchError } = await client.rpc('switch_organisation', {
      p_organisation_id: organisationId,
    })
    if (switchError) {
      setError(switchError.message)
      setLoading(false)
      return false
    }
    await load()
    return true
  }, [load])

  const refresh = useCallback(async () => {
    setLoading(true)
    await load()
  }, [load])

  const activeRole = organisations.find(
    item => item.organisation.id === activeOrganisation?.id,
  )?.role ?? null

  const value = useMemo(() => ({
    organisations,
    activeOrganisation,
    activeRole,
    isPlatformAdmin,
    accountActive,
    logoUrl,
    loading,
    error,
    switchOrganisation,
    refresh,
  }), [organisations, activeOrganisation, activeRole, isPlatformAdmin, accountActive, logoUrl, loading, error, switchOrganisation, refresh])

  useEffect(() => {
    if (!activeOrganisation) return
    document.documentElement.style.setProperty('--organisation-primary', activeOrganisation.primary_color)
    document.documentElement.style.setProperty('--organisation-secondary', activeOrganisation.secondary_color)
    document.documentElement.style.setProperty('--organisation-accent', activeOrganisation.accent_color)
  }, [activeOrganisation])

  return <OrganisationContext.Provider value={value}>{children}</OrganisationContext.Provider>
}

export function useOrganisation() {
  const context = useContext(OrganisationContext)
  if (!context) throw new Error('useOrganisation must be used inside OrganisationProvider')
  return context
}
