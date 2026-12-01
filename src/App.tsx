import { createElement, isValidElement, useState } from 'react'
import { BrowserRouter, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import { Activity, Bot, CalendarDays, Download, FileText, LayoutDashboard, Menu, Mic, Plus, Search, Settings, Upload, UserRound, X } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { jsPDF } from 'jspdf'
import { Document, Packer, Paragraph, TextRun } from 'docx'
import { saveAs } from 'file-saver'
import iacLogo from './assets/logo.png'
import './App.css'

type ActivityStatus = 'Draft' | 'Confirmed' | 'Archived'
type IacActivity = {
  id: string; title: string; category: string; facility: string; description: string
  date: string; startTime?: string; endTime?: string; participants?: number
  organisation?: string; challenges?: string; status: ActivityStatus
}
type Report = { id: string; title: string; period: string; status: 'Draft' | 'Approved'; content: string; modified: string }

const sampleActivities: IacActivity[] = [
  { id:'1', title:'Artificial Intelligence Workshop', category:'Training', facility:'IT Training Lab', description:'Sample record: introduction to artificial intelligence and its applications.', date:'2026-11-18', startTime:'10:00', endTime:'13:00', participants:35, status:'Confirmed' },
  { id:'2', title:'Institutional Partnership Meeting', category:'General IAC', facility:'Conference Room 1', description:'Sample record: discussion of a prospective institutional partnership.', date:'2026-11-12', startTime:'09:30', endTime:'11:00', organisation:'Sample Organisation', status:'Confirmed' },
  { id:'3', title:'Digital Literacy Session', category:'Training', facility:'IT Training Lab', description:'Sample record: introductory digital skills session.', date:'2026-10-27', participants:28, status:'Confirmed' },
]

const nav = [
  {to:'/', label:'Dashboard', icon:LayoutDashboard},
  {to:'/assistant', label:'AI Assistant', icon:Bot},
  {to:'/history', label:'Activity History', icon:Activity},
  {to:'/reports', label:'Reports', icon:FileText},
  {to:'/settings', label:'Settings', icon:Settings},
]

function formatDate(date: string) { return new Date(date+'T12:00:00').toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'numeric'}) }

function App() {
  return <BrowserRouter><AppShell /></BrowserRouter>
}

function AppShell() {
  const [open, setOpen] = useState(false)
  return <div className="app-shell">
    <aside className={open?'sidebar open':'sidebar'}>
      <div className="brand"><img className="brand-logo" src={iacLogo} alt="Ghana-Korea IAC Report Assistant logo"/><div className="brand-copy"><strong>Report Assistant</strong><span>Ghana-Korea IAC</span></div><button className="icon-button close-nav" onClick={()=>setOpen(false)}><X size={18}/></button></div>
      <nav>{nav.map(({to,label,icon:Icon}) => <NavLink key={to} to={to} end={to==='/'} onClick={()=>setOpen(false)} className={({isActive})=>isActive?'nav-link active':'nav-link'}><Icon size={18}/><span>{label}</span></NavLink>)}</nav>
      <div className="sidebar-footer"><div className="avatar">KA</div><div><strong>Kwame Adjei</strong><span>Administrator</span></div></div>
    </aside>
    {open && <button className="nav-backdrop" onClick={()=>setOpen(false)} aria-label="Close navigation"/>}
    <main><header className="topbar"><button className="icon-button menu-button" onClick={()=>setOpen(true)}><Menu size={20}/></button><div className="setup-status"><span/>Local demo mode — configure Supabase and OpenAI</div></header>
      <div className="page"><Routes><Route path="/" element={<Dashboard/>}/><Route path="/assistant" element={<Assistant/>}/><Route path="/history" element={<History/>}/><Route path="/reports" element={<Reports/>}/><Route path="/settings" element={<SettingsPage/>}/></Routes></div>
    </main>
  </div>
}

function Dashboard() {
  const navigate = useNavigate()
  const chart=[{month:'Jun',activities:8},{month:'Jul',activities:11},{month:'Aug',activities:7},{month:'Sep',activities:14},{month:'Oct',activities:10},{month:'Nov',activities:3}]
  return <>
    <div className="page-heading"><div><p className="eyebrow">OVERVIEW</p><h1>Good morning, Kwame</h1></div><button className="primary" onClick={()=>navigate('/assistant')}><Plus size={18}/>Record activity</button></div>
    <div className="stats-grid">
      <Stat label="Activities this month" value="3" icon={Activity} tone="blue"/><Stat label="Training sessions" value="2" icon={<span>01</span>} tone="purple"/><Stat label="Conference activities" value="1" icon={CalendarDays} tone="orange"/><Stat label="Reports generated" value="4" icon={FileText} tone="green"/>
    </div>
    <div className="dashboard-grid">
      <section className="card chart-card"><CardHeading title="Activity overview" subtitle="Past six months"/><ResponsiveContainer width="100%" height={250}><BarChart data={chart} margin={{left:-25,right:8}}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf0f5"/><XAxis dataKey="month" axisLine={false} tickLine={false}/><YAxis axisLine={false} tickLine={false}/><Tooltip/><Bar dataKey="activities" fill="#2f63d4" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></section>
      <section className="card recent-card"><div className="card-heading"><CardHeading title="Recent activities" subtitle="Latest recorded items"/><button className="text-button" onClick={()=>navigate('/history')}>View all</button></div>{sampleActivities.map(a=><div className="recent-row" key={a.id}><div className="recent-icon"><Activity size={16}/></div><div><strong>{a.title}</strong><span>{a.facility} · {formatDate(a.date)}</span></div></div>)}</section>
    </div>
    <div className="quick-actions"><button onClick={()=>navigate('/assistant')}><Bot size={20}/><span><strong>Open AI Assistant</strong><small>Record or ask about activities</small></span></button><button onClick={()=>navigate('/reports')}><FileText size={20}/><span><strong>Generate report</strong><small>Create an institutional report</small></span></button></div>
  </>
}

function CardHeading({title,subtitle}:{title:string;subtitle:string}){return <div><h2>{title}</h2><p>{subtitle}</p></div>}
function Stat({label,value,icon:Icon,tone}:{label:string;value:string;icon:any;tone:string}) {
  const iconContent = isValidElement(Icon)
    ? Icon
    : typeof Icon === 'function' || (Icon && (Icon.$$typeof || Icon.render))
      ? createElement(Icon, {size:20})
      : Icon
  return <div className="stat-card"><div className={`stat-icon ${tone}`}>{iconContent}</div><div><span>{label}</span><strong>{value}</strong></div></div>
}

function Assistant() {
  const [input,setInput]=useState('')
  const [messages,setMessages]=useState([{role:'assistant',text:'Hello! Describe an IAC activity, ask about previous records, or request a report.'}])
  const [preview,setPreview]=useState<IacActivity|null>(null)
  const [recording,setRecording]=useState(false)
  const send=()=>{
    if(!input.trim())return
    const text=input.trim(); setMessages(m=>[...m,{role:'user',text}]); setInput('')
    if(/workshop|session|meeting|visit|training|delegation|today|record/i.test(text)){
      setPreview({id:crypto.randomUUID(),title:'Activity extracted from message',category:'Training',facility:'IT Training Lab',description:text,date:new Date().toISOString().slice(0,10),status:'Draft'})
      setMessages(m=>[...m,{role:'assistant',text:'I extracted a draft below. Please review and edit it before confirming.'}])
    }else setMessages(m=>[...m,{role:'assistant',text:'I can answer this from saved records once Supabase is connected. No historical information should be guessed.'}])
  }
  const dictate=()=>{
    const SpeechRecognition=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition
    if(!SpeechRecognition){alert('Speech recognition is not supported in this browser.');return}
    const recognition=new SpeechRecognition(); recognition.continuous=false; recognition.interimResults=true; setRecording(true)
    recognition.onresult=(event:any)=>setInput(Array.from(event.results).map((r:any)=>r[0].transcript).join(' '))
    recognition.onend=()=>setRecording(false); recognition.onerror=()=>setRecording(false); recognition.start()
  }
  return <div className="assistant-layout"><section className="assistant-card">
    <div className="assistant-heading"><div className="ai-avatar"><Bot size={22}/></div><div><h1>IAC Assistant</h1><p>{recording?'Listening...':'AI-powered reporting companion'}</p></div></div>
    <div className="chat-area">{messages.map((m,i)=><div key={i} className={`message ${m.role}`}><div className="message-avatar">{m.role==='assistant'?<Bot size={15}/>:<UserRound size={15}/>}</div><div>{m.text}</div></div>)}</div>
    <div className="composer"><textarea value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}}} placeholder="Describe an activity or ask a question..."/><button className={recording?'mic recording':'mic'} onClick={dictate} title="Dictate"><Mic size={19}/></button><button className="send" onClick={send}>Send</button></div>
  </section>{preview?<ActivityPreview activity={preview} onChange={setPreview} onConfirm={()=>{setMessages(m=>[...m,{role:'assistant',text:'The activity is confirmed in this demo. Connect Supabase to persist it.'}]);setPreview(null)}} onCancel={()=>setPreview(null)}/>:<aside className="assistant-tips"><h3>Try asking</h3>{['Record today’s workshop','Show November activities','Generate a monthly report'].map(x=><button key={x} onClick={()=>setInput(x)}>{x}</button>)}</aside>}</div>
}

function ActivityPreview({activity,onChange,onConfirm,onCancel}:{activity:IacActivity;onChange:(a:IacActivity)=>void;onConfirm:()=>void;onCancel:()=>void}) {
  const update=(key:keyof IacActivity,value:any)=>onChange({...activity,[key]:value})
  return <aside className="preview-card"><div className="preview-header"><div><p className="eyebrow">ACTIVITY DRAFT</p><h2>Review before saving</h2></div><span className="status draft">Draft</span></div>
    <label>Title<input value={activity.title} onChange={e=>update('title',e.target.value)}/></label>
    <div className="form-grid"><label>Category<select value={activity.category} onChange={e=>update('category',e.target.value)}><option>Training</option><option>Conference</option><option>Internet Lounge</option><option>General IAC</option></select></label><label>Facility<input value={activity.facility} onChange={e=>update('facility',e.target.value)}/></label></div>
    <label>Date<input type="date" value={activity.date} onChange={e=>update('date',e.target.value)}/></label>
    <label>Description<textarea value={activity.description} onChange={e=>update('description',e.target.value)}/></label>
    <label>Participants<input type="number" value={activity.participants??''} onChange={e=>update('participants',e.target.value?Number(e.target.value):undefined)} placeholder="Enter participant count"/></label>
    <div className="preview-actions"><button className="secondary" onClick={onCancel}>Cancel</button><button className="primary" onClick={onConfirm}>Confirm & save</button></div>
  </aside>
}

function History() {
  const [items,setItems]=useState<IacActivity[]>(sampleActivities)
  const [search,setSearch]=useState('')
  const [category,setCategory]=useState('All')
  const [editing,setEditing]=useState<IacActivity|null>(null)
  const filtered=items.filter(a=>(category==='All'||a.category===category)&&(`${a.title} ${a.description} ${a.facility}`.toLowerCase().includes(search.toLowerCase())))
  const save=(activity:IacActivity)=>{
    setItems(prev=>prev.some(a=>a.id===activity.id)?prev.map(a=>a.id===activity.id?activity:a):[activity,...prev])
    setEditing(null)
  }
  return <>
    <div className="page-heading"><div><p className="eyebrow">RECORDS</p><h1>Activity History</h1></div><button className="primary" onClick={()=>setEditing({id:crypto.randomUUID(),title:'',category:'Training',facility:'IT Training Lab',description:'',date:new Date().toISOString().slice(0,10),status:'Draft'})}><Plus size={18}/>New activity</button></div>
    <div className="toolbar"><div className="search-box"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search activities"/></div><select value={category} onChange={e=>setCategory(e.target.value)}><option>All</option><option>Training</option><option>Conference</option><option>Internet Lounge</option><option>General IAC</option></select></div>
    {editing&&<div className="modal-backdrop"><div className="modal"><div className="modal-heading"><h2>{editing.title?'Edit activity':'Create activity'}</h2><button className="icon-button" onClick={()=>setEditing(null)}><X size={18}/></button></div><ActivityForm activity={editing} onSave={save}/></div></div>}
    <div className="table-card"><table><thead><tr><th>Activity</th><th>Category</th><th>Facility</th><th>Date</th><th>Status</th><th></th></tr></thead><tbody>{filtered.map(a=><tr key={a.id}><td><strong>{a.title}</strong><span>{a.description}</span></td><td>{a.category}</td><td>{a.facility}</td><td>{formatDate(a.date)}</td><td><span className={`status ${a.status.toLowerCase()}`}>{a.status}</span></td><td><button className="row-action" onClick={()=>setEditing(a)}>Edit</button></td></tr>)}</tbody></table>{filtered.length===0&&<div className="empty-state">No activities match this view.</div>}</div>
  </>
}

function ActivityForm({activity,onSave}:{activity:IacActivity;onSave:(a:IacActivity)=>void}) {
  const [form,setForm]=useState(activity)
  const update=(key:keyof IacActivity,value:any)=>setForm({...form,[key]:value})
  return <div className="activity-form"><div className="form-grid"><label>Title<input value={form.title} onChange={e=>update('title',e.target.value)} required/></label><label>Date<input type="date" value={form.date} onChange={e=>update('date',e.target.value)}/></label></div><div className="form-grid"><label>Category<select value={form.category} onChange={e=>update('category',e.target.value)}><option>Training</option><option>Conference</option><option>Internet Lounge</option><option>General IAC</option></select></label><label>Facility<input value={form.facility} onChange={e=>update('facility',e.target.value)}/></label></div><label>Description<textarea value={form.description} onChange={e=>update('description',e.target.value)}/></label><label>Participants<input type="number" value={form.participants??''} onChange={e=>update('participants',e.target.value?Number(e.target.value):undefined)}/></label><div className="preview-actions"><button className="secondary" onClick={()=>onSave({...form,status:'Draft'})}>Save draft</button><button className="primary" disabled={!form.title.trim()} onClick={()=>onSave({...form,status:'Confirmed'})}>Confirm & save</button></div></div>
}

function Reports() {
  const [period,setPeriod]=useState('November 2026')
  const [reports,setReports]=useState<Report[]>([])
  const [selected,setSelected]=useState<Report|null>(null)
  const generate=()=>{
    const content=`Ghana-Korea Information Access Center\nInstitutional Activity Report\n\nReporting Period: ${period}\n\nExecutive Summary\nThis report contains only confirmed information available in the application. No additional institutional achievements have been inferred.\n\nActivities Undertaken\n• Artificial Intelligence Workshop (Sample record)\n• Institutional Partnership Meeting (Sample record)\n\nChallenges and Observations\nNo challenges were provided for the available sample records.\n`
    const report={id:crypto.randomUUID(),title:`IAC ${period} Report`,period,status:'Draft' as const,content,modified:new Date().toLocaleDateString()}
    setReports(r=>[report,...r]);setSelected(report)
  }
  const exportPdf=(report:Report)=>{
    const pdf=new jsPDF(); let y=20
    pdf.setFontSize(16);pdf.text(report.title,20,y);y+=12;pdf.setFontSize(10)
    report.content.split('\n').forEach(line=>{if(y>275){pdf.addPage();y=20}pdf.text(line,20,y);y+=7});pdf.save(`${report.title}.pdf`)
  }
  const exportWord=async(report:Report)=>{
    const doc=new Document({sections:[{properties:{},children:report.content.split('\n').map(line=>new Paragraph({children:[new TextRun(line)]}))}]})
    saveAs(await Packer.toBlob(doc),`${report.title}.docx`)
  }
  return <>
    <div className="page-heading"><div><p className="eyebrow">DOCUMENTS</p><h1>Reports</h1></div></div>
    <div className="report-layout"><aside className="card generate-card"><h2>Generate report</h2><label>Reporting period<select value={period} onChange={e=>setPeriod(e.target.value)}><option>November 2026</option><option>October 2026</option><option>Quarter 4 2026</option><option>Annual 2026</option></select></label><label>Additional instructions<textarea placeholder="Optional instructions for the report"/></label><button className="primary full" onClick={generate}><FileText size={17}/>Generate report</button></aside>
    <section className="card report-list"><div className="card-heading"><div><h2>Report history</h2><p>{reports.length} report(s) generated</p></div></div>{reports.length===0?<div className="empty-state"><FileText size={32}/><strong>No reports yet</strong><span>Choose a period to generate your first report.</span></div>:reports.map(r=><button className="report-row" key={r.id} onClick={()=>setSelected(r)}><div className="report-icon"><FileText size={18}/></div><div><strong>{r.title}</strong><span>{r.period} · Modified {r.modified}</span></div><span className={`status ${r.status.toLowerCase()}`}>{r.status}</span></button>)}</section></div>
    {selected&&<div className="modal-backdrop"><div className="modal report-modal"><div className="modal-heading"><h2>{selected.title}</h2><button className="icon-button" onClick={()=>setSelected(null)}><X size={18}/></button></div><textarea className="report-editor" value={selected.content} onChange={e=>setSelected({...selected,content:e.target.value})}/><div className="preview-actions"><button className="secondary" onClick={()=>exportPdf(selected)}><Download size={16}/>Download PDF</button><button className="primary" onClick={()=>exportWord(selected)}><Download size={16}/>Download Word</button></div></div></div>}
  </>
}

function SettingsPage() {
  return <>
    <div className="page-heading"><div><p className="eyebrow">CONFIGURATION</p><h1>Settings</h1></div></div>
    <div className="settings-layout"><section className="card settings-card"><h2>Profile</h2><div className="form-grid"><label>Full name<input defaultValue="Kwame Adjei"/></label><label>Email address<input type="email" defaultValue="kwame@example.com"/></label></div></section><section className="card settings-card"><h2>Organisation</h2><label>Organisation name<input defaultValue="Ghana-Korea Information Access Center"/></label><label>Organisation logo</label><div className="upload-box"><Upload size={20}/><span>Upload official IAC logo</span><small>PNG or JPG, used only with the user's approval</small></div></section><section className="card settings-card"><h2>AI Preferences</h2><div className="form-grid"><label>Assistant name<input defaultValue="IAC Assistant"/></label><label>Report tone<select><option>Professional</option><option>Formal</option><option>Concise</option></select></label></div><label>Default export format<select><option>PDF</option><option>Word (.docx)</option></select></label><button className="primary">Save preferences</button></section></div>
  </>
}

export default App
