import { useEffect, useMemo, useState } from 'react'
import {
  Activity, AlertTriangle, ArrowUp, Bell, Check, ClipboardCheck, Clock3, FileClock, FileText, Filter,
  Home, LayoutDashboard, ListTodo, Pencil, Plus, RefreshCw, Save, Search, Settings, ShieldAlert,
  ShieldCheck, Trash2, Users, X,
} from 'lucide-react'
import { EvidencePage, FindingsPage, ReportsPage } from './Phase4'
import { apiFetch, setCsrfToken } from './api'
import { AuditLogsPage, AuthPage, SettingsPage, UsersPage } from './AuthPages'
import { WorkflowPage } from './Workflow'

const nav = [['Dashboard', LayoutDashboard], ['My Tasks', ListTodo], ['Risk register', ShieldAlert], ['ITGC controls', ClipboardCheck], ['Audit findings', AlertTriangle], ['Evidence', FileText], ['Reports', Activity], ['Audit Logs', FileClock], ['Users', Users], ['Settings', Settings]]
const riskCategories = ['Access Management', 'Data Protection', 'Infrastructure', 'Third-Party', 'Operations', 'Governance', 'Other']
const classifications = ['Access Management', 'Change Management', 'IT Operations', 'Backup & Recovery', 'Security Operations']
const frequencies = ['Daily', 'Weekly', 'Monthly', 'Quarterly', 'Annual']
const types = ['Preventive', 'Detective', 'Corrective']
const assessmentStatuses = ['Not Assessed', 'In Progress', 'Assessed']
const ratings = ['Effective', 'Partially Effective', 'Ineffective']
const blankRisk = { title: '', description: '', category: riskCategories[0], likelihood: 3, impact: 3, owner: '', treatment: 'Mitigate', treatment_plan: '', status: 'Open' }
const blankControl = { reference: '', title: '', description: '', objective: '', owner: '', classification: classifications[0], control_type: 'Preventive', frequency: 'Quarterly', assessment_status: 'Not Assessed', rating: '', due_date: '', review_status: 'Not Submitted', reviewer_email: '', review_notes: '', evidence_description: '', assessment_notes: '' }
const scoreRating = score => score >= 20 ? 'Critical' : score >= 12 ? 'High' : score >= 6 ? 'Medium' : 'Low'
const apiError = async response => {
  try {
    const data = await response.json()
    return typeof data.detail === 'string' ? data.detail : 'Please check the required fields.'
  } catch { return 'The request could not be completed.' }
}

export default function App() {
  const [risks, setRisks] = useState([])
  const [controls, setControls] = useState([])
  const [findings, setFindings] = useState([])
  const [evidence, setEvidence] = useState([])
  const [tasks, setTasks] = useState([])
  const [reviewers, setReviewers] = useState([])
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [authStatus, setAuthStatus] = useState(null)
  const [page, setPage] = useState('Dashboard')
  const [riskModal, setRiskModal] = useState(false)
  const [controlModal, setControlModal] = useState(false)
  const [editingRisk, setEditingRisk] = useState(null)
  const [editingControl, setEditingControl] = useState(null)
  const [riskForm, setRiskForm] = useState(blankRisk)
  const [controlForm, setControlForm] = useState(blankControl)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const [controlFilter, setControlFilter] = useState('All')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function loadRisks() {
    try { const response = await apiFetch('/api/risks'); if (!response.ok) throw Error(); setRisks(await response.json()) }
    catch { setError('Cannot reach the API. Check that Docker services are running.') }
  }
  async function loadControls() {
    try { const response = await apiFetch('/api/controls'); if (!response.ok) throw Error(); setControls(await response.json()) }
    catch { setError('Cannot load ITGC controls. Check that the API and database are running.') }
  }
  async function loadPhase4() {
    try {
      const [findingResponse, evidenceResponse] = await Promise.all([apiFetch('/api/findings'), apiFetch('/api/evidence')])
      if (!findingResponse.ok || !evidenceResponse.ok) throw Error()
      setFindings(await findingResponse.json()); setEvidence(await evidenceResponse.json())
    } catch { setError('Cannot load Phase 4 records. Check that the API and database are running.') }
  }
  async function loadTasks() {
    try { const response = await apiFetch('/api/tasks'); if (!response.ok) throw Error(); const result = await response.json(); setTasks(result.items || []) }
    catch { setTasks([]) }
  }
  async function loadReviewers() {
    try { const response = await apiFetch('/api/reviewers'); if (response.ok) setReviewers(await response.json()) }
    catch { setReviewers([]) }
  }
  async function refreshPhase4() { await Promise.all([loadPhase4(), loadControls(), loadRisks(), loadTasks()]) }
  useEffect(() => {
    let mounted = true
    async function restoreSession() {
      try {
        const statusResponse = await fetch('/api/auth/status')
        if (statusResponse.ok && mounted) setAuthStatus(await statusResponse.json())
        const response = await fetch('/api/auth/me', { credentials: 'same-origin' })
        if (response.ok) { const result = await response.json(); if (mounted) { setUser(result.user); setCsrfToken(result.csrf_token) } }
      } catch { if (mounted) setError('Cannot reach the authentication service.') }
      finally { if (mounted) setAuthReady(true) }
    }
    restoreSession()
    const expire = () => { setUser(null); setCsrfToken('') }
    window.addEventListener('opengrc-auth-expired', expire)
    return () => { mounted = false; window.removeEventListener('opengrc-auth-expired', expire) }
  }, [])
  useEffect(() => {
    if (!user) return
    loadRisks(); loadControls(); loadPhase4(); loadTasks()
    if (user.role === 'Admin' || user.role === 'Auditor') loadReviewers()
    const timer = window.setInterval(loadTasks, 60000)
    return () => window.clearInterval(timer)
  }, [user])

  const shownRisks = useMemo(() => risks.filter(risk => (filter === 'All' || risk.status === filter) && [risk.title, risk.owner, risk.category].join(' ').toLowerCase().includes(query.toLowerCase())), [risks, filter, query])
  const shownControls = useMemo(() => controls.filter(control => (controlFilter === 'All' || control.assessment_status === controlFilter) && [control.reference, control.title, control.owner, control.classification].join(' ').toLowerCase().includes(query.toLowerCase())), [controls, controlFilter, query])

  function createRisk() { setEditingRisk(null); setRiskForm({ ...blankRisk }); setError(''); setRiskModal(true) }
  function editRisk(risk) { setEditingRisk(risk.id); setRiskForm({ ...risk }); setError(''); setRiskModal(true) }
  async function saveRisk(event) {
    event.preventDefault(); setSaving(true); setError('')
    try {
      const response = await apiFetch(editingRisk ? `/api/risks/${editingRisk}` : '/api/risks', { method: editingRisk ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...riskForm, likelihood: +riskForm.likelihood, impact: +riskForm.impact }) })
      if (!response.ok) throw Error(await apiError(response))
      setRiskModal(false); await loadRisks()
    } catch (requestError) { setError(requestError.message) } finally { setSaving(false) }
  }
  async function removeRisk(risk) {
    if (!confirm(`Delete risk: ${risk.title}?`)) return
    const response = await apiFetch(`/api/risks/${risk.id}`, { method: 'DELETE' })
    if (response.ok) loadRisks(); else setError('Could not delete this risk.')
  }

  function createControl() { setEditingControl(null); setControlForm({ ...blankControl }); setError(''); setControlModal(true) }
  function editControl(control) { setEditingControl(control.id); setControlForm({ ...control, rating: control.rating || '' }); setError(''); setControlModal(true) }
  function updateControlField(key, value) {
    setControlForm(current => ({ ...current, [key]: value, ...(key === 'assessment_status' && value !== 'Assessed' ? { rating: '' } : {}) }))
  }
  async function saveControl(event) {
    event.preventDefault(); setSaving(true); setError('')
    const payload = { ...controlForm, rating: controlForm.assessment_status === 'Assessed' ? (controlForm.rating || null) : null }
    try {
      const response = await apiFetch(editingControl ? `/api/controls/${editingControl}` : '/api/controls', { method: editingControl ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!response.ok) throw Error(await apiError(response))
      setControlModal(false); await Promise.all([loadControls(), loadTasks()])
    } catch (requestError) { setError(requestError.message) } finally { setSaving(false) }
  }
  async function removeControl(control) {
    if (!confirm(`Delete control ${control.reference}: ${control.title}?`)) return
    const response = await apiFetch(`/api/controls/${control.id}`, { method: 'DELETE' })
    if (response.ok) loadControls(); else setError('Could not delete this control.')
  }

  const assessedCount = controls.filter(control => control.assessment_status === 'Assessed').length
  const effectiveCount = controls.filter(control => control.rating === 'Effective').length
  const inProgressCount = controls.filter(control => control.assessment_status === 'In Progress').length
  const [dashboardPeriod, setDashboardPeriod] = useState('30')
  const [dashboardCategory, setDashboardCategory] = useState('All Categories')
  const [dashboardOwner, setDashboardOwner] = useState('All Owners')
  const controlOwners = [...new Set([...controls.map(control => control.owner), ...risks.map(risk => risk.owner), ...findings.map(finding => finding.owner)].filter(Boolean))].sort()
  const periodStart = dashboardPeriod === 'all' ? null : Date.now() - Number(dashboardPeriod) * 24 * 60 * 60 * 1000
  const withinPeriod = item => !periodStart || !item.created_at || new Date(item.created_at).getTime() >= periodStart
  const dashboardControls = controls.filter(control => (dashboardOwner === 'All Owners' || control.owner === dashboardOwner) && withinPeriod(control) && (!query || [control.reference, control.title, control.owner, control.classification].join(' ').toLowerCase().includes(query.toLowerCase())))
  const dashboardRisks = risks.filter(risk => (dashboardCategory === 'All Categories' || risk.category === dashboardCategory) && (dashboardOwner === 'All Owners' || risk.owner === dashboardOwner) && withinPeriod(risk) && (!query || [risk.title, risk.owner, risk.category].join(' ').toLowerCase().includes(query.toLowerCase())))
  const openRiskCount = risks.filter(risk => risk.status !== 'Closed').length
  const ineffectiveCount = controls.filter(control => control.rating === 'Ineffective').length
  const health = assessedCount ? `${Math.round((effectiveCount / assessedCount) * 100)}%` : '—'
  const isAdmin = user?.role === 'Admin'
  const canAudit = isAdmin || user?.role === 'Auditor'
  const canManageControls = canAudit || user?.role === 'Control Owner'
  const visibleNav = nav.filter(([name]) => (name !== 'Users' && name !== 'Settings' || isAdmin) && (name !== 'Audit Logs' || canAudit))
  async function signOut() {
    try { await apiFetch('/api/auth/logout', { method: 'POST' }) } finally { setCsrfToken(''); setUser(null) }
  }

  if (!authReady) return <main className="auth-screen"><section className="auth-card auth-loading"><span className="auth-brand-icon"><ShieldCheck size={20} /></span><p>Loading your secure workspace…</p></section></main>
  if (!user) return <AuthPage status={authStatus} onSignedIn={setUser} />

  return <div className="app-shell">
    <aside className="sidebar">
      <button className={`sidebar-home ${page === 'Dashboard' ? 'home-current' : ''}`} onClick={() => setPage('Dashboard')}><Home size={15} />Home</button>
      <div className="workspace-label">WORKSPACE</div>
      <nav aria-label="Workspace navigation">{visibleNav.map(([name, Icon]) => { const count = name === 'My Tasks' ? tasks.length : name === 'Risk register' ? openRiskCount : name === 'ITGC controls' ? controls.length : name === 'Audit findings' ? findings.length : name === 'Evidence' ? evidence.length : null; return <button key={name} onClick={() => { setPage(name); setQuery(''); setError('') }} className={`nav-link ${page === name ? 'active' : ''}`} aria-current={page === name ? 'page' : undefined}><Icon size={17} /><span>{name}</span>{count !== null && count > 0 && <span className="nav-count">{count}</span>}</button> })}</nav>
      <div className="sidebar-bottom"><div className="sidebar-profile"><div className="avatar">{user.full_name.split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase()}</div><div><strong>{user.full_name}</strong><small>{user.role}</small></div></div><button className="signout-button" onClick={signOut}>Sign out</button><div className="version">OpenGRC Phase 7</div></div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><div className="topbar-brand"><span className="topbar-brand-mark"><ShieldCheck size={16} /></span><strong>OpenGRC</strong></div><span className="topbar-divider" /><button className={`top-tab ${page === 'Dashboard' ? 'top-tab-active' : ''}`} onClick={() => setPage('Dashboard')}><LayoutDashboard size={14} /> CCM Dashboard</button><button className={`top-tab ${page === 'ITGC controls' ? 'top-tab-active' : ''}`} onClick={() => setPage('ITGC controls')}><ClipboardCheck size={14} /> Control Definition</button><button className={`top-tab ${page === 'My Tasks' ? 'top-tab-active' : ''}`} onClick={() => setPage('My Tasks')}><ListTodo size={14} /> My Tasks</button><button className={`top-tab ${page === 'Users' ? 'top-tab-active' : ''}`} onClick={() => isAdmin && setPage('Users')} disabled={!isAdmin}><Users size={14} /> Users</button><button className={`top-tab ${page === 'Settings' ? 'top-tab-active' : ''}`} onClick={() => isAdmin && setPage('Settings')} disabled={!isAdmin}><Settings size={14} /> Settings</button></div><div className="top-actions"><label className="header-search"><Search size={14} /><input aria-label="Search current register" placeholder="Search" value={query} onChange={event => setQuery(event.target.value)} /></label><button className="header-icon-button" aria-label="Open my tasks" title="Open my tasks" onClick={() => setPage('My Tasks')}><Bell size={16} />{tasks.length > 0 && <span className="header-alert-count">{tasks.length}</span>}</button><div className="top-avatar" title={`${user.full_name} · ${user.role}`}>{user.full_name.split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase()}</div></div></header>
      <section className="content">
        {page === 'Dashboard' ? <DashboardReference risks={dashboardRisks} controls={controls} findings={findings} filteredControls={dashboardControls} controlOwners={controlOwners} dashboardPeriod={dashboardPeriod} setDashboardPeriod={setDashboardPeriod} dashboardCategory={dashboardCategory} setDashboardCategory={setDashboardCategory} dashboardOwner={dashboardOwner} setDashboardOwner={setDashboardOwner} health={health} onNavigate={setPage} /> : page === 'My Tasks' ? <WorkflowPage tasks={tasks} onRefresh={loadTasks} onNavigate={setPage} canReview={canAudit} /> : page === 'Risk register' ? <>
          <div className="welcome-row"><div><div className="eyebrow">GOVERNANCE · RISK · COMPLIANCE</div><h1>Risk register</h1><p className="muted">Identify, assess and track your organisation’s risks.</p></div>{canAudit && <button className="primary-button" onClick={createRisk}><Plus size={16} /> Add risk</button>}</div>
          <div className="metric-grid">{[['Total risks', risks.length, 'Recorded risks'], ['Critical risks', risks.filter(risk => risk.inherent_rating === 'Critical').length, 'Score 20–25'], ['High risks', risks.filter(risk => risk.inherent_rating === 'High').length, 'Score 12–19'], ['Open risks', risks.filter(risk => risk.status !== 'Closed').length, 'Not closed']].map(([label, value, note]) => <div className="metric-card" key={label}><div className="metric-top">{label}<ShieldAlert size={18} /></div><div className="metric-value">{value}</div><div className="metric-note">{note}</div></div>)}</div>
          <section className="panel register-panel"><div className="panel-heading"><div><h3>All risks</h3><p className="muted">Showing {shownRisks.length} of {risks.length}</p></div><button className="outline-button" onClick={loadRisks}><RefreshCw size={14} /> Refresh</button></div><div className="filters"><SearchBox value={query} onChange={setQuery} placeholder="Search risks, owners or categories" /><select aria-label="Filter risks by status" value={filter} onChange={event => setFilter(event.target.value)}>{['All', 'Open', 'In Progress', 'Closed'].map(value => <option key={value}>{value}</option>)}</select></div><div className="table-wrap"><table><thead><tr><th>RISK</th><th>CATEGORY</th><th>OWNER</th><th>INHERENT SCORE</th><th>TREATMENT</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{shownRisks.map(risk => <tr key={risk.id}><td><strong>{risk.title}</strong><small>{risk.description}</small></td><td>{risk.category}</td><td>{risk.owner || 'Unassigned'}</td><td><span className={`rating rating-${risk.inherent_rating.toLowerCase()}`}>{risk.inherent_score} · {risk.inherent_rating}</span></td><td>{risk.treatment}</td><td>{risk.status}</td><td>{canAudit ? <RowActions canEdit={canAudit} canDelete={isAdmin} onEdit={() => editRisk(risk)} onDelete={() => removeRisk(risk)} /> : <span className="muted">View only</span>}</td></tr>)}{!shownRisks.length && <EmptyRow colSpan="7" hasItems={risks.length > 0} message="No risks recorded yet" detail="Add a risk to start the register." action={canAudit ? 'Add risk' : ''} onAction={createRisk} />}</tbody></table></div></section>
          {error && !riskModal && <p className="form-error" role="alert">{error}</p>}<footer>OpenGRC · Risk assessments should be reviewed by appropriate risk owners.</footer>
        </> : page === 'ITGC controls' ? <>
          <div className="welcome-row"><div><div className="eyebrow">IT GENERAL CONTROLS · ASSESSMENT</div><h1>ITGC control management</h1><p className="muted">Maintain the control inventory and track assessment evidence and effectiveness.</p></div>{canAudit && <button className="primary-button" onClick={createControl}><Plus size={16} /> Add control</button>}</div>
          <div className="starter-notice"><span className="notice-icon"><ClipboardCheck size={18} /></span><div><strong>Starter examples are proposed controls</strong><p>These examples are not confirmed controls at your organisation. Review and tailor each entry before relying on it.</p></div><span className="notice-tag">NOT ASSESSED BY DEFAULT</span></div>
          <div className="metric-grid control-metrics">{[['Inventory', controls.length, 'Controls recorded'], ['Assessed', assessedCount, 'Assessment completed'], ['In progress', inProgressCount, 'Assessment underway'], ['Effective', effectiveCount, 'Rated effective']].map(([label, value, note]) => <div className="metric-card" key={label}><div className="metric-top">{label}<ClipboardCheck size={18} /></div><div className="metric-value">{value}</div><div className="metric-note">{note}</div></div>)}</div>
          <section className="panel register-panel"><div className="panel-heading"><div><h3>Control inventory</h3><p className="muted">Showing {shownControls.length} of {controls.length} controls</p></div><button className="outline-button" onClick={loadControls}><RefreshCw size={14} /> Refresh</button></div><div className="filters"><SearchBox value={query} onChange={setQuery} placeholder="Search controls, owners or classifications" /><select aria-label="Filter controls by assessment status" value={controlFilter} onChange={event => setControlFilter(event.target.value)}>{['All', ...assessmentStatuses].map(value => <option key={value}>{value}</option>)}</select></div><div className="table-wrap"><table className="control-table"><thead><tr><th>REFERENCE / CONTROL</th><th>CLASSIFICATION</th><th>TYPE / FREQUENCY</th><th>OWNER / DUE</th><th>ASSESSMENT / REVIEW</th><th>EFFECTIVENESS</th><th>ACTIONS</th></tr></thead><tbody>{shownControls.map(control => <tr key={control.id}><td><div className="control-name"><strong>{control.reference}</strong>{control.is_starter && <span className="starter-pill">Starter</span>}</div><span className="control-title">{control.title}</span><small>{control.objective || control.description}</small></td><td>{control.classification}</td><td>{control.control_type}<small>{control.frequency}</small></td><td>{control.owner || 'Unassigned'}<small>Due {control.due_date || 'not set'}</small></td><td><span className={`status-pill status-${control.assessment_status.toLowerCase().replaceAll(' ', '-')}`}>{control.assessment_status}</span><small>Review: {control.review_status || 'Not Submitted'}</small></td><td>{control.rating ? <span className={`rating rating-${control.rating.toLowerCase().replaceAll(' ', '-')}`}>{control.rating}</span> : <span className="muted">—</span>}</td><td>{canManageControls ? <RowActions canEdit onEdit={() => editControl(control)} canDelete={isAdmin} onDelete={() => removeControl(control)} /> : <span className="muted">View only</span>}</td></tr>)}{!shownControls.length && <EmptyRow colSpan="7" hasItems={controls.length > 0} message="No controls match your filters" detail="Adjust your search or add a control." action={canAudit ? 'Add control' : ''} onAction={createControl} />}</tbody></table></div></section>
          {error && !controlModal && <p className="form-error" role="alert">{error}</p>}<footer>Assessment ratings should be supported by documented evidence and reviewed by the control owner.</footer>
        </> : page === 'Audit findings' ? <FindingsPage findings={findings} controls={controls} risks={risks} canWrite={canAudit || user.role === 'Control Owner'} canAssignReview={canAudit} reviewers={reviewers} canDelete={isAdmin} onChanged={refreshPhase4} /> : page === 'Evidence' ? <EvidencePage evidence={evidence} controls={controls} findings={findings} canWrite={canManageControls} canDelete={isAdmin} onChanged={refreshPhase4} /> : page === 'Reports' ? <ReportsPage /> : page === 'Users' && isAdmin ? <UsersPage currentUser={user} /> : page === 'Settings' && isAdmin ? <SettingsPage /> : page === 'Audit Logs' && canAudit ? <AuditLogsPage /> : <div className="coming-panel"><h2>{page}</h2><p>Your current role does not have access to this workspace area.</p><button className="outline-button" onClick={() => setPage('Dashboard')}>Go to Dashboard</button></div>}
      </section>
    </main>

    {riskModal && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setRiskModal(false) }}><form className="risk-modal" onSubmit={saveRisk}><ModalHeader title={editingRisk ? 'Edit risk' : 'Add a risk'} subtitle="Assess inherent exposure and treatment." onClose={() => setRiskModal(false)} /><label>Risk title<input required minLength="3" maxLength="200" value={riskForm.title} onChange={event => setRiskForm({ ...riskForm, title: event.target.value })} placeholder="e.g. Unauthorised access to systems" /></label><label>Description<textarea rows="2" value={riskForm.description} onChange={event => setRiskForm({ ...riskForm, description: event.target.value })} /></label><div className="form-grid"><label>Category<select value={riskForm.category} onChange={event => setRiskForm({ ...riskForm, category: event.target.value })}>{riskCategories.map(value => <option key={value}>{value}</option>)}</select></label><label>Risk owner<input value={riskForm.owner} onChange={event => setRiskForm({ ...riskForm, owner: event.target.value })} /></label><label>Likelihood (1–5)<select value={riskForm.likelihood} onChange={event => setRiskForm({ ...riskForm, likelihood: event.target.value })}>{[1, 2, 3, 4, 5].map(value => <option key={value}>{value}</option>)}</select></label><label>Impact (1–5)<select value={riskForm.impact} onChange={event => setRiskForm({ ...riskForm, impact: event.target.value })}>{[1, 2, 3, 4, 5].map(value => <option key={value}>{value}</option>)}</select></label><label>Treatment<select value={riskForm.treatment} onChange={event => setRiskForm({ ...riskForm, treatment: event.target.value })}>{['Mitigate', 'Accept', 'Transfer', 'Avoid'].map(value => <option key={value}>{value}</option>)}</select></label><label>Status<select value={riskForm.status} onChange={event => setRiskForm({ ...riskForm, status: event.target.value })}>{['Open', 'In Progress', 'Closed'].map(value => <option key={value}>{value}</option>)}</select></label></div><div className="score-preview"><span>Inherent risk score</span><strong>{riskForm.likelihood * riskForm.impact}/25 · {scoreRating(riskForm.likelihood * riskForm.impact)}</strong></div><label>Treatment plan<textarea rows="3" value={riskForm.treatment_plan} onChange={event => setRiskForm({ ...riskForm, treatment_plan: event.target.value })} /></label>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setRiskModal(false)}>Cancel</button><button className="primary-button" disabled={saving}><Save size={15} />{saving ? 'Saving…' : 'Save risk'}</button></div></form></div>}

    {controlModal && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setControlModal(false) }}><form className="risk-modal control-modal" onSubmit={saveControl}><ModalHeader title={editingControl ? 'Edit control' : 'Add a control'} subtitle="Define the control and record its latest assessment." onClose={() => setControlModal(false)} /><div className="form-grid"><label>Control reference<input required minLength="3" maxLength="20" pattern="[A-Z]{2,5}-[0-9]{3,}" title="Use a format such as AC-003" value={controlForm.reference} onChange={event => updateControlField('reference', event.target.value.toUpperCase())} placeholder="e.g. AC-003" /></label><label>Control owner<input maxLength="120" value={controlForm.owner} onChange={event => updateControlField('owner', event.target.value)} placeholder="Name or role" /></label><label>Assessment due date<input type="date" value={controlForm.due_date || ''} onChange={event => updateControlField('due_date', event.target.value)} /></label></div>{canAudit && <div className="form-grid"><label>Assigned reviewer<select value={controlForm.reviewer_email || ''} onChange={event => updateControlField('reviewer_email', event.target.value)}><option value="">Select reviewer</option>{reviewers.map(reviewer => <option key={reviewer.email} value={reviewer.email}>{reviewer.full_name} - {reviewer.role}</option>)}</select></label><label>Review status<input readOnly value={controlForm.review_status || 'Not Submitted'} /></label></div>}{!canAudit && controlForm.reviewer_email && <p className="muted">Reviewer: {reviewers.find(item => item.email === controlForm.reviewer_email)?.full_name || controlForm.reviewer_email} - {controlForm.review_status}</p>}<label>Control name<input required minLength="3" maxLength="200" value={controlForm.title} onChange={event => updateControlField('title', event.target.value)} placeholder="e.g. Quarterly access recertification" /></label><div className="form-grid"><label>Classification<select value={controlForm.classification} onChange={event => updateControlField('classification', event.target.value)}>{classifications.map(value => <option key={value}>{value}</option>)}</select></label><label>Control type<select value={controlForm.control_type} onChange={event => updateControlField('control_type', event.target.value)}>{types.map(value => <option key={value}>{value}</option>)}</select></label><label>Frequency<select value={controlForm.frequency} onChange={event => updateControlField('frequency', event.target.value)}>{frequencies.map(value => <option key={value}>{value}</option>)}</select></label><label>Assessment status<select value={controlForm.assessment_status} onChange={event => updateControlField('assessment_status', event.target.value)}>{assessmentStatuses.map(value => <option key={value}>{value}</option>)}</select></label></div><label>Control description<textarea rows="3" value={controlForm.description} onChange={event => updateControlField('description', event.target.value)} placeholder="Describe how the control operates." /></label><label>Control objective<textarea rows="2" value={controlForm.objective} onChange={event => updateControlField('objective', event.target.value)} placeholder="What should this control achieve?" /></label><label>Evidence requirements<textarea rows="2" value={controlForm.evidence_description} onChange={event => updateControlField('evidence_description', event.target.value)} placeholder="Describe the evidence needed to assess this control." /></label>{controlForm.assessment_status === 'Assessed' && <label>Effectiveness rating<select required value={controlForm.rating} onChange={event => updateControlField('rating', event.target.value)}><option value="">Select a rating</option>{ratings.map(value => <option key={value}>{value}</option>)}</select></label>}<label>Assessment notes<textarea rows="3" value={controlForm.assessment_notes} onChange={event => updateControlField('assessment_notes', event.target.value)} placeholder="Record scope, work performed, exceptions, and follow-up." /></label>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setControlModal(false)}>Cancel</button><button className="primary-button" disabled={saving}><Save size={15} />{saving ? 'Saving…' : editingControl ? 'Save changes' : 'Create control'}</button></div></form></div>}
  </div>
}

function SearchBox({ value, onChange, placeholder }) { return <div className="search-field"><Search size={16} /><input aria-label={placeholder} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} /></div> }
function RowActions({ onEdit, onDelete, canEdit = true, canDelete = true }) { return <div className="row-actions">{canEdit && <button type="button" onClick={onEdit} title="Edit" aria-label="Edit record"><Pencil size={15} /></button>}{canDelete && <button type="button" onClick={onDelete} title="Delete" aria-label="Delete record"><Trash2 size={15} /></button>}</div> }
function EmptyRow({ colSpan, hasItems, message, detail, action, onAction }) { return <tr><td colSpan={colSpan}><div className="table-empty"><strong>{hasItems ? 'No matching records' : message}</strong><p>{detail}</p>{action && <button className="primary-button" onClick={onAction}><Plus size={15} /> {action}</button>}</div></td></tr> }
function ModalHeader({ title, subtitle, onClose }) { return <div className="modal-heading"><div><h2>{title}</h2><p className="muted">{subtitle}</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog"><X /></button></div> }

function DashboardPage({ risks, filteredControls, controlOwners, dashboardClass, setDashboardClass, dashboardOwner, setDashboardOwner, dashboardStatus, setDashboardStatus, health, effectiveCount, ineffectiveCount, assessedCount, inProgressCount, openRiskCount, onNavigate }) {
  const countStatus = status => filteredControls.filter(control => control.assessment_status === status).length
  const countType = type => filteredControls.filter(control => control.control_type === type).length
  const classes = classifications.map(name => ({ name, count: filteredControls.filter(control => control.classification === name).length }))
  const maxClassCount = Math.max(1, ...classes.map(item => item.count))
  const riskGroups = ['Critical', 'High', 'Medium', 'Low'].map(name => ({ name, count: risks.filter(risk => risk.inherent_rating === name).length }))
  const maxRiskCount = Math.max(1, ...riskGroups.map(item => item.count))
  const cards = [
    ['Control inventory', filteredControls.length, 'Controls in current view', 'blue'],
    ['Assessed controls', filteredControls.filter(control => control.assessment_status === 'Assessed').length, 'Assessment completed', 'green'],
    ['Effective controls', filteredControls.filter(control => control.rating === 'Effective').length, 'Rated effective', 'blue'],
    ['Ineffective controls', filteredControls.filter(control => control.rating === 'Ineffective').length, 'Require follow-up', 'red'],
    ['Open risks', openRiskCount, 'Not closed', 'orange'],
    ['Not assessed', countStatus('Not Assessed'), 'Awaiting assessment', 'orange'],
    ['In progress', countStatus('In Progress'), 'Assessment underway', 'blue'],
    ['Preventive controls', countType('Preventive'), 'Control type', 'green'],
    ['Detective controls', countType('Detective'), 'Control type', 'orange'],
    ['Corrective controls', countType('Corrective'), 'Control type', 'purple'],
  ]
  return <div className="dashboard-page">
    <div className="dashboard-heading"><div><div className="eyebrow">GOVERNANCE · RISK · COMPLIANCE</div><h1>Control Center</h1><p className="muted">Home dashboard · Executive overview</p></div><div className="dashboard-shortcuts"><button className="outline-button" onClick={() => onNavigate('Risk register')}><ShieldAlert size={14} /> Open risks</button><button className="outline-button" onClick={() => onNavigate('ITGC controls')}><ClipboardCheck size={14} /> Control inventory</button><button className="outline-button" onClick={() => onNavigate('Reports')}><Activity size={14} /> Reports</button></div></div>
    <section className="dashboard-filter-panel"><div className="dashboard-section-title"><h2><span className="filter-symbol">▽</span> Filters</h2><button className="text-button" onClick={() => { setDashboardClass('All'); setDashboardOwner('All'); setDashboardStatus('All') }}>Reset filters</button></div><div className="dashboard-filter-grid"><label>Control classification<select value={dashboardClass} onChange={event => setDashboardClass(event.target.value)}><option>All</option>{classifications.map(value => <option key={value}>{value}</option>)}</select></label><label>Control owner<select value={dashboardOwner} onChange={event => setDashboardOwner(event.target.value)}><option>All</option>{controlOwners.map(value => <option key={value}>{value}</option>)}</select></label><label>Assessment status<select value={dashboardStatus} onChange={event => setDashboardStatus(event.target.value)}><option>All</option>{assessmentStatuses.map(value => <option key={value}>{value}</option>)}</select></label></div></section>
    <div className="dashboard-metric-grid">{cards.map(([label, value, note, tone]) => <article className="dashboard-metric" key={label}><div className="dashboard-metric-top"><span>{label}</span><span className={`dashboard-metric-icon tone-${tone}`}>{label === 'Open risks' ? <AlertTriangle size={16} /> : <ShieldCheck size={16} />}</span></div><strong className="dashboard-metric-value">{value}</strong><span className="dashboard-metric-note">{note}</span></article>)}</div>
    <div className="dashboard-chart-grid"><section className="dashboard-chart panel"><div className="dashboard-chart-heading"><div><h2>Control inventory by classification</h2><p>Controls in the current filter view</p></div><span className="chart-total">{filteredControls.length} controls</span></div><div className="classification-bars">{classes.map(item => <div className="classification-row" key={item.name}><span>{item.name}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${(item.count / maxClassCount) * 100}%` }} /></div><strong>{item.count}</strong></div>)}</div><div className="chart-legend"><span><i className="legend-dot legend-blue" />Control count</span><span>Source: control inventory</span></div></section>
      <section className="dashboard-chart panel"><div className="dashboard-chart-heading"><div><h2>Risk exposure by rating</h2><p>Current inherent risk rating distribution</p></div><button className="text-button" onClick={() => onNavigate('Risk register')}>View register →</button></div><div className="risk-bars">{riskGroups.map(item => <div className="risk-bar-column" key={item.name}><strong>{item.count}</strong><div className={`risk-bar risk-bar-${item.name.toLowerCase()}`} style={{ height: `${Math.max(item.count ? 14 : 3, (item.count / maxRiskCount) * 118)}px` }} /><span>{item.name}</span></div>)}</div><div className="chart-legend"><span><i className="legend-dot legend-red" />Risks</span><span>{risks.length} total risks</span></div></section></div>
    <div className="dashboard-footnote"><span><Check size={14} /> Live inventory data</span><span>Organisation health: {health}{assessedCount ? ` · ${effectiveCount} effective / ${assessedCount} assessed` : ' · no completed assessments yet'}</span><span>Items marked ineffective: {ineffectiveCount} · Assessments in progress: {inProgressCount}</span></div>
  </div>
}

function DashboardReference({ risks, controls, findings, filteredControls, controlOwners, dashboardPeriod, setDashboardPeriod, dashboardCategory, setDashboardCategory, dashboardOwner, setDashboardOwner, onNavigate }) {
  const today = new Date().toISOString().slice(0, 10)
  const periodStart = dashboardPeriod === 'all' ? null : Date.now() - Number(dashboardPeriod) * 86400000
  const dashboardFindings = findings.filter(item => (dashboardOwner === 'All Owners' || item.owner === dashboardOwner) && (!periodStart || !item.created_at || new Date(item.created_at).getTime() >= periodStart))
  const assessed = filteredControls.filter(control => control.assessment_status === 'Assessed')
  const effective = assessed.filter(control => control.rating === 'Effective').length
  const health = assessed.length ? `${Math.round(effective / assessed.length * 100)}%` : '—'
  const failed = assessed.filter(control => control.rating === 'Ineffective').length
  const resolved = dashboardFindings.filter(item => ['Remediated', 'Closed'].includes(item.status)).length
  const overdue = dashboardFindings.filter(item => item.due_date && item.due_date < today && !['Remediated', 'Closed'].includes(item.status)).length
  const highRiskCount = risks.filter(risk => ['High', 'Critical'].includes(risk.inherent_rating)).length
  const mediumRiskCount = risks.filter(risk => risk.inherent_rating === 'Medium').length
  const lowRiskCount = risks.filter(risk => risk.inherent_rating === 'Low').length
  const groups = classifications.map(classification => ({
    classification,
    assessed: filteredControls.filter(control => control.classification === classification && control.assessment_status === 'Assessed').length,
    inProgress: filteredControls.filter(control => control.classification === classification && control.assessment_status === 'In Progress').length,
    waiting: filteredControls.filter(control => control.classification === classification && control.assessment_status === 'Not Assessed').length,
  }))
  const maxGroup = Math.max(1, ...groups.map(group => group.assessed + group.inProgress + group.waiting))
  const riskGroups = riskCategories.map(category => ({
    category,
    high: risks.filter(risk => risk.category === category && ['High', 'Critical'].includes(risk.inherent_rating)).length,
    medium: risks.filter(risk => risk.category === category && risk.inherent_rating === 'Medium').length,
    low: risks.filter(risk => risk.category === category && risk.inherent_rating === 'Low').length,
  })).filter(group => group.high + group.medium + group.low > 0)
  const maxRisk = Math.max(1, ...riskGroups.map(group => group.high + group.medium + group.low))
  const firstCards = [
    ['Organisation Health', health, 'Effective share of assessed controls', 'green', 'health'],
    ['Active Controls', filteredControls.length, 'Controls in current view', 'green', 'shield'],
    ['Failed Controls', failed, 'Rated ineffective', 'red', 'alert'],
    ['Resolved Issues', resolved, 'Remediated or closed', 'blue', 'check'],
    ['SLA Breached', overdue, 'Open findings past due', 'orange', 'clock'],
  ]
  const secondCards = [
    ['High Risk Deviations', highRiskCount, 'High or critical risks', 'red', 'alert'],
    ['Medium Risk Deviations', mediumRiskCount, 'Medium inherent rating', 'orange', 'shield'],
    ['Low Risk Deviations', lowRiskCount, 'Low inherent rating', 'green', 'shield'],
    ['Avg Resolution Time', '—', 'Resolution history unavailable', 'blue', 'clock'],
    ['Escalation Rate', '—', 'Escalation data unavailable', 'purple', 'arrow'],
    ['Overdue Issues', overdue, 'Open findings past due', 'red', 'clock'],
  ]
  const metricIcon = icon => icon === 'health' ? <Activity size={15} /> : icon === 'alert' ? <AlertTriangle size={15} /> : icon === 'check' ? <Check size={15} /> : icon === 'clock' ? <Clock3 size={15} /> : icon === 'arrow' ? <ArrowUp size={15} /> : <ShieldCheck size={15} />
  const clearFilters = () => { setDashboardPeriod('30'); setDashboardCategory('All Categories'); setDashboardOwner('All Owners') }
  const categoryLabel = category => category.replace(' Management', '').replace('Data Protection', 'Data').replace('Infrastructure', 'Infra').replace('Third-Party', 'Third party')
  return <div className="dashboard-page">
    <div className="dashboard-heading"><div><h1>Control Center</h1><p className="muted">Home Dashboard · Executive Overview</p></div><div className="dashboard-shortcuts"><button className="outline-button" onClick={() => onNavigate('My Tasks')}><AlertTriangle size={13} /> Open Tasks</button><button className="outline-button" onClick={() => onNavigate('ITGC controls')}><ClipboardCheck size={13} /> Pending Reviews</button><button className="outline-button" onClick={() => onNavigate('Reports')}><Activity size={13} /> Reports</button></div></div>
    <section className="dashboard-filter-panel"><div className="dashboard-section-title"><h2><Filter size={15} /> Filters</h2><button className="text-button" onClick={clearFilters}>Reset filters</button></div><div className="dashboard-filter-grid"><label>Time Period<select value={dashboardPeriod} onChange={event => setDashboardPeriod(event.target.value)}><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option><option value="all">All time</option></select></label><label>Risk Category<select value={dashboardCategory} onChange={event => setDashboardCategory(event.target.value)}><option>All Categories</option>{riskCategories.map(value => <option key={value}>{value}</option>)}</select></label><label>Process Owner<select value={dashboardOwner} onChange={event => setDashboardOwner(event.target.value)}><option>All Owners</option>{controlOwners.map(value => <option key={value}>{value}</option>)}</select></label></div></section>
    <div className="dashboard-metric-grid dashboard-metric-primary">{firstCards.map(([label, value, note, tone, icon]) => <article className="dashboard-metric" key={label}><div className="dashboard-metric-top"><span>{label}</span><span className={`dashboard-metric-icon tone-${tone}`}>{metricIcon(icon)}</span></div><strong className="dashboard-metric-value">{value}</strong><span className="dashboard-metric-note">{note}</span></article>)}</div>
    <div className="dashboard-metric-grid dashboard-metric-secondary">{secondCards.map(([label, value, note, tone, icon]) => <article className="dashboard-metric" key={label}><div className="dashboard-metric-top"><span>{label}</span><span className={`dashboard-metric-icon tone-${tone}`}>{metricIcon(icon)}</span></div><strong className="dashboard-metric-value">{value}</strong><span className="dashboard-metric-note">{note}</span></article>)}</div>
    <div className="dashboard-chart-grid"><section className="dashboard-chart panel"><div className="dashboard-chart-heading"><div><h2>Control Health by Classification</h2><p>Current control assessment status</p></div><span className="chart-trend"><Activity size={12} /> Current</span></div><div className="control-status-chart">{groups.map(group => { const total = group.assessed + group.inProgress + group.waiting; return <div className="control-status-row" key={group.classification}><span>{group.classification}</span><div className="control-status-track" title={`${total} controls`}><i className="segment-assessed" style={{ width: `${group.assessed / maxGroup * 100}%` }} /><i className="segment-progress" style={{ width: `${group.inProgress / maxGroup * 100}%` }} /><i className="segment-not-assessed" style={{ width: `${group.waiting / maxGroup * 100}%` }} /></div><strong>{total}</strong></div> })}</div><div className="chart-legend"><span><i className="legend-dot legend-green" />Assessed</span><span><i className="legend-dot legend-blue" />In progress</span><span><i className="legend-dot legend-orange" />Not assessed</span><span>{filteredControls.length} controls</span></div></section>
      <section className="dashboard-chart panel"><div className="dashboard-chart-heading"><div><h2>Risk Heatmap by Category</h2><p>Risk distribution across control areas</p></div><button className="text-button" onClick={() => onNavigate('Risk register')}>View register →</button></div>{riskGroups.length ? <div className="risk-heatmap">{riskGroups.map(group => { const total = group.high + group.medium + group.low; return <div className="risk-heatmap-group" key={group.category}><strong>{total}</strong><div className="risk-heatmap-bars"><i className="heat-high" style={{ height: `${Math.max(7, group.high / maxRisk * 115)}px` }} /><i className="heat-medium" style={{ height: `${Math.max(7, group.medium / maxRisk * 115)}px` }} /><i className="heat-low" style={{ height: `${Math.max(7, group.low / maxRisk * 115)}px` }} /></div><span>{categoryLabel(group.category)}</span></div> })}</div> : <div className="risk-chart-empty">No risks match the current filters.</div>}<div className="chart-legend"><span><i className="legend-dot legend-red" />High / critical</span><span><i className="legend-dot legend-yellow" />Medium</span><span><i className="legend-dot legend-green" />Low</span><span>{risks.length} risks</span></div></section></div>
  </div>
}
