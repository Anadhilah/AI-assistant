import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { LoaderCircle, Save, Trash2, Upload } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { useOrganisation } from './lib/organisation'

const LOGO_BUCKET = 'organisation-logos'
const MAX_LOGO_SIZE = 5 * 1024 * 1024
const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp']

type SettingsForm = {
  full_name: string
  email: string
  organisation: string
  assistant_name: string
  report_tone: string
  default_export_format: string
  logo_path: string | null
}

function SettingsPage({ user }: { user: User }) {
  const { activeOrganisation, isPlatformAdmin, refresh } = useOrganisation()
  const canManageOrganisation = isPlatformAdmin
  const [form, setForm] = useState<SettingsForm>(() => ({
    full_name: typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '',
    email: user.email ?? '',
    organisation: activeOrganisation?.name ?? '',
    assistant_name: 'Organisation Assistant',
    report_tone: 'Professional',
    default_export_format: 'pdf',
    logo_path: activeOrganisation?.logo_path ?? null,
  }))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [savedLogoUrl, setSavedLogoUrl] = useState<string | null>(null)
  const [removeLogo, setRemoveLogo] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const previewUrlRef = useRef<string | null>(null)

  useEffect(() => {
    const client = supabase
    if (!client || !activeOrganisation) return
    let active = true

    const loadSettings = async () => {
      setLoading(true)
      const { data, error: loadError } = await client
        .from('profiles')
        .select('full_name, email, organisation, assistant_name, report_tone, default_export_format')
        .eq('id', user.id)
        .maybeSingle()

      if (!active) return
      if (loadError) {
        setError(`Could not load settings: ${loadError.message}`)
        setLoading(false)
        return
      }

      const metadataName = typeof user.user_metadata?.full_name === 'string'
        ? user.user_metadata.full_name
        : ''
      setForm({
        full_name: data?.full_name ?? metadataName,
        email: user.email ?? data?.email ?? '',
        organisation: activeOrganisation.name,
        assistant_name: data?.assistant_name ?? 'Organisation Assistant',
        report_tone: data?.report_tone ?? 'Professional',
        default_export_format: data?.default_export_format ?? 'pdf',
        logo_path: activeOrganisation.logo_path,
      })

      if (activeOrganisation.logo_path) {
        const { data: signedUrl, error: logoError } = await client.storage
          .from(LOGO_BUCKET)
          .createSignedUrl(activeOrganisation.logo_path, 60 * 60)
        if (!active) return
        if (logoError) setError(`Settings loaded, but the saved logo could not be displayed: ${logoError.message}`)
        else setSavedLogoUrl(signedUrl.signedUrl)
      }
      if (active) setLoading(false)
    }

    void loadSettings()
    return () => {
      active = false
    }
  }, [user, activeOrganisation])

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
  }, [])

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

  const updateForm = (field: keyof SettingsForm, value: string) => {
    setForm(current => ({ ...current, [field]: value }))
    setError('')
    setSuccess('')
  }

  const saveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const client = supabase
    if (!client) {
      setError('Supabase is not configured.')
      return
    }
    if (!activeOrganisation) {
      setError('Select an organisation before changing settings.')
      return
    }
    const fullName = form.full_name.trim()
    const organisation = form.organisation.trim()
    const assistantName = form.assistant_name.trim()
    if (!fullName || !organisation || !assistantName) {
      setError('Full name, organisation name, and assistant name are required.')
      return
    }
    if ((logoFile || removeLogo || organisation !== activeOrganisation.name) && !canManageOrganisation) {
      setError('Only the platform administrator can change an organisation name or logo.')
      return
    }

    setSaving(true)
    setError('')
    setSuccess('')
    const previousLogoPath = form.logo_path
    let logoPath = removeLogo ? null : form.logo_path
    let uploadedLogoPath: string | null = null

    if (logoFile) {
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

    const { error: saveError } = await client.from('profiles').update({
      full_name: fullName,
      email: user.email ?? null,
      organisation,
      assistant_name: assistantName,
      report_tone: form.report_tone,
      default_export_format: form.default_export_format,
      updated_at: new Date().toISOString(),
    }).eq('id', user.id)

    if (saveError) {
      let cleanupMessage = ''
      if (uploadedLogoPath) {
        const { error: cleanupError } = await client.storage.from(LOGO_BUCKET).remove([uploadedLogoPath])
        if (cleanupError) cleanupMessage = ` The uploaded logo could not be cleaned up: ${cleanupError.message}`
      }
      setError(`Settings could not be saved: ${saveError.message}.${cleanupMessage}`)
      setSaving(false)
      return
    }

    if (canManageOrganisation) {
      const { error: organisationSaveError } = await client
        .from('organisations')
        .update({
          name: organisation,
          logo_path: logoPath,
          updated_at: new Date().toISOString(),
        })
        .eq('id', activeOrganisation.id)

      if (organisationSaveError) {
        let cleanupMessage = ''
        if (uploadedLogoPath) {
          const { error: cleanupError } = await client.storage.from(LOGO_BUCKET).remove([uploadedLogoPath])
          if (cleanupError) cleanupMessage = ` The uploaded logo could not be cleaned up: ${cleanupError.message}`
        }
        setError(`Your profile preferences were saved, but organisation branding could not be saved: ${organisationSaveError.message}.${cleanupMessage}`)
        setSaving(false)
        return
      }
    }

    setForm(current => ({ ...current, full_name: fullName, email: user.email ?? '', organisation, assistant_name: assistantName, logo_path: logoPath }))
    setRemoveLogo(false)
    setLogoFile(null)
    clearLogoPreview()
    let warning = ''

    if (previousLogoPath && previousLogoPath !== logoPath) {
      const { error: removeError } = await client.storage.from(LOGO_BUCKET).remove([previousLogoPath])
      if (removeError) warning = `The settings were saved, but the previous logo could not be removed: ${removeError.message}`
    }

    if (logoPath && uploadedLogoPath) {
      const { data: signedUrl, error: signedUrlError } = await client.storage
        .from(LOGO_BUCKET)
        .createSignedUrl(logoPath, 60 * 60)
      if (signedUrlError) {
        warning = [warning, `The uploaded logo preview could not be loaded: ${signedUrlError.message}`]
          .filter(Boolean)
          .join(' ')
      }
      else setSavedLogoUrl(signedUrl.signedUrl)
    } else if (!logoPath) {
      setSavedLogoUrl(null)
    }
    if (canManageOrganisation) await refresh()

    const { error: metadataError } = await client.auth.updateUser({ data: { full_name: fullName } })
    if (metadataError) {
      warning = [warning, `Settings were saved, but the account display name could not be updated: ${metadataError.message}`]
        .filter(Boolean)
        .join(' ')
    }
    setSuccess('Settings saved.')
    setError(warning)
    setSaving(false)
  }

  const displayedLogo = removeLogo ? null : logoPreview ?? savedLogoUrl

  return <>
    <div className="page-heading"><div><p className="eyebrow">CONFIGURATION</p><h1>Settings</h1></div></div>
    {loading
      ? <div className="dashboard-loading"><LoaderCircle className="spin" size={20} />Loading your settings…</div>
      : <form className="settings-layout" onSubmit={saveSettings}>
        <section className="card settings-card">
          <h2>Profile</h2>
          <div className="form-grid">
            <label>Full name<input required maxLength={120} value={form.full_name} onChange={event => updateForm('full_name', event.target.value)} /></label>
            <label>Sign-in email<input type="email" value={form.email} readOnly aria-describedby="settings-email-note" /></label>
          </div>
          <small className="settings-note" id="settings-email-note">Email is managed by your Supabase account. Contact an administrator to change it.</small>
        </section>

        <section className="card settings-card">
          <h2>Organisation</h2>
          <label>Organisation name<input required maxLength={200} value={form.organisation} onChange={event => updateForm('organisation', event.target.value)} disabled={!canManageOrganisation} /></label>
          <div className="logo-picker">
            <div className="logo-preview">
              {displayedLogo
                ? <img src={displayedLogo} alt="Organisation logo preview" />
                : <div className="logo-empty"><Upload size={20} /><span>No logo uploaded</span></div>}
            </div>
            <div className="logo-picker-actions">
              <label className="secondary logo-upload-button">Choose logo
                <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={selectLogo} disabled={!canManageOrganisation} />
              </label>
              {(form.logo_path || logoFile) && !removeLogo && canManageOrganisation &&
                <button className="secondary logo-remove-button" type="button" onClick={() => {
                  setRemoveLogo(true)
                  setLogoFile(null)
                  clearLogoPreview()
                  setError('')
                  setSuccess('')
                }}><Trash2 size={14} />Remove</button>}
              <small>{canManageOrganisation ? 'PNG, JPG, or WebP. Maximum size: 5 MB. Saving updates the workspace sidebar logo.' : 'Contact an organisation administrator to change its logo.'}</small>
            </div>
          </div>
          {removeLogo && <p className="settings-note">The logo will be removed when you save.</p>}
        </section>

        <section className="card settings-card">
          <h2>AI Preferences</h2>
          <div className="form-grid">
            <label>Assistant name<input required maxLength={80} value={form.assistant_name} onChange={event => updateForm('assistant_name', event.target.value)} /></label>
            <label>Report tone<select value={form.report_tone} onChange={event => updateForm('report_tone', event.target.value)}>
              <option value="Professional">Professional</option><option value="Formal">Formal</option><option value="Concise">Concise</option>
            </select></label>
          </div>
          <label>Default export format<select value={form.default_export_format} onChange={event => updateForm('default_export_format', event.target.value)}>
            <option value="pdf">PDF</option><option value="docx">Word (.docx)</option>
          </select></label>
          {error && <p className="form-error settings-message" role="alert">{error}</p>}
          {success && <p className="settings-success" role="status">{success}</p>}
          <button className="primary" type="submit" disabled={saving}>
            {saving ? <><LoaderCircle className="spin" size={16} />Saving…</> : <><Save size={16} />Save changes</>}
          </button>
        </section>
      </form>}
  </>
}

export default SettingsPage
