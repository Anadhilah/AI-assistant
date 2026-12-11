import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { LoaderCircle, Save, Trash2, Upload, UserPlus } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { useOrganisation } from './lib/organisation'

const LOGO_BUCKET = 'organisation-logos'
const MAX_LOGO_SIZE = 5 * 1024 * 1024
const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp']

type SettingsForm = {
  full_name: string
  name: string
  organisation_type: string
  official_email: string
  contact_phone: string
  address: string
  website: string
  primary_color: string
  secondary_color: string
  accent_color: string
  report_heading: string
  assistant_name: string
  report_tone: string
  default_export_format: 'pdf' | 'docx'
  organisation_context: string
  report_structure: string
  terminology: string
  report_guidance: string
}

type Member = {
  user_id: string
  full_name: string
  email: string
  role: 'owner' | 'admin' | 'member' | 'viewer'
  status: 'active' | 'inactive'
}

function SettingsPage({ user }: { user: User }) {
  const {
    activeOrganisation,
    activeRole,
    settings,
    logoUrl,
    isPlatformAdmin,
    refresh,
  } = useOrganisation()
  const canManageOrganisation = isPlatformAdmin || activeRole === 'owner' || activeRole === 'admin'
  const [form, setForm] = useState<SettingsForm | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [removeLogo, setRemoveLogo] = useState(false)
  const [members, setMembers] = useState<Member[]>([])
  const [membersLoading, setMembersLoading] = useState(true)
  const [membersError, setMembersError] = useState('')
  const [memberEmail, setMemberEmail] = useState('')
  const [memberRole, setMemberRole] = useState<'admin' | 'member' | 'viewer'>('member')
  const [addingMember, setAddingMember] = useState(false)
  const [memberSuccess, setMemberSuccess] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const previewUrlRef = useRef<string | null>(null)
  const client = supabase

  useEffect(() => {
    if (!activeOrganisation) return
    let active = true
    const loadForm = async () => {
      const { data: profile, error: profileError } = client
        ? await client.from('profiles').select('full_name').eq('id', user.id).maybeSingle()
        : { data: null, error: null }
      if (!active) return
      if (profileError) setError(`Could not load your profile: ${profileError.message}`)
      setForm({
        full_name: profile?.full_name ?? (typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : ''),
        name: activeOrganisation.name,
        organisation_type: activeOrganisation.organisation_type,
        official_email: activeOrganisation.official_email ?? '',
        contact_phone: activeOrganisation.contact_phone ?? '',
        address: activeOrganisation.address ?? '',
        website: activeOrganisation.website ?? '',
        primary_color: activeOrganisation.primary_color,
        secondary_color: activeOrganisation.secondary_color,
        accent_color: activeOrganisation.accent_color,
        report_heading: activeOrganisation.report_heading ?? 'Activity Report',
        assistant_name: settings?.assistant_name ?? 'Organisation Assistant',
        report_tone: settings?.report_tone ?? 'Professional',
        default_export_format: settings?.default_export_format ?? 'pdf',
        organisation_context: settings?.organisation_context ?? '',
        report_structure: settings?.report_structure ?? '',
        terminology: settings?.terminology ?? '',
        report_guidance: settings?.report_guidance ?? '',
      })
      setLoading(false)
    }
    void loadForm()
    return () => { active = false }
  }, [activeOrganisation, settings, user, client])

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
  }, [])

  const reloadMembers = useCallback(async () => {
    if (!client || !activeOrganisation) return
    const { data: membershipRows, error: membershipError } = await client
      .from('organisation_members')
      .select('user_id,role,status')
      .eq('organisation_id', activeOrganisation.id)
      .order('created_at', { ascending: true })
    setMembersError('')
    if (membershipError) {
      setMembersError(`Could not load organisation users: ${membershipError.message}`)
      setMembersLoading(false)
      return
    }

    const ids = (membershipRows ?? []).map(row => row.user_id)
    const { data: profileRows, error: profileError } = ids.length > 0
      ? await client.from('profiles').select('id,full_name,email').in('id', ids)
      : { data: [], error: null }
    if (profileError) {
      setMembersError(`Could not load organisation user details: ${profileError.message}`)
      setMembersLoading(false)
      return
    }
    const profiles = new Map((profileRows ?? []).map(profile => [profile.id, profile]))
    setMembers((membershipRows ?? []).map(row => {
      const profile = profiles.get(row.user_id)
      return {
        user_id: row.user_id,
        full_name: profile?.full_name ?? 'User',
        email: profile?.email ?? '',
        role: row.role as Member['role'],
        status: row.status as Member['status'],
      }
    }))
    setMembersLoading(false)
  }, [client, activeOrganisation])

  useEffect(() => {
    if (!canManageOrganisation) return
    void reloadMembers()
  }, [canManageOrganisation, reloadMembers])

  const clearLogoPreview = () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    previewUrlRef.current = null
    setLogoPreview(null)
  }

  const selectLogo = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setError('')
    setSuccess('')
    setLogoFile(null)
    clearLogoPreview()
    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      setError('Choose a PNG, JPG, or WebP image.')
      return
    }
    if (file.size > MAX_LOGO_SIZE) {
      setError('The logo must be 5 MB or smaller.')
      return
    }
    const previewUrl = URL.createObjectURL(file)
    previewUrlRef.current = previewUrl
    setLogoFile(file)
    setLogoPreview(previewUrl)
    setRemoveLogo(false)
  }

  const updateForm = <K extends keyof SettingsForm>(field: K, value: SettingsForm[K]) => {
    setForm(current => current ? { ...current, [field]: value } : current)
    setError('')
    setSuccess('')
  }

  const saveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!client || !activeOrganisation || !form) {
      setError('Select an organisation before changing settings.')
      return
    }
    const fullName = form.full_name.trim()
    const organisationName = form.name.trim()
    const assistantName = form.assistant_name.trim()
    const reportHeading = form.report_heading.trim()
    if (!fullName || (canManageOrganisation && (!organisationName || !assistantName || !reportHeading))) {
      setError('Full name, organisation name, assistant name, and report heading are required.')
      return
    }

    setSaving(true)
    setError('')
    setSuccess('')
    let logoPath = removeLogo ? null : activeOrganisation.logo_path
    let uploadedLogoPath: string | null = null

    if (logoFile && canManageOrganisation) {
      const extension = logoFile.type === 'image/png' ? 'png' : logoFile.type === 'image/webp' ? 'webp' : 'jpg'
      uploadedLogoPath = `${activeOrganisation.id}/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await client.storage
        .from(LOGO_BUCKET)
        .upload(uploadedLogoPath, logoFile, { contentType: logoFile.type, upsert: false })
      if (uploadError) {
        setError(`Logo upload failed: ${uploadError.message}`)
        setSaving(false)
        return
      }
      logoPath = uploadedLogoPath
    }

    const { error: profileError } = await client.from('profiles').update({
      full_name: fullName,
      email: user.email ?? null,
      updated_at: new Date().toISOString(),
    }).eq('id', user.id)
    if (profileError) {
      if (uploadedLogoPath) await client.storage.from(LOGO_BUCKET).remove([uploadedLogoPath])
      setError(`Profile could not be saved: ${profileError.message}`)
      setSaving(false)
      return
    }

    if (canManageOrganisation) {
      const { error: organisationError } = await client.from('organisations').update({
        name: organisationName,
        organisation_type: form.organisation_type.trim() || 'organisation',
        official_email: form.official_email.trim() || null,
        contact_phone: form.contact_phone.trim() || null,
        address: form.address.trim() || null,
        website: form.website.trim() || null,
        primary_color: form.primary_color,
        secondary_color: form.secondary_color,
        accent_color: form.accent_color,
        logo_path: logoPath,
        report_heading: reportHeading,
        updated_at: new Date().toISOString(),
      }).eq('id', activeOrganisation.id)
      if (organisationError) {
        if (uploadedLogoPath) await client.storage.from(LOGO_BUCKET).remove([uploadedLogoPath])
        setError(`Your profile was saved, but organisation details could not be saved: ${organisationError.message}`)
        setSaving(false)
        return
      }

      const { error: preferencesError } = await client.from('organisation_settings').upsert({
        organisation_id: activeOrganisation.id,
        assistant_name: assistantName,
        report_tone: form.report_tone,
        default_export_format: form.default_export_format,
        organisation_context: form.organisation_context.trim(),
        report_structure: form.report_structure.trim(),
        terminology: form.terminology.trim(),
        report_guidance: form.report_guidance.trim(),
        updated_at: new Date().toISOString(),
      })
      if (preferencesError) {
        setError(`Organisation details were saved, but reporting preferences could not be saved: ${preferencesError.message}`)
        setSaving(false)
        return
      }
    }

    const { error: metadataError } = await client.auth.updateUser({ data: { full_name: fullName } })
    setLogoFile(null)
    clearLogoPreview()
    setRemoveLogo(false)
    await refresh()
    if (metadataError) {
      setError(`Settings were saved, but the account display name could not be updated: ${metadataError.message}`)
    } else {
      setSuccess('Settings saved.')
    }

    if (activeOrganisation.logo_path && activeOrganisation.logo_path !== logoPath) {
      const { error: removeError } = await client.storage.from(LOGO_BUCKET).remove([activeOrganisation.logo_path])
      if (removeError) setError(`Settings were saved, but the previous logo could not be removed: ${removeError.message}`)
    }
    setSaving(false)
  }

  const addMember = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!client) return
    setAddingMember(true)
    setMembersLoading(true)
    setMembersError('')
    setMemberSuccess('')
    const { error: addError } = await client.rpc('add_organisation_member', {
      p_email: memberEmail.trim(),
      p_role: memberRole,
    })
    if (addError) {
      setMembersError(`Could not add user: ${addError.message}`)
      setMembersLoading(false)
    } else {
      setMemberEmail('')
      setMemberSuccess('User added to this organisation.')
      await reloadMembers()
    }
    setAddingMember(false)
  }

  const updateMember = async (member: Member) => {
    if (!client || !activeOrganisation) return
    setMembersError('')
    setMemberSuccess('')
    setMembersLoading(true)
    const { error: updateError } = await client.from('organisation_members').update({
      role: member.role,
      status: member.status,
      updated_at: new Date().toISOString(),
    }).eq('organisation_id', activeOrganisation.id).eq('user_id', member.user_id)
    if (updateError) {
      setMembersError(`Could not update this user: ${updateError.message}`)
      setMembersLoading(false)
      return
    }
    setMemberSuccess('User access updated.')
    await reloadMembers()
  }

  const displayedLogo = removeLogo ? null : logoPreview ?? logoUrl

  return <>
    <div className="page-heading"><div><p className="eyebrow">WORKSPACE</p><h1>Settings</h1></div></div>
    {loading || !form
      ? <div className="dashboard-loading"><LoaderCircle className="spin" size={20} />Loading your settings…</div>
      : <>
        <form className="settings-layout" onSubmit={saveSettings}>
          <section className="card settings-card">
            <h2>Profile</h2>
            <div className="form-grid">
              <label>Full name<input required maxLength={120} value={form.full_name} onChange={event => updateForm('full_name', event.target.value)} /></label>
              <label>Sign-in email<input type="email" value={user.email ?? ''} readOnly /></label>
            </div>
            <small className="settings-note">Your sign-in email is managed through Supabase Auth.</small>
          </section>

          <section className="card settings-card">
            <h2>Organisation</h2>
            <div className="form-grid">
              <label>Organisation name<input required maxLength={200} value={form.name} onChange={event => updateForm('name', event.target.value)} disabled={!canManageOrganisation} /></label>
              <label>Organisation type<input maxLength={120} value={form.organisation_type} onChange={event => updateForm('organisation_type', event.target.value)} disabled={!canManageOrganisation} placeholder="NGO, university, company, information centre…" /></label>
              <label>Official email<input type="email" maxLength={254} value={form.official_email} onChange={event => updateForm('official_email', event.target.value)} disabled={!canManageOrganisation} /></label>
              <label>Contact phone<input maxLength={80} value={form.contact_phone} onChange={event => updateForm('contact_phone', event.target.value)} disabled={!canManageOrganisation} /></label>
            </div>
            <label>Address<input maxLength={500} value={form.address} onChange={event => updateForm('address', event.target.value)} disabled={!canManageOrganisation} /></label>
            <label>Website<input type="url" maxLength={500} value={form.website} onChange={event => updateForm('website', event.target.value)} disabled={!canManageOrganisation} placeholder="https://" /></label>
            <div className="form-grid organisation-colours">
              <label>Primary colour<input type="color" value={form.primary_color} onChange={event => updateForm('primary_color', event.target.value)} disabled={!canManageOrganisation} /></label>
              <label>Secondary colour<input type="color" value={form.secondary_color} onChange={event => updateForm('secondary_color', event.target.value)} disabled={!canManageOrganisation} /></label>
              <label>Accent colour<input type="color" value={form.accent_color} onChange={event => updateForm('accent_color', event.target.value)} disabled={!canManageOrganisation} /></label>
            </div>
            <div className="logo-picker">
              <div className="logo-preview">
                {displayedLogo
                  ? <img src={displayedLogo} alt={`${activeOrganisation?.name ?? 'Organisation'} logo preview`} />
                  : <div className="logo-empty"><Upload size={20} /><span>No logo uploaded</span></div>}
              </div>
              <div className="logo-picker-actions">
                <label className="secondary logo-upload-button">Choose logo
                  <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={selectLogo} disabled={!canManageOrganisation} />
                </label>
                {(activeOrganisation?.logo_path || logoFile) && !removeLogo && canManageOrganisation &&
                  <button className="secondary logo-remove-button" type="button" onClick={() => {
                    setRemoveLogo(true)
                    setLogoFile(null)
                    clearLogoPreview()
                    setError('')
                    setSuccess('')
                  }}><Trash2 size={14} />Remove</button>}
                <small>{canManageOrganisation ? 'PNG, JPG, or WebP. Maximum size: 5 MB. Saving updates workspace branding.' : 'Contact an organisation administrator to change workspace branding.'}</small>
              </div>
            </div>
            {removeLogo && <p className="settings-note">The logo will be removed when you save.</p>}
          </section>

          <section className="card settings-card">
            <h2>Reporting and AI preferences</h2>
            <div className="form-grid">
              <label>Report heading<input required maxLength={160} value={form.report_heading} onChange={event => updateForm('report_heading', event.target.value)} disabled={!canManageOrganisation} /></label>
              <label>Assistant name<input required maxLength={80} value={form.assistant_name} onChange={event => updateForm('assistant_name', event.target.value)} disabled={!canManageOrganisation} /></label>
              <label>Report tone<select value={form.report_tone} onChange={event => updateForm('report_tone', event.target.value)} disabled={!canManageOrganisation}>
                <option value="Professional">Professional</option><option value="Formal">Formal</option><option value="Concise">Concise</option>
              </select></label>
              <label>Default export format<select value={form.default_export_format} onChange={event => updateForm('default_export_format', event.target.value === 'docx' ? 'docx' : 'pdf')} disabled={!canManageOrganisation}>
                <option value="pdf">PDF</option><option value="docx">Word (.docx)</option>
              </select></label>
            </div>
            <label>Organisation context<textarea maxLength={4000} value={form.organisation_context} onChange={event => updateForm('organisation_context', event.target.value)} disabled={!canManageOrganisation} placeholder="Describe your organisation's purpose, programmes, audiences, and common activities." /></label>
            <label>Preferred report structure<textarea maxLength={3000} value={form.report_structure} onChange={event => updateForm('report_structure', event.target.value)} disabled={!canManageOrganisation} placeholder="Enter preferred headings, one per line." /></label>
            <label>Terminology<textarea maxLength={3000} value={form.terminology} onChange={event => updateForm('terminology', event.target.value)} disabled={!canManageOrganisation} placeholder="Preferred names for programmes, activities, roles, and outcomes." /></label>
            <label>Additional reporting guidance<textarea maxLength={3000} value={form.report_guidance} onChange={event => updateForm('report_guidance', event.target.value)} disabled={!canManageOrganisation} placeholder="Include organisation-specific style, required sections, or conventions." /></label>
            {error && <p className="form-error settings-message" role="alert">{error}</p>}
            {success && <p className="settings-success" role="status">{success}</p>}
            <button className="primary" type="submit" disabled={saving}>
              {saving ? <><LoaderCircle className="spin" size={16} />Saving…</> : <><Save size={16} />Save changes</>}
            </button>
          </section>
        </form>

        {canManageOrganisation && <section className="card settings-card organisation-users">
          <h2>Organisation users</h2>
          <p>Manage existing Supabase accounts in this workspace. The platform administrator must create accounts in Supabase Auth before they can be added here.</p>
          <form className="form-grid" onSubmit={event => void addMember(event)}>
            <label>Existing account email<input type="email" required value={memberEmail} onChange={event => setMemberEmail(event.target.value)} placeholder="person@example.org" /></label>
            <label>Workspace role<select value={memberRole} onChange={event => setMemberRole(event.target.value as typeof memberRole)}>
              <option value="member">Member</option><option value="admin">Administrator</option><option value="viewer">Viewer (read-only)</option>
            </select></label>
            <button className="primary" type="submit" disabled={addingMember}>{addingMember ? <><LoaderCircle className="spin" size={16} />Adding…</> : <><UserPlus size={16} />Add existing user</>}</button>
          </form>
          {membersError && <p className="form-error" role="alert">{membersError}</p>}
          {memberSuccess && <p className="settings-success" role="status">{memberSuccess}</p>}
          {membersLoading ? <div className="dashboard-loading"><LoaderCircle className="spin" size={20} />Loading organisation users…</div>
            : <div className="organisation-member-list">
              {members.map(member => <div className="organisation-member-row" key={member.user_id}>
                <div className="organisation-member-identity"><strong>{member.full_name}</strong><span>{member.email || member.user_id}</span></div>
                {member.role === 'owner'
                  ? <span className="status approved">Owner</span>
                  : <>
                    <label className="member-role-select"><span className="sr-only">Role for {member.email || member.full_name}</span>
                      <select value={member.role} onChange={event => setMembers(current => current.map(item => item.user_id === member.user_id ? { ...item, role: event.target.value as Member['role'] } : item))}>
                        <option value="admin">Administrator</option><option value="member">Member</option><option value="viewer">Viewer (read-only)</option>
                      </select>
                    </label>
                    <label className="member-role-select"><span className="sr-only">Access for {member.email || member.full_name}</span>
                      <select value={member.status} onChange={event => setMembers(current => current.map(item => item.user_id === member.user_id ? { ...item, status: event.target.value as Member['status'] } : item))}>
                        <option value="active">Active</option><option value="inactive">Inactive</option>
                      </select>
                    </label>
                    <button className="secondary" type="button" onClick={() => void updateMember(member)}>Save access</button>
                  </>}
              </div>)}
              {members.length === 0 && <p className="empty-state">No users are assigned to this organisation.</p>}
            </div>}
        </section>}
      </>}
  </>
}

export default SettingsPage
