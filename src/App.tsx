import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { BrowserRouter, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import { Activity, Bell, Bot, CalendarDays, FileText, LayoutDashboard, LoaderCircle, LogOut, Menu, Settings, X } from 'lucide-react'
import type { Session, User } from '@supabase/supabase-js'
import Dashboard from './Dashboard'
import { EventsPage } from './Events'
import History from './History'
import Notifications from './Notifications'
import Reports from './Reports'
import SettingsPage from './SettingsPage'
import ApplicationAssistant from './ApplicationAssistant'
import iacLogo from './assets/logo.png'
import { supabase } from './lib/supabase'
import './App.css'

const nav = [
  {to:'/', label:'Dashboard', icon:LayoutDashboard},
  {to:'/assistant', label:'AI Assistant', icon:Bot},
  {to:'/events', label:'Events & Schedules', icon:CalendarDays},
  {to:'/history', label:'Activity History', icon:Activity},
  {to:'/reports', label:'Reports', icon:FileText},
  {to:'/notifications', label:'Notifications', icon:Bell},
  {to:'/settings', label:'Settings', icon:Settings},
]

function App() {
  return <BrowserRouter><AuthGate /></BrowserRouter>
}

function AuthGate() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supabase) return
    let active = true
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) setError(sessionError.message)
      setSession(data.session)
      setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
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
  if (!session) return <SignIn initialError={error} />
  return <AppShell user={session.user} />
}

function SetupScreen() {
  return <CenteredState><div className="auth-card"><img className="auth-logo" src={iacLogo} alt="Ghana-Korea IAC Report Assistant logo" /><h1>Connect Supabase</h1><p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to your local <code>.env</code>, then restart the dev server.</p></div></CenteredState>
}

function CenteredState({ children }: { children: ReactNode }) {
  return <div className="auth-page">{children}</div>
}

function SignIn({ initialError }: { initialError: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(initialError)
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    setSubmitting(true)
    setError('')
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError) setError(signInError.message)
    setSubmitting(false)
  }

  return <CenteredState><form className="auth-card" onSubmit={submit}>
    <img className="auth-logo" src={iacLogo} alt="Ghana-Korea IAC Report Assistant logo" />
    <h1>Sign in to IAC Reports</h1>
    <p>Use an account created for you in Supabase Auth.</p>
    <label>Email address<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} /></label>
    <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="primary full" type="submit" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign in'}</button>
    <small>Public registration is disabled. Create or invite the account from Supabase Auth.</small>
  </form></CenteredState>
}

function AppShell({ user }: { user: User }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const displayName = typeof user.user_metadata?.full_name === 'string'
    ? user.user_metadata.full_name
    : user.email ?? 'IAC user'

  const signOut = async () => {
    if (!supabase) return
    const { error } = await supabase.auth.signOut()
    if (error) setSignOutError(error.message)
  }

  return <div className="app-shell">
    <aside className={open?'sidebar open':'sidebar'}>
      <div className="brand"><img className="brand-logo" src={iacLogo} alt="Ghana-Korea IAC Report Assistant logo"/><div className="brand-copy"><strong>Report Assistant</strong><span>Ghana-Korea IAC</span></div><button className="icon-button close-nav" onClick={()=>setOpen(false)}><X size={18}/></button></div>
      <nav>{nav.map(({to,label,icon:Icon}) => <NavLink key={to} to={to} end={to==='/'} onClick={()=>setOpen(false)} className={({isActive})=>isActive?'nav-link active':'nav-link'}><Icon size={18}/><span>{label}</span></NavLink>)}</nav>
      <div className="sidebar-footer"><div className="avatar">{displayName.slice(0, 2).toUpperCase()}</div><div><strong>{displayName}</strong><span>Authenticated user</span></div></div>
    </aside>
    {open && <button className="nav-backdrop" onClick={()=>setOpen(false)} aria-label="Close navigation"/>}
    <main><header className="topbar"><button className="icon-button menu-button" onClick={()=>setOpen(true)}><Menu size={20}/></button><div className="setup-status connected"><span/>Signed in to Supabase</div><button className="sign-out" onClick={signOut}><LogOut size={15}/>Sign out</button></header>
      {signOutError && <p className="form-error top-error" role="alert">{signOutError}</p>}
      <div className="page"><Routes><Route path="/" element={<Dashboard user={user}/>}/><Route path="/assistant" element={<ApplicationAssistant user={user}/>}/><Route path="/events" element={<EventsPage user={user}/>}/><Route path="/history" element={<History user={user}/>}/><Route path="/reports" element={<Reports user={user}/>}/><Route path="/notifications" element={<Notifications user={user}/>}/><Route path="/settings" element={<SettingsPage user={user}/>}/></Routes></div>
    </main>
    <button className="assistant-orb-launcher" onClick={() => navigate('/assistant', { state: { startVoiceAssistant: true } })} aria-label="Speak to IAC Assistant" title="Speak to IAC Assistant">
      <span className="voice-orb-aura" aria-hidden="true"/>
      <span className="voice-orb" aria-hidden="true"><span className="voice-orb-dots"><span/><span/><span/></span></span>
    </button>
  </div>
}

export default App
