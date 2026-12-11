import { lazy, Suspense, useEffect, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, Bot, CalendarDays, Eye, EyeOff, FileText, Gamepad2, LayoutDashboard, LoaderCircle, LogOut, Menu, Settings, ShieldCheck, X } from 'lucide-react'
import type { Session, User } from '@supabase/supabase-js'
import Dashboard from './Dashboard'
import { EventsPage } from './Events'
import History from './History'
import Notifications from './Notifications'
import Reports from './Reports'
import SettingsPage from './SettingsPage'
import Assistant from './Assistant'
import ApplicationAssistant from './ApplicationAssistant'
import PlatformAdminPage from './PlatformAdminPage'
import mainImage from './assets/main.png'
import { supabase } from './lib/supabase'
import { OrganisationProvider, useOrganisation } from './lib/organisation'
import './App.css'

const FunZone = lazy(() => import('./FunZone'))

const nav = [
  {to:'/', label:'Dashboard', icon:LayoutDashboard},
  {to:'/assistant', label:'AI Assistant', icon:Bot},
  {to:'/events', label:'Events & Schedules', icon:CalendarDays},
  {to:'/history', label:'Activity History', icon:Activity},
  {to:'/reports', label:'Reports', icon:FileText},
  {to:'/notifications', label:'Notifications', icon:Bell},
  {to:'/fun-zone', label:'Fun Zone', icon:Gamepad2},
  {to:'/settings', label:'Settings', icon:Settings},
]
const platformAdminNav = { to: '/platform-admin', label: 'Platform admin', icon: ShieldCheck }

function App() {
  return <BrowserRouter><AuthGate /></BrowserRouter>
}

function AuthGate() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [error, setError] = useState('')
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  const [passwordStatus, setPasswordStatus] = useState<{ userId: string; mustChange: boolean; error: string } | null>(null)

  useEffect(() => {
    if (!supabase) return
    let active = true
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) setError(sessionError.message)
      setSession(data.session)
      setLoading(false)
    }).catch(sessionError => {
      if (!active) return
      setError(sessionError instanceof Error ? sessionError.message : 'Could not check your sign-in session.')
      setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setPasswordStatus(null)
      setSession(nextSession)
      setError('')
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  const sessionUserId = session?.user.id
  useEffect(() => {
    if (!supabase || !sessionUserId) return
    let active = true
    void supabase.from('profiles')
      .select('must_change_password')
      .eq('id', sessionUserId)
      .maybeSingle()
      .then(({ data, error: profileError }) => {
        if (!active) return
        setPasswordStatus({
          userId: sessionUserId,
          mustChange: Boolean(data?.must_change_password),
          error: profileError?.message ?? (!data ? 'Your account profile is missing. Contact the platform administrator.' : ''),
        })
      }, (profileLoadError: unknown) => {
        if (!active) return
        setPasswordStatus({
          userId: sessionUserId,
          mustChange: false,
          error: profileLoadError instanceof Error ? profileLoadError.message : 'Could not check your account setup status.',
        })
      })
    return () => { active = false }
  }, [sessionUserId])

  const completePasswordSetup = () => {
    setPasswordStatus(current => current ? { ...current, mustChange: false } : current)
    setPasswordRecovery(false)
  }

  if (!supabase) return <SetupScreen />
  if (loading) return <CenteredState><LoaderCircle className="spin" size={24} />Checking your session…</CenteredState>
  if (!session) return <SignIn initialError={error} />
  if (passwordStatus?.userId !== session.user.id) return <CenteredState><LoaderCircle className="spin" size={24} />Checking your account…</CenteredState>
  if (passwordStatus.error) return <CenteredState><div className="auth-card"><h1>Account setup unavailable</h1><p className="form-error" role="alert">{passwordStatus.error}</p><button className="secondary full" onClick={() => { if (supabase) void supabase.auth.signOut() }}>Sign out</button></div></CenteredState>
  if (passwordRecovery && session) return <SetPassword initialSetup={passwordStatus.mustChange} onComplete={completePasswordSetup} />
  if (passwordStatus.mustChange) return <SetPassword initialSetup onComplete={completePasswordSetup} />
  return <OrganisationProvider user={session.user}><AppShell user={session.user}/></OrganisationProvider>
}

function SetupScreen() {
  return <AuthPage><div className="auth-card"><img className="auth-logo" src={mainImage} alt="AI Reporting Assistant"/><h1>Connect Supabase</h1><p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to your local <code>.env</code>, then restart the dev server.</p></div></AuthPage>
}

function CenteredState({ children }: { children: ReactNode }) {
  return <div className="auth-page">{children}</div>
}

function AuthPage({ children }: { children: ReactNode }) {
  return <div className="auth-page auth-page-motion">
    <div className="auth-ambient" aria-hidden="true">
      <span className="auth-ambient-orb auth-ambient-orb-blue"/>
      <span className="auth-ambient-orb auth-ambient-orb-violet"/>
      <img className="auth-ambient-mark" src={mainImage} alt=""/>
    </div>
    {children}
  </div>
}

function SignIn({ initialError }: { initialError: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(initialError)
  const [resetMode, setResetMode] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    setSubmitting(true)
    setError('')
    if (resetMode) {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      })
      if (resetError) setError(resetError.message)
      else setResetSent(true)
      setSubmitting(false)
      return
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError) setError(signInError.message)
    setSubmitting(false)
  }

  return <AuthPage><form className="auth-card" onSubmit={submit}>
    <img className="auth-logo" src={mainImage} alt="AI Reporting Assistant"/>
    <h1>{resetMode ? 'Reset password' : 'Sign in'}</h1>
    <p>{resetMode ? 'Enter your account email and we’ll send password reset instructions if the account exists.' : 'Use credentials provided by the platform administrator.'}</p>
    <label>Email address<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} /></label>
    {!resetMode && <>
      <label className="auth-password-label" htmlFor="sign-in-password">Password</label>
      <PasswordInput id="sign-in-password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} />
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {resetSent && <p className="settings-success" role="status">If an account exists for that email, password reset instructions have been sent.</p>}
    <button className="primary full" type="submit" disabled={submitting}>{submitting ? 'Please wait…' : resetMode ? 'Send reset link' : 'Sign in'}</button>
    <button className="text-button full" type="button" onClick={() => { setResetMode(value => !value); setError(''); setResetSent(false) }}>
      {resetMode ? 'Back to sign in' : 'Forgot password?'}
    </button>
    {!resetMode && <small>Organisation access is controlled by the platform administrator.</small>}
  </form></AuthPage>
}

function SetPassword({ onComplete, initialSetup = false }: { onComplete: () => void; initialSetup?: boolean }) {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [complete, setComplete] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    setSubmitting(true)
    setError('')
    if (password !== confirmPassword) {
      setError('The passwords do not match.')
      setSubmitting(false)
      return
    }
    try {
      if (initialSetup) {
        const { data, error: invokeError } = await supabase.functions.invoke<{ success: boolean; error?: string }>(
          'set-initial-password',
          { body: { password } },
        )
        if (invokeError) {
          let message = invokeError.message
          if ('context' in invokeError && invokeError.context instanceof Response) {
            const responseBody: unknown = await invokeError.context.clone().json().catch(() => null)
            if (responseBody && typeof responseBody === 'object' && 'error' in responseBody && typeof responseBody.error === 'string') {
              message = responseBody.error
              if ('diagnostic' in responseBody && typeof responseBody.diagnostic === 'string') {
                message = `${message} (${responseBody.diagnostic})`
              }
            }
          }
          throw new Error(message)
        }
        if (!data?.success) throw new Error('The server did not confirm the initial password update.')
      } else {
        const { error: updateError } = await supabase.auth.updateUser({ password })
        if (updateError) throw new Error(updateError.message)
      }
      setComplete(true)
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update your password.')
    } finally {
      setSubmitting(false)
    }
  }

  return <AuthPage><form className="auth-card" onSubmit={submit}>
    <img className="auth-logo" src={mainImage} alt="AI Reporting Assistant"/>
    <h1>{initialSetup ? 'Set your password' : 'Choose a new password'}</h1>
    {complete
      ? <><p>Your password has been updated.</p><button className="primary full" type="button" onClick={onComplete}>Continue</button></>
      : <>
        <p>{initialSetup ? 'Choose a private password to activate your account and enter the platform.' : 'Choose a new password for your account.'}</p>
        <label className="auth-password-label" htmlFor="new-password">New password</label>
        <PasswordInput id="new-password" autoComplete="new-password" minLength={initialSetup ? 12 : 8} maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} />
        <label className="auth-password-label" htmlFor="confirm-password">Confirm password</label>
        <PasswordInput id="confirm-password" autoComplete="new-password" minLength={initialSetup ? 12 : 8} maxLength={128} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary full" type="submit" disabled={submitting}>{submitting ? 'Updating…' : 'Update password'}</button>
      </>}
  </form></AuthPage>
}

function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false)
  return <span className="auth-password-field">
      <input {...props} type={visible ? 'text' : 'password'} />
      <button
        className="auth-password-toggle"
        type="button"
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        onClick={() => setVisible(value => !value)}
      >
        {visible ? <EyeOff size={17}/> : <Eye size={17}/>}
      </button>
    </span>
}

function AppShell({ user }: { user: User }) {
  const navigate = useNavigate()
  const location = useLocation()
  const {
    organisations,
    activeOrganisation,
    activeRole,
    settings,
    logoUrl,
    isPlatformAdmin,
    accountActive,
    loading: organisationLoading,
    error: organisationError,
    switchOrganisation,
  } = useOrganisation()
  const [open, setOpen] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const displayName = typeof user.user_metadata?.full_name === 'string'
    ? user.user_metadata.full_name
    : user.email ?? 'User'

  const signOut = async () => {
    if (!supabase) return
    const { error } = await supabase.auth.signOut()
    if (error) setSignOutError(error.message)
  }

  if (organisationLoading) {
    return <CenteredState><LoaderCircle className="spin" size={24} />Checking your organisation access…</CenteredState>
  }

  if (!accountActive || (!activeOrganisation && !isPlatformAdmin)) {
    const hasChoices = organisations.length > 1
    return <CenteredState>
      <div className="auth-card">
        <h1>{hasChoices ? 'Choose a workspace' : 'Workspace unavailable'}</h1>
        <p>
          {hasChoices
            ? 'Select an organisation to continue.'
            : organisationError || (isPlatformAdmin
              ? 'Your platform administrator account has no active organisation workspace.'
              : 'Your account has no active organisation membership, or your organisation is suspended. Contact the platform administrator.')}
        </p>
        {hasChoices && <div className="organisation-choice-list">
          {organisations.map(({ organisation }) => (
            <button key={organisation.id} className="secondary" onClick={() => { void switchOrganisation(organisation.id) }}>
              {organisation.name}
            </button>
          ))}
        </div>}
        {signOutError && <p className="form-error" role="alert">{signOutError}</p>}
        <button className="secondary full" onClick={() => void signOut()}><LogOut size={15}/>Sign out</button>
      </div>
    </CenteredState>
  }

  const visibleNav = activeOrganisation
    ? isPlatformAdmin ? [...nav, platformAdminNav] : nav
    : [platformAdminNav]

  return <div className="app-shell">
    <aside className={open?'sidebar open':'sidebar'}>
      <div className="brand">
        {activeOrganisation && logoUrl
          ? <img className="brand-logo" src={logoUrl} alt={`${activeOrganisation?.name ?? 'Organisation'} logo`}/>
          : <img className="brand-logo brand-logo-platform" src={mainImage} alt="AI Reporting Assistant"/>}
        <div className="brand-copy"><strong>{settings?.assistant_name ?? (activeOrganisation ? 'Report Assistant' : 'Platform admin')}</strong><span>{activeOrganisation?.name ?? 'Platform workspace'}</span></div>
        <button className="icon-button close-nav" onClick={()=>setOpen(false)}><X size={18}/></button>
      </div>
      {organisationLoading && <div className="organisation-switcher"><span>Loading organisations…</span></div>}
      {!organisationLoading && organisations.length > 0 && <label className="organisation-switcher">
        <span>Workspace</span>
        <select
          value={activeOrganisation?.id ?? ''}
          onChange={event => { void switchOrganisation(event.target.value) }}
        >
          {!activeOrganisation && <option value="" disabled>Select a workspace</option>}
          {organisations.map(({ organisation }) => (
            <option key={organisation.id} value={organisation.id}>{organisation.name}</option>
          ))}
        </select>
      </label>}
      {!organisationLoading && organisations.length === 0 && <div className="organisation-switcher"><span>No active organisation</span></div>}
      {organisationError && <p className="form-error organisation-error" role="alert">{organisationError}</p>}
      <nav>{visibleNav.map(({to,label,icon:Icon}) => <NavLink key={to} to={to} end={to==='/'} onClick={()=>setOpen(false)} className={({isActive})=>isActive?'nav-link active':'nav-link'}><Icon size={18}/><span>{label}</span></NavLink>)}</nav>
      <div className="sidebar-footer"><div className="avatar">{displayName.slice(0, 2).toUpperCase()}</div><div><strong>{displayName}</strong><span>{activeRole ?? (isPlatformAdmin ? 'Platform admin' : 'Authenticated user')}</span></div></div>
    </aside>
    {open && <button className="nav-backdrop" onClick={()=>setOpen(false)} aria-label="Close navigation"/>}
    <main><header className="topbar"><button className="icon-button menu-button" onClick={()=>setOpen(true)}><Menu size={20}/></button><div className="setup-status connected"><span/>Signed in to Supabase</div><button className="sign-out" onClick={signOut}><LogOut size={15}/>Sign out</button></header>
      {signOutError && <p className="form-error top-error" role="alert">{signOutError}</p>}
      <div className="page">{activeOrganisation
        ? <Routes>
          <Route path="/" element={<Dashboard user={user}/>}/>
          <Route path="/assistant" element={<Assistant user={user}/>}/>
          <Route path="/application-assistant" element={<ApplicationAssistant user={user}/>}/>
          <Route path="/events" element={<EventsPage user={user}/>}/>
          <Route path="/history" element={<History user={user}/>}/>
          <Route path="/reports" element={<Reports user={user}/>}/>
          <Route path="/notifications" element={<Notifications user={user}/>}/>
          <Route path="/fun-zone" element={<Suspense fallback={<div className="dashboard-loading">Loading the Fun Zone…</div>}><FunZone key={activeOrganisation.id} user={user}/></Suspense>}/>
          <Route path="/settings" element={<SettingsPage user={user}/>}/>
          {isPlatformAdmin && <Route path="/platform-admin" element={<PlatformAdminPage/>}/>}
          <Route path="*" element={<Navigate to="/" replace/>}/>
        </Routes>
        : <Routes>
          <Route path="/platform-admin" element={<PlatformAdminPage/>}/>
          <Route path="*" element={<Navigate to="/platform-admin" replace/>}/>
        </Routes>}</div>
    </main>
    {activeOrganisation && location.pathname !== '/fun-zone' && location.pathname !== '/platform-admin' && <button className="assistant-orb-launcher" onClick={() => navigate('/assistant', { state: { startVoiceAssistant: true } })} aria-label="Speak to the AI assistant" title="Speak to the AI assistant">
      <span className="voice-orb-aura" aria-hidden="true"/>
      <span className="voice-orb" aria-hidden="true"><span className="voice-orb-dots"><span/><span/><span/></span></span>
    </button>}
  </div>
}

export default App
