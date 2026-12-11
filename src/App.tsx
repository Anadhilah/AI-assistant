import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, Bot, CalendarDays, FileText, Gamepad2, LayoutDashboard, LoaderCircle, LogOut, Menu, Settings, X } from 'lucide-react'
import type { Session, User } from '@supabase/supabase-js'
import Dashboard from './Dashboard'
import { EventsPage } from './Events'
import History from './History'
import Notifications from './Notifications'
import Reports from './Reports'
import SettingsPage from './SettingsPage'
import Assistant from './Assistant'
import ApplicationAssistant from './ApplicationAssistant'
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

function App() {
  return <BrowserRouter><AuthGate /></BrowserRouter>
}

function AuthGate() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [error, setError] = useState('')
  const [passwordRecovery, setPasswordRecovery] = useState(false)

  useEffect(() => {
    if (!supabase) return
    let active = true
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) setError(sessionError.message)
      setSession(data.session)
      setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      setSession(nextSession)
      setError('')
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  if (!supabase) return <SetupScreen />
  if (loading) return <CenteredState><LoaderCircle className="spin" size={24} />Checking your session…</CenteredState>
  if (passwordRecovery && session) return <SetPassword onComplete={() => setPasswordRecovery(false)} />
  if (!session) return <SignIn initialError={error} />
  return <OrganisationProvider user={session.user}><AppShell user={session.user}/></OrganisationProvider>
}

function SetupScreen() {
  return <CenteredState><div className="auth-card"><h1>Connect Supabase</h1><p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to your local <code>.env</code>, then restart the dev server.</p></div></CenteredState>
}

function CenteredState({ children }: { children: ReactNode }) {
  return <div className="auth-page">{children}</div>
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

  return <CenteredState><form className="auth-card" onSubmit={submit}>
    <h1>{resetMode ? 'Reset password' : 'Sign in'}</h1>
    <p>{resetMode ? 'Enter your account email and we’ll send password reset instructions if the account exists.' : 'Use credentials provided by the platform administrator.'}</p>
    <label>Email address<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} /></label>
    {!resetMode && <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {resetSent && <p className="settings-success" role="status">If an account exists for that email, password reset instructions have been sent.</p>}
    <button className="primary full" type="submit" disabled={submitting}>{submitting ? 'Please wait…' : resetMode ? 'Send reset link' : 'Sign in'}</button>
    <button className="text-button full" type="button" onClick={() => { setResetMode(value => !value); setError(''); setResetSent(false) }}>
      {resetMode ? 'Back to sign in' : 'Forgot password?'}
    </button>
    {!resetMode && <small>Organisation access is controlled by the platform administrator.</small>}
  </form></CenteredState>
}

function SetPassword({ onComplete }: { onComplete: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [complete, setComplete] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    setSubmitting(true)
    setError('')
    const { error: updateError } = await supabase.auth.updateUser({ password })
    if (updateError) setError(updateError.message)
    else setComplete(true)
    setSubmitting(false)
  }

  return <CenteredState><form className="auth-card" onSubmit={submit}>
    <h1>Choose a new password</h1>
    {complete
      ? <><p>Your password has been updated.</p><button className="primary full" type="button" onClick={onComplete}>Continue</button></>
      : <>
        <p>Choose a new password for your account.</p>
        <label>New password<input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={event => setPassword(event.target.value)} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary full" type="submit" disabled={submitting}>{submitting ? 'Updating…' : 'Update password'}</button>
      </>}
  </form></CenteredState>
}

function AppShell({ user }: { user: User }) {
  const navigate = useNavigate()
  const location = useLocation()
  const {
    organisations,
    activeOrganisation,
    activeRole,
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

  if (!accountActive || !activeOrganisation) {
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

  return <div className="app-shell">
    <aside className={open?'sidebar open':'sidebar'}>
      <div className="brand">
        {logoUrl
          ? <img className="brand-logo" src={logoUrl} alt={`${activeOrganisation?.name ?? 'Organisation'} logo`}/>
          : <div className="brand-logo brand-logo-placeholder" aria-label="Organisation placeholder">OA</div>}
        <div className="brand-copy"><strong>Report Assistant</strong><span>{activeOrganisation?.name ?? 'Select organisation'}</span></div>
        <button className="icon-button close-nav" onClick={()=>setOpen(false)}><X size={18}/></button>
      </div>
      {organisationLoading && <div className="organisation-switcher"><span>Loading organisations…</span></div>}
      {!organisationLoading && organisations.length > 0 && <label className="organisation-switcher">
        <span>Workspace</span>
        <select
          value={activeOrganisation?.id ?? ''}
          onChange={event => { void switchOrganisation(event.target.value) }}
        >
          {organisations.map(({ organisation }) => (
            <option key={organisation.id} value={organisation.id}>{organisation.name}</option>
          ))}
        </select>
      </label>}
      {!organisationLoading && organisations.length === 0 && <div className="organisation-switcher"><span>No active organisation</span></div>}
      {organisationError && <p className="form-error organisation-error" role="alert">{organisationError}</p>}
      <nav>{nav.map(({to,label,icon:Icon}) => <NavLink key={to} to={to} end={to==='/'} onClick={()=>setOpen(false)} className={({isActive})=>isActive?'nav-link active':'nav-link'}><Icon size={18}/><span>{label}</span></NavLink>)}</nav>
      <div className="sidebar-footer"><div className="avatar">{displayName.slice(0, 2).toUpperCase()}</div><div><strong>{displayName}</strong><span>{activeRole ?? 'Authenticated user'}</span></div></div>
    </aside>
    {open && <button className="nav-backdrop" onClick={()=>setOpen(false)} aria-label="Close navigation"/>}
    <main><header className="topbar"><button className="icon-button menu-button" onClick={()=>setOpen(true)}><Menu size={20}/></button><div className="setup-status connected"><span/>Signed in to Supabase</div><button className="sign-out" onClick={signOut}><LogOut size={15}/>Sign out</button></header>
      {signOutError && <p className="form-error top-error" role="alert">{signOutError}</p>}
      <div className="page"><Routes><Route path="/" element={<Dashboard user={user}/>}/><Route path="/assistant" element={<Assistant user={user}/>}/><Route path="/application-assistant" element={<ApplicationAssistant user={user}/>}/><Route path="/events" element={<EventsPage user={user}/>}/><Route path="/history" element={<History user={user}/>}/><Route path="/reports" element={<Reports user={user}/>}/><Route path="/notifications" element={<Notifications user={user}/>}/><Route path="/fun-zone" element={<Suspense fallback={<div className="dashboard-loading">Loading the Fun Zone…</div>}><FunZone key={activeOrganisation.id} user={user}/></Suspense>}/><Route path="/settings" element={<SettingsPage user={user}/>}/></Routes></div>
    </main>
    {location.pathname !== '/fun-zone' && <button className="assistant-orb-launcher" onClick={() => navigate('/assistant', { state: { startVoiceAssistant: true } })} aria-label="Speak to the AI assistant" title="Speak to the AI assistant">
      <span className="voice-orb-aura" aria-hidden="true"/>
      <span className="voice-orb" aria-hidden="true"><span className="voice-orb-dots"><span/><span/><span/></span></span>
    </button>}
  </div>
}

export default App
