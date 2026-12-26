import { useEffect, useState } from 'react'
import {
  Activity, AlertTriangle, ArrowUpRight, Bell, CheckCircle2,
  ChevronDown, ClipboardCheck, FileText, Gauge, LayoutDashboard,
  LifeBuoy, Search, Settings, ShieldCheck, ShieldAlert, Users,
} from 'lucide-react'

const navigation = [
  { label: 'Overview', icon: LayoutDashboard, active: true },
  { label: 'Risk register', icon: ShieldAlert },
  { label: 'ITGC controls', icon: ClipboardCheck },
  { label: 'Audit findings', icon: AlertTriangle },
  { label: 'Evidence', icon: FileText },
  { label: 'Reports', icon: Activity },
]

function App() {
  const [apiStatus, setApiStatus] = useState('Checking')

  useEffect(() => {
    fetch('/api/health')
      .then((response) => response.json())
      .then((data) => setApiStatus(data.database === 'connected' ? 'Connected' : 'Degraded'))
      .catch(() => setApiStatus('Offline'))
  }, [])

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#">
          <span className="brand-mark"><ShieldCheck size={22} /></span>
          <span>Open<span className="brand-light">GRC</span><small>GRC WORKSPACE</small></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          {navigation.map(({ label, icon: Icon, active }) => (
            <a className={`nav-link ${active ? 'active' : ''}`} href="#" key={label}>
              <Icon size={18} /><span>{label}</span>
              {label === 'Audit findings' && <span className="nav-count">0</span>}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <a className="nav-link" href="#"><Users size={18} /><span>Team</span></a>
          <a className="nav-link" href="#"><Settings size={18} /><span>Settings</span></a>
          <div className="sidebar-help"><LifeBuoy size={18} /><span>Open-source GRC toolkit</span></div>
          <div className="version">OpenGRC v0.1.0 · Foundation</div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">Workspace <span>/</span> <strong>Overview</strong></div>
          <div className="top-actions">
            <button className="icon-button" aria-label="Search"><Search size={18} /></button>
            <button className="icon-button" aria-label="Notifications"><Bell size={18} /></button>
            <div className="avatar">OG</div>
            <button className="profile-button">Workspace admin <ChevronDown size={15} /></button>
          </div>
        </header>

        <section className="content">
          <div className="welcome-row">
            <div>
              <div className="eyebrow">GOVERNANCE · RISK · COMPLIANCE</div>
              <h1>Good morning</h1>
              <p className="muted">Here’s an overview of your organisation’s GRC posture.</p>
            </div>
            <button className="primary-button"><ArrowUpRight size={16} /> Get started</button>
          </div>

          <div className="notice">
            <div className="notice-icon"><ShieldCheck size={19} /></div>
            <div><strong>Your GRC workspace is ready to configure</strong><p>This is the OpenGRC foundation release. Add controls, risks and audit records as those modules become available.</p></div>
            <span className="notice-tag">FOUNDATION</span>
          </div>

          <div className="section-heading"><div><h2>Workspace overview</h2><p className="muted">Your key GRC indicators will appear here.</p></div><button className="period-button">All time <ChevronDown size={15} /></button></div>

          <div className="metric-grid">
            <Metric icon={ShieldAlert} label="Open risks" value="—" note="Risk register not configured" />
            <Metric icon={ClipboardCheck} label="Controls assessed" value="—" note="Control library coming next" />
            <Metric icon={AlertTriangle} label="Open findings" value="—" note="No audit records yet" />
            <Metric icon={FileText} label="Evidence files" value="—" note="Evidence module coming next" />
          </div>

          <div className="lower-grid">
            <section className="panel">
              <div className="panel-heading"><div><h3>Recent activity</h3><p className="muted">Latest updates across your workspace</p></div><button className="text-button">View all <ArrowUpRight size={14} /></button></div>
              <div className="empty-state"><div className="empty-icon"><Activity size={22} /></div><strong>No activity yet</strong><p>When you add risks, controls or audit findings, updates will appear here.</p></div>
            </section>
            <section className="panel system-panel">
              <div className="panel-heading"><div><h3>System status</h3><p className="muted">Development environment</p></div><span className="live-dot">LIVE</span></div>
              <div className="status-row"><span>Frontend</span><span className="status-good"><CheckCircle2 size={15} /> Running</span></div>
              <div className="status-row"><span>API service</span><span className="status-good"><CheckCircle2 size={15} /> Available</span></div>
              <div className="status-row"><span>Database</span><span className={apiStatus === 'Connected' ? 'status-good' : 'status-warn'}>{apiStatus === 'Connected' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />} {apiStatus}</span></div>
              <div className="system-foot"><Gauge size={15} /> Health checked when the dashboard loads</div>
            </section>
          </div>
          <footer>OpenGRC is open-source software. <span>Built for transparent, practical GRC management.</span></footer>
        </section>
      </main>
    </div>
  )
}

function Metric({ icon: Icon, label, value, note }) {
  return <div className="metric-card"><div className="metric-top"><span>{label}</span><span className="metric-icon"><Icon size={18} /></span></div><div className="metric-value">{value}</div><div className="metric-note">{note}</div></div>
}

export default App
