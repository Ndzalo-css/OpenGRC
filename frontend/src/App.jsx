import { useEffect, useMemo, useState } from 'react'
import {
  Activity, AlertTriangle, ArrowUp, Bell, Check, ClipboardCheck, Clock3, FileClock, FileText, Filter,
  Home, LayoutDashboard, ListTodo, LockKeyhole, Pencil, Plus, RefreshCw, Save, Search, Settings, ShieldAlert,
  ShieldCheck, Trash2, Users, X,
} from 'lucide-react'
import { EvidencePage, FindingsPage, ReportsPage } from './Phase4'
import { apiFetch, setCsrfToken } from './api'
import { AccessGrantsPage, AuditLogsPage, AuthPage, DepartmentsPage, OrganizationPage, SettingsPage, UsersPage } from './AuthPages'
import { WorkflowPage } from './Workflow'
import { UserPicker } from './UserPicker'
import { useConfirmDialog } from './ConfirmDialog'
import { NotificationBell } from './NotificationBell'
import khulaLogo from './assets/khula-control-point-logo.png'

const nav = [['Dashboard', LayoutDashboard], ['My Tasks', ListTodo], ['Risk register', ShieldAlert], ['ITGC controls', ClipboardCheck], ['Audit findings', AlertTriangle], ['Evidence', FileText], ['Reports', Activity], ['Audit Logs', FileClock], ['Departments', Users], ['Organisation', Settings], ['Access grants', LockKeyhole], ['Users', Users], ['Settings', Settings]]
const riskCategories = ['Access Management', 'Data Protection', 'Infrastructure', 'Third-Party', 'Operations', 'Governance', 'Other']
const riskBands = ['Very low', 'Low', 'Medium', 'High', 'Very high']
const classifications = ['Access Management', 'Change Management', 'IT Operations', 'Backup & Recovery', 'Security Operations']
const frequencies = ['Daily', 'Weekly', 'Monthly', 'Quarterly', 'Annual']
const types = ['Preventive', 'Detective', 'Corrective']
const assessmentStatuses = ['Not Assessed', 'In Progress', 'Assessed']
const ratings = ['Effective', 'Partially Effective', 'Ineffective']
const blankRisk = { title: '', description: '', category: riskCategories[0], likelihood: 3, impact: 3, owner: '', owner_user_id: '', department_id: '', treatment: 'Mitigate', treatment_plan: '', implementation_date: '', status: 'Open', residual_likelihood: '', residual_impact: '', reassessment_date: '', acceptance_status: 'Not Required', acceptance_reviewer_email: '', acceptance_notes: '', milestones: [] }
const blankControl = { reference: '', title: '', description: '', objective: '', owner: '', owner_user_id: '', performer_user_ids: [], department_id: '', classification: classifications[0], control_type: 'Preventive', frequency: 'Quarterly', assessment_status: 'Not Assessed', rating: '', due_date: '', review_status: 'Not Submitted', reviewer_email: '', review_notes: '', evidence_description: '', assessment_notes: '' }
const scoreRating = score => score >= 20 ? 'Very high' : score >= 15 ? 'High' : score >= 10 ? 'Medium' : score >= 5 ? 'Low' : 'Very low'
const apiError = async response => {
  try {
    const data = await response.json()
    return typeof data.detail === 'string' ? data.detail : 'Please check the required fields.'
  } catch { return 'The request could not be completed.' }
}

export default function App() {
  const confirmDialog = useConfirmDialog()
  const [risks, setRisks] = useState([])
  const [controls, setControls] = useState([])
  const [findings, setFindings] = useState([])
  const [evidence, setEvidence] = useState([])
  const [tasks, setTasks] = useState([])
  const [reviewers, setReviewers] = useState([])
  const [findingAssignees, setFindingAssignees] = useState([])
  const [riskOwners, setRiskOwners] = useState([])
  const [departments, setDepartments] = useState([])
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
  const [riskBandFilter, setRiskBandFilter] = useState('All')
  const [riskMatrixCell, setRiskMatrixCell] = useState(null)
  const [controlFilter, setControlFilter] = useState('All')
  const [registerDepartmentId, setRegisterDepartmentId] = useState('All')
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
  function openNotification(task) {
    const destination = task.entity === 'control' ? 'ITGC controls' : task.entity === 'risk' ? 'Risk register' : 'Audit findings'
    if (task.department_id) setRegisterDepartmentId(String(task.department_id))
    setQuery(task.record_title || task.reference || '')
    setFilter('All'); setControlFilter('All'); setRiskBandFilter('All'); setRiskMatrixCell(null)
    setPage(destination)
  }
  async function loadReviewers() {
    try { const response = await apiFetch('/api/reviewers'); if (response.ok) setReviewers(await response.json()) }
    catch { setReviewers([]) }
  }
  async function loadFindingAssignees() {
    try { const response = await apiFetch('/api/finding-assignees'); if (response.ok) setFindingAssignees(await response.json()) }
    catch { setFindingAssignees([]) }
  }
  async function loadRiskOwners() {
    try { const response = await apiFetch('/api/risk-owners'); if (response.ok) setRiskOwners(await response.json()) }
    catch { setRiskOwners([]) }
  }
  async function loadDepartments() {
    try { const response = await apiFetch('/api/departments'); if (response.ok) setDepartments(await response.json()) }
    catch { setDepartments([]) }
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
    loadRisks(); loadControls(); loadPhase4(); loadTasks(); loadDepartments()
    loadReviewers()
    loadFindingAssignees()
    loadRiskOwners()
    const timer = window.setInterval(loadTasks, 60000)
    return () => window.clearInterval(timer)
  }, [user])
  useEffect(() => {
    if (user && ['Risk register', 'ITGC controls'].includes(page)) loadRiskOwners()
  }, [user, page])

  const registerRisks = useMemo(() => risks.filter(item => registerDepartmentId === 'All' || String(item.department_id) === registerDepartmentId), [risks, registerDepartmentId])
  const registerControls = useMemo(() => controls.filter(item => registerDepartmentId === 'All' || String(item.department_id) === registerDepartmentId), [controls, registerDepartmentId])
  const registerFindings = useMemo(() => findings.filter(item => registerDepartmentId === 'All' || String(item.department_id) === registerDepartmentId), [findings, registerDepartmentId])
  const registerEvidence = useMemo(() => evidence.filter(item => registerDepartmentId === 'All' || String(item.department_id) === registerDepartmentId), [evidence, registerDepartmentId])
  const shownRisks = useMemo(() => registerRisks.filter(risk => (filter === 'All' || risk.status === filter) && (riskBandFilter === 'All' || risk.inherent_rating === riskBandFilter) && (!riskMatrixCell || (risk.likelihood === riskMatrixCell.likelihood && risk.impact === riskMatrixCell.impact)) && [risk.title, risk.owner, risk.category].join(' ').toLowerCase().includes(query.toLowerCase())), [registerRisks, filter, riskBandFilter, riskMatrixCell, query])
  const shownControls = useMemo(() => registerControls.filter(control => (controlFilter === 'All' || control.assessment_status === controlFilter) && [control.reference, control.title, control.owner, control.classification, ...(control.performer_names || [])].join(' ').toLowerCase().includes(query.toLowerCase())), [registerControls, controlFilter, query])

  function createRisk() { setEditingRisk(null); setRiskForm({ ...blankRisk, department_id: registerDepartmentId !== 'All' ? registerDepartmentId : departments.length === 1 ? String(departments[0].id) : '' }); setError(''); setRiskModal(true) }
  function editRisk(risk) { setEditingRisk(risk.id); setRiskForm({ ...risk, department_id: risk.department_id ? String(risk.department_id) : '', owner_user_id: risk.owner_user_id || riskOwners.find(person => person.full_name === risk.owner)?.id || '' }); setError(''); setRiskModal(true) }
  async function saveRisk(event) {
    event.preventDefault(); setError('')
    if (!riskForm.owner_user_id) { setError('Choose an active user from the risk owner search results.'); return }
    if (editingRisk && !canCreateRisks && hasResponsibility('Risk Owner') && riskForm.treatment === 'Mitigate' && (!riskForm.treatment_plan?.trim() || !riskForm.implementation_date)) { setError('Add the mitigation plan and target implementation date before saving this assigned risk.'); return }
    if (riskForm.treatment === 'Accept' && !riskForm.acceptance_reviewer_email) { setError('Choose an acceptance reviewer from the search results.'); return }
    if ((riskForm.milestones || []).some(milestone => !milestone.owner_user_id)) { setError('Choose an owner for each treatment milestone.'); return }
    setSaving(true)
    try {
      const response = await apiFetch(editingRisk ? `/api/risks/${editingRisk}` : '/api/risks', { method: editingRisk ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...riskForm, department_id: riskForm.department_id ? Number(riskForm.department_id) : null, owner_user_id: riskForm.owner_user_id ? Number(riskForm.owner_user_id) : null, likelihood: +riskForm.likelihood, impact: +riskForm.impact, residual_likelihood: riskForm.residual_likelihood === '' ? null : Number(riskForm.residual_likelihood), residual_impact: riskForm.residual_impact === '' ? null : Number(riskForm.residual_impact), implementation_date: riskForm.implementation_date || null, reassessment_date: riskForm.reassessment_date || null, milestones: (riskForm.milestones || []).map(milestone => ({ ...milestone, owner_user_id: milestone.owner_user_id ? Number(milestone.owner_user_id) : null, due_date: milestone.due_date || null })) }) })
      if (!response.ok) throw Error(await apiError(response))
      setRiskModal(false); await Promise.all([loadRisks(), loadTasks()])
    } catch (requestError) { setError(requestError.message) } finally { setSaving(false) }
  }
  async function removeRisk(risk) {
    if (!await confirmDialog({ title: 'Delete this risk?', message: `Delete risk: ${risk.title}? This action cannot be undone.`, confirmLabel: 'Delete risk' })) return
    const response = await apiFetch(`/api/risks/${risk.id}`, { method: 'DELETE' })
    if (response.ok) loadRisks(); else setError('Could not delete this risk.')
  }

  function createControl() { setEditingControl(null); setControlForm({ ...blankControl, department_id: registerDepartmentId !== 'All' ? registerDepartmentId : departments.length === 1 ? String(departments[0].id) : '' }); setError(''); setControlModal(true) }
  function editControl(control) { setEditingControl(control.id); setControlForm({ ...control, department_id: control.department_id ? String(control.department_id) : '', owner_user_id: control.owner_user_id ? String(control.owner_user_id) : '', performer_user_ids: control.performer_user_ids || [], rating: control.rating || '' }); setError(''); setControlModal(true) }
  function updateControlField(key, value) {
    setControlForm(current => ({ ...current, [key]: value, ...(key === 'assessment_status' && value !== 'Assessed' ? { rating: '' } : {}), ...(key === 'department_id' ? { owner_user_id: '', performer_user_ids: [] } : {}) }))
  }
  async function saveControl(event) {
    event.preventDefault(); setError('')
    if (!controlForm.owner_user_id) { setError('Choose a Control Owner from the search results.'); return }
    setSaving(true)
    const payload = { ...controlForm, department_id: controlForm.department_id ? Number(controlForm.department_id) : null, owner_user_id: controlForm.owner_user_id ? Number(controlForm.owner_user_id) : null, performer_user_ids: (controlForm.performer_user_ids || []).map(Number), rating: controlForm.assessment_status === 'Assessed' ? (controlForm.rating || null) : null }
    try {
      const response = await apiFetch(editingControl ? `/api/controls/${editingControl}` : '/api/controls', { method: editingControl ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!response.ok) throw Error(await apiError(response))
      setControlModal(false); await Promise.all([loadControls(), loadTasks()])
    } catch (requestError) { setError(requestError.message) } finally { setSaving(false) }
  }
  async function removeControl(control) {
    if (!await confirmDialog({ title: 'Delete this control?', message: `Delete control ${control.reference}: ${control.title}? This action cannot be undone.`, confirmLabel: 'Delete control' })) return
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
  const departmentRisks = risks.filter(risk => registerDepartmentId === 'All' || String(risk.department_id) === registerDepartmentId)
  const departmentControls = controls.filter(control => registerDepartmentId === 'All' || String(control.department_id) === registerDepartmentId)
  const departmentFindings = findings.filter(finding => registerDepartmentId === 'All' || String(finding.department_id) === registerDepartmentId)
  const scopedAssessedCount = departmentControls.filter(control => control.assessment_status === 'Assessed').length
  const scopedEffectiveCount = departmentControls.filter(control => control.rating === 'Effective').length
  const dashboardControls = departmentControls.filter(control => (dashboardOwner === 'All Owners' || control.owner === dashboardOwner) && withinPeriod(control) && (!query || [control.reference, control.title, control.owner, control.classification].join(' ').toLowerCase().includes(query.toLowerCase())))
  const dashboardRisks = departmentRisks.filter(risk => (dashboardCategory === 'All Categories' || risk.category === dashboardCategory) && (dashboardOwner === 'All Owners' || risk.owner === dashboardOwner) && withinPeriod(risk) && (!query || [risk.title, risk.owner, risk.category].join(' ').toLowerCase().includes(query.toLowerCase())))
  const openRiskCount = departmentRisks.filter(risk => risk.status !== 'Closed').length
  const ineffectiveCount = departmentControls.filter(control => control.rating === 'Ineffective').length
  const health = scopedAssessedCount ? `${Math.round((scopedEffectiveCount / scopedAssessedCount) * 100)}%` : '—'
  const userRoles = user?.roles?.length ? user.roles : [user?.role]
  const userResponsibilities = user?.responsibilities || []
  const profileDepartment = user?.departments?.map(department => department.name).filter(Boolean).join(', ') || user?.department || 'Department not set'
  const hasRole = role => userRoles.includes(role)
  const hasAnyRole = roles => roles.some(role => userRoles.includes(role))
  const hasResponsibility = responsibility => userResponsibilities.includes(responsibility)
  const canAssignAcrossDepartments = hasAnyRole(['Super Administrator', 'GRC Manager', 'Auditor'])
  const selectedRiskDepartmentId = Number(riskForm.department_id)
  const eligibleRiskOwners = riskOwners.filter(person => canAssignAcrossDepartments || !selectedRiskDepartmentId || person.department_ids?.includes(selectedRiskDepartmentId))
  const selectedControlDepartmentId = Number(controlForm.department_id)
  const eligibleControlOwners = riskOwners.filter(person => person.responsibilities?.includes('Control Owner') && (canAssignAcrossDepartments || !selectedControlDepartmentId || person.department_ids?.includes(selectedControlDepartmentId)))
  const eligibleControlPerformers = riskOwners.filter(person => person.responsibilities?.includes('Control Performer') && (canAssignAcrossDepartments || !selectedControlDepartmentId || person.department_ids?.includes(selectedControlDepartmentId)))
  const isAdmin = hasRole('Super Administrator')
  const canManageUsers = hasAnyRole(['Super Administrator', 'GRC Manager'])
  const canReview = hasAnyRole(['Super Administrator', 'GRC Manager', 'Department Manager', 'GRC Officer', 'Auditor'])
  const canAudit = hasAnyRole(['Super Administrator', 'GRC Manager', 'Department Manager', 'Auditor'])
  const canCreateRisks = hasAnyRole(['Super Administrator', 'GRC Manager', 'Department Manager', 'GRC Officer'])
  const canManageRisks = canCreateRisks || hasResponsibility('Risk Owner')
  const canManageControlAssignments = hasAnyRole(['Super Administrator', 'GRC Manager', 'Department Manager', 'GRC Officer', 'Auditor'])
  const canManageControls = canManageControlAssignments || hasResponsibility('Control Owner') || hasResponsibility('Control Performer')
  const canManageFindings = hasAnyRole(['Super Administrator', 'GRC Manager', 'Department Manager', 'Auditor'])
  const canDeleteRecords = hasAnyRole(['Super Administrator', 'GRC Manager'])
  const isAssignedOwner = hasResponsibility('Control Owner') || hasResponsibility('Remediation Owner')
  const canReadAuditLog = hasAnyRole(['Super Administrator', 'GRC Manager', 'Department Manager', 'GRC Officer', 'Auditor'])
  const navByRole = {
    'GRC Officer': ['Dashboard', 'My Tasks', 'Risk register', 'ITGC controls', 'Audit findings', 'Evidence', 'Reports', 'Audit Logs'],
    'Department Manager': ['Dashboard', 'My Tasks', 'Risk register', 'ITGC controls', 'Audit findings', 'Evidence', 'Reports', 'Departments'],
    Auditor: ['Dashboard', 'My Tasks', 'Risk register', 'ITGC controls', 'Audit findings', 'Evidence', 'Reports', 'Audit Logs'],
    'Contributor / Owner': ['Dashboard', 'My Tasks', 'Risk register', 'ITGC controls', 'Audit findings', 'Evidence', 'Reports'],
    Viewer: ['Dashboard', 'Reports'],
  }
  const visibleNav = nav.filter(([name]) => {
    if (name === 'Users') return canManageUsers
    if (name === 'Settings') return isAdmin
    if (name === 'Departments') return hasAnyRole(['Super Administrator', 'GRC Manager', 'Department Manager'])
    if (name === 'Organisation' || name === 'Access grants') return canManageUsers
    if (name === 'Audit Logs') return canReadAuditLog
    if (hasAnyRole(['Super Administrator', 'GRC Manager'])) return true
    return userRoles.some(role => (navByRole[role] || []).includes(name))
  })
  async function signOut() {
    try { await apiFetch('/api/auth/logout', { method: 'POST' }) } finally { setCsrfToken(''); setUser(null) }
  }

  if (!authReady) return <main className="auth-screen"><section className="auth-card auth-loading"><img src={khulaLogo} alt="Khula Control Point" /><p>Loading your secure workspace…</p></section></main>
  if (!user) return <AuthPage status={authStatus} onSignedIn={setUser} />

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="sidebar-logo"><img src={khulaLogo} alt="Khula Control Point" /></div>
      <button className={`sidebar-home ${page === 'Dashboard' ? 'home-current' : ''}`} onClick={() => setPage('Dashboard')}><Home size={15} />Home</button>
      <div className="workspace-label">WORKSPACE</div>
      <nav aria-label="Workspace navigation">{visibleNav.map(([name, Icon]) => { const count = name === 'My Tasks' ? tasks.length : name === 'Risk register' ? openRiskCount : name === 'ITGC controls' ? controls.length : name === 'Audit findings' ? findings.length : name === 'Evidence' ? evidence.length : null; return <button key={name} onClick={() => { setPage(name); setQuery(''); setError('') }} className={`nav-link ${page === name ? 'active' : ''}`} aria-current={page === name ? 'page' : undefined}><Icon size={17} /><span>{name}</span>{count !== null && count > 0 && <span className="nav-count">{count}</span>}</button> })}</nav>
      <div className="sidebar-bottom"><div className="sidebar-profile"><div className="avatar">{user.full_name.split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase()}</div><div><strong>{user.full_name}</strong><small>{user.job_title || 'Position not provided'}</small><small>{profileDepartment}</small></div></div><button className="signout-button" onClick={signOut}>Sign out</button><div className="version">Khula Control Point</div></div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><div className="topbar-brand"><img src={khulaLogo} alt="Khula Control Point" /></div><span className="topbar-divider" /><button className={`top-tab ${page === 'Dashboard' ? 'top-tab-active' : ''}`} onClick={() => setPage('Dashboard')}><LayoutDashboard size={14} /> CCM Dashboard</button><button className={`top-tab ${page === 'ITGC controls' ? 'top-tab-active' : ''}`} onClick={() => setPage('ITGC controls')}><ClipboardCheck size={14} /> Control Definition</button><button className={`top-tab ${page === 'My Tasks' ? 'top-tab-active' : ''}`} onClick={() => setPage('My Tasks')}><ListTodo size={14} /> My Tasks</button><button className={`top-tab ${page === 'Users' ? 'top-tab-active' : ''}`} onClick={() => canManageUsers && setPage('Users')} disabled={!canManageUsers}><Users size={14} /> Users</button><button className={`top-tab ${page === 'Settings' ? 'top-tab-active' : ''}`} onClick={() => isAdmin && setPage('Settings')} disabled={!isAdmin}><Settings size={14} /> Settings</button></div><div className="top-actions"><label className="header-search"><Search size={14} /><input aria-label="Search current register" placeholder="Search" value={query} onChange={event => setQuery(event.target.value)} /></label><NotificationBell notifications={tasks} onSelect={openNotification} onOpenTasks={() => setPage('My Tasks')} /><div className="top-avatar" title={`${user.full_name} · ${user.role}`}>{user.full_name.split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase()}</div></div></header>
      <section className="content">
        {page !== 'Dashboard' && ['Reports', 'Risk register', 'ITGC controls', 'Audit findings', 'Evidence'].includes(page) && <div className="register-department-filter"><label htmlFor="register-department">Department scope</label><select id="register-department" value={registerDepartmentId} onChange={event => { setRegisterDepartmentId(event.target.value); setRiskMatrixCell(null); setRiskBandFilter('All') }}><option value="All">All available departments</option>{departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>}
        {page === 'Dashboard' ? <DashboardReference risks={dashboardRisks} departments={departments} departmentId={registerDepartmentId} onDepartmentChange={value => { setRegisterDepartmentId(value); setRiskMatrixCell(null); setRiskBandFilter('All') }} controls={departmentControls} findings={departmentFindings} filteredControls={dashboardControls} controlOwners={controlOwners} dashboardPeriod={dashboardPeriod} setDashboardPeriod={setDashboardPeriod} dashboardCategory={dashboardCategory} setDashboardCategory={setDashboardCategory} dashboardOwner={dashboardOwner} setDashboardOwner={setDashboardOwner} health={health} onNavigate={setPage} /> : page === 'My Tasks' ? <WorkflowPage tasks={tasks} onRefresh={loadTasks} onNavigate={setPage} onSelectTask={openNotification} canReview={canReview} departments={departments} /> : page === 'Organisation' && canManageUsers ? <OrganizationPage /> : page === 'Access grants' && canManageUsers ? <AccessGrantsPage /> : page === 'Risk register' ? <>
          <div className="welcome-row"><div><div className="eyebrow">GOVERNANCE · RISK · COMPLIANCE</div><h1>Risk register</h1><p className="muted">Identify, assess and track your organisation’s risks.</p></div>{canCreateRisks && <button className="primary-button" onClick={createRisk}><Plus size={16} /> Add risk</button>}</div>
          <div className="metric-grid">{[['Total risks', registerRisks.length, 'Recorded risks'], ['Very high risks', registerRisks.filter(risk => risk.inherent_rating === 'Very high').length, 'Score 20–25'], ['High risks', registerRisks.filter(risk => risk.inherent_rating === 'High').length, 'Score 15–19'], ['Open risks', registerRisks.filter(risk => risk.status !== 'Closed').length, 'Not closed']].map(([label, value, note]) => <div className="metric-card" key={label}><div className="metric-top">{label}<ShieldAlert size={18} /></div><div className="metric-value">{value}</div><div className="metric-note">{note}</div></div>)}</div>
          <RiskMatrix risks={registerRisks} selectedCell={riskMatrixCell} onSelectCell={cell => { setRiskMatrixCell(cell); setRiskBandFilter('All') }} bandFilter={riskBandFilter} onSelectBand={band => { setRiskBandFilter(current => current === band ? 'All' : band); setRiskMatrixCell(null) }} />
          <section className="panel register-panel"><div className="panel-heading"><div><h3>All risks</h3><p className="muted">Showing {shownRisks.length} of {registerRisks.length}{riskBandFilter !== 'All' ? ` · ${riskBandFilter} severity` : ''}{riskMatrixCell ? ` · Likelihood ${riskMatrixCell.likelihood}, impact ${riskMatrixCell.impact}` : ''}</p></div><div className="risk-register-actions">{(riskBandFilter !== 'All' || riskMatrixCell) && <button className="text-button" onClick={() => { setRiskBandFilter('All'); setRiskMatrixCell(null) }}>Clear matrix filter</button>}<button className="outline-button" onClick={loadRisks}><RefreshCw size={14} /> Refresh</button></div></div><div className="filters"><SearchBox value={query} onChange={setQuery} placeholder="Search risks, owners or categories" /><select aria-label="Filter risks by status" value={filter} onChange={event => setFilter(event.target.value)}>{['All', 'Open', 'In Progress', 'Closed'].map(value => <option key={value}>{value}</option>)}</select></div><div className="table-wrap"><table><thead><tr><th>RISK</th><th>CATEGORY</th><th>OWNER</th><th>INHERENT / RESIDUAL</th><th>TREATMENT</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{shownRisks.map(risk => <tr key={risk.id}><td><strong>{risk.title}</strong><small>{risk.description}</small></td><td>{risk.category}</td><td>{riskOwners.find(person => person.id === risk.owner_user_id)?.full_name || risk.owner || 'Unassigned'}</td><td><span className={`rating rating-${risk.inherent_rating.toLowerCase().replaceAll(' ', '-')}`}>Inherent · {risk.inherent_score}/25 · {risk.inherent_rating}</span>{risk.residual_score ? <span className={`rating rating-${risk.residual_rating.toLowerCase().replaceAll(' ', '-')}`}>Residual · {risk.residual_score}/25 · {risk.residual_rating}</span> : <small>Residual not assessed</small>}</td><td>{risk.treatment}<small>{risk.treatment === 'Mitigate' ? risk.treatment_plan?.trim() ? risk.implementation_date ? `Implement by ${risk.implementation_date}` : 'Add implementation date' : 'Mitigation plan needed' : risk.implementation_date ? `Implement by ${risk.implementation_date}` : ''}</small></td><td>{risk.status}</td><td>{canCreateRisks || (hasResponsibility('Risk Owner') && risk.owner_user_id === user.id) ? <RowActions canEdit canDelete={canDeleteRecords} onEdit={() => editRisk(risk)} onDelete={() => removeRisk(risk)} /> : <span className="muted">View only</span>}</td></tr>)}{!shownRisks.length && <EmptyRow colSpan="7" hasItems={registerRisks.length > 0} message="No risks match these filters" detail="Clear the severity or matrix filter, or change the search and status filters." action={canCreateRisks ? 'Add risk' : ''} onAction={createRisk} />}</tbody></table></div></section>
          {error && !riskModal && <p className="form-error" role="alert">{error}</p>}<footer>Khula Control Point · Risk assessments should be reviewed by appropriate risk owners.</footer>
        </> : page === 'ITGC controls' ? <>
          <div className="welcome-row"><div><div className="eyebrow">IT GENERAL CONTROLS · ASSESSMENT</div><h1>ITGC control management</h1><p className="muted">Maintain the control inventory and track assessment evidence and effectiveness.</p></div>{hasAnyRole(['Super Administrator', 'GRC Manager', 'Department Manager', 'GRC Officer', 'Auditor']) && <button className="primary-button" onClick={createControl}><Plus size={16} /> Add control</button>}</div>
          <div className="starter-notice"><span className="notice-icon"><ClipboardCheck size={18} /></span><div><strong>Starter examples are proposed controls</strong><p>These examples are not confirmed controls at your organisation. Review and tailor each entry before relying on it.</p></div><span className="notice-tag">NOT ASSESSED BY DEFAULT</span></div>
          <div className="metric-grid control-metrics">{[['Inventory', registerControls.length, 'Controls recorded'], ['Assessed', registerControls.filter(control => control.assessment_status === 'Assessed').length, 'Assessment completed'], ['In progress', registerControls.filter(control => control.assessment_status === 'In Progress').length, 'Assessment underway'], ['Effective', registerControls.filter(control => control.rating === 'Effective').length, 'Rated effective']].map(([label, value, note]) => <div className="metric-card" key={label}><div className="metric-top">{label}<ClipboardCheck size={18} /></div><div className="metric-value">{value}</div><div className="metric-note">{note}</div></div>)}</div>
          <section className="panel register-panel"><div className="panel-heading"><div><h3>Control inventory</h3><p className="muted">Showing {shownControls.length} of {controls.length} controls</p></div><button className="outline-button" onClick={loadControls}><RefreshCw size={14} /> Refresh</button></div><div className="filters"><SearchBox value={query} onChange={setQuery} placeholder="Search controls, owners or classifications" /><select aria-label="Filter controls by assessment status" value={controlFilter} onChange={event => setControlFilter(event.target.value)}>{['All', ...assessmentStatuses].map(value => <option key={value}>{value}</option>)}</select></div><div className="table-wrap"><table className="control-table"><thead><tr><th>REFERENCE / CONTROL</th><th>CLASSIFICATION</th><th>TYPE / FREQUENCY</th><th>OWNER / PERFORMERS / DUE</th><th>ASSESSMENT / REVIEW</th><th>EFFECTIVENESS</th><th>ACTIONS</th></tr></thead><tbody>{shownControls.map(control => <tr key={control.id}><td><div className="control-name"><strong>{control.reference}</strong>{control.is_starter && <span className="starter-pill">Starter</span>}</div><span className="control-title">{control.title}</span><small>{control.objective || control.description}</small></td><td>{control.classification}</td><td>{control.control_type}<small>{control.frequency}</small></td><td>{control.owner || 'Unassigned'}<small>Performers: {(control.performer_names || []).join(', ') || 'Not assigned'}</small><small>Due {control.due_date || 'not set'}</small></td><td><span className={`status-pill status-${control.assessment_status.toLowerCase().replaceAll(' ', '-')}`}>{control.assessment_status}</span><small>Review: {control.review_status || 'Not Submitted'}</small></td><td>{control.rating ? <span className={`rating rating-${control.rating.toLowerCase().replaceAll(' ', '-')}`}>{control.rating}</span> : <span className="muted">—</span>}</td><td>{canManageControls ? <RowActions canEdit onEdit={() => editControl(control)} canDelete={canDeleteRecords} onDelete={() => removeControl(control)} /> : <span className="muted">View only</span>}</td></tr>)}{!shownControls.length && <EmptyRow colSpan="7" hasItems={controls.length > 0} message="No controls match your filters" detail="Adjust your search or add a control." action={hasAnyRole(['Super Administrator', 'GRC Manager', 'Department Manager', 'GRC Officer', 'Auditor']) ? 'Add control' : ''} onAction={createControl} />}</tbody></table></div></section>
          {error && !controlModal && <p className="form-error" role="alert">{error}</p>}<footer>Assessment ratings should be supported by documented evidence and reviewed by the control owner.</footer>
        </> : page === 'Audit findings' ? <FindingsPage findings={registerFindings} controls={registerControls} risks={registerRisks} departments={departments.filter(item => registerDepartmentId === 'All' || String(item.id) === registerDepartmentId)} canWrite={canManageFindings || isAssignedOwner} canCreate={canManageFindings} canAssignReview={canAudit} reviewers={reviewers} assignees={findingAssignees} canDelete={canDeleteRecords} onChanged={refreshPhase4} searchTerm={page === 'Audit findings' ? query : ''} /> : page === 'Evidence' ? <EvidencePage evidence={registerEvidence} controls={registerControls} findings={registerFindings} departments={departments} selectedDepartmentId={registerDepartmentId} canWrite={canManageControls || hasResponsibility('Remediation Owner') || hasResponsibility('Evidence Contributor')} canDelete={canDeleteRecords} onChanged={refreshPhase4} /> : page === 'Reports' ? <ReportsPage departments={departments} departmentId={registerDepartmentId} /> : page === 'Departments' ? <DepartmentsPage canManage={canManageUsers} onOpenRegister={(departmentId, targetPage) => { setRegisterDepartmentId(String(departmentId)); setPage(targetPage) }} /> : page === 'Users' && canManageUsers ? <UsersPage currentUser={user} /> : page === 'Settings' && isAdmin ? <SettingsPage /> : page === 'Audit Logs' && canReadAuditLog ? <AuditLogsPage /> : <div className="coming-panel"><h2>{page}</h2><p>Your current role does not have access to this workspace area.</p><button className="outline-button" onClick={() => setPage('Dashboard')}>Go to Dashboard</button></div>}
      </section>
    </main>

    {riskModal && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setRiskModal(false) }}><form className="risk-modal" onSubmit={saveRisk}><ModalHeader title={editingRisk ? 'Edit risk' : 'Add a risk'} subtitle="Assess inherent exposure and treatment." onClose={() => setRiskModal(false)} /><label>Risk title<input required minLength="3" maxLength="200" value={riskForm.title} onChange={event => setRiskForm({ ...riskForm, title: event.target.value })} placeholder="e.g. Unauthorised access to systems" /></label><label>Description<textarea rows="2" value={riskForm.description} onChange={event => setRiskForm({ ...riskForm, description: event.target.value })} /></label><div className="form-grid"><label>Department<select required value={riskForm.department_id} onChange={event => setRiskForm({ ...riskForm, department_id: event.target.value, owner_user_id: "", milestones: (riskForm.milestones || []).map(milestone => ({ ...milestone, owner_user_id: "", owner: "" })) })}><option value="">Select department</option>{departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Category<select value={riskForm.category} onChange={event => setRiskForm({ ...riskForm, category: event.target.value })}>{riskCategories.map(value => <option key={value}>{value}</option>)}</select></label><UserPicker label="Risk owner" people={eligibleRiskOwners} value={riskForm.owner_user_id} departments={departments} onChange={owner_user_id => setRiskForm({ ...riskForm, owner_user_id })} />{!eligibleRiskOwners.length && <small className="field-hint">No active users are available in this department. Add an account or assign the user to this department.</small>}<label>Likelihood (1–5)<select value={riskForm.likelihood} onChange={event => setRiskForm({ ...riskForm, likelihood: event.target.value })}>{[1, 2, 3, 4, 5].map(value => <option key={value}>{value}</option>)}</select></label><label>Impact (1–5)<select value={riskForm.impact} onChange={event => setRiskForm({ ...riskForm, impact: event.target.value })}>{[1, 2, 3, 4, 5].map(value => <option key={value}>{value}</option>)}</select></label><label>Residual likelihood<select value={riskForm.residual_likelihood ?? ""} onChange={event => setRiskForm({ ...riskForm, residual_likelihood: event.target.value, ...(event.target.value === "" ? { residual_impact: "" } : {}) })}><option value="">Not assessed</option>{[1, 2, 3, 4, 5].map(value => <option key={value}>{value}</option>)}</select></label><label>Residual impact<select value={riskForm.residual_impact ?? ""} onChange={event => setRiskForm({ ...riskForm, residual_impact: event.target.value, ...(event.target.value === "" ? { residual_likelihood: "" } : {}) })}><option value="">Not assessed</option>{[1, 2, 3, 4, 5].map(value => <option key={value}>{value}</option>)}</select></label><label>Reassess by<input type="date" value={riskForm.reassessment_date || ""} onChange={event => setRiskForm({ ...riskForm, reassessment_date: event.target.value })} /></label><label>Treatment<select value={riskForm.treatment} onChange={event => setRiskForm({ ...riskForm, treatment: event.target.value })}>{['Mitigate', 'Accept', 'Transfer', 'Avoid'].map(value => <option key={value}>{value}</option>)}</select></label><label>Status<select value={riskForm.status} onChange={event => setRiskForm({ ...riskForm, status: event.target.value })}>{['Open', 'In Progress', 'Closed'].map(value => <option key={value}>{value}</option>)}</select></label></div>{riskForm.treatment === "Accept" && <div className="form-grid"><UserPicker label="Acceptance reviewer" people={reviewers} value={riskForm.acceptance_reviewer_email} valueKey="email" allowClear emptyLabel="No reviewer selected" onChange={acceptance_reviewer_email => setRiskForm({ ...riskForm, acceptance_reviewer_email })} /><label>Acceptance status<input readOnly value={riskForm.acceptance_status || "Pending Review"} /></label></div>}<div className="score-preview"><span>Inherent score <strong>{riskForm.likelihood * riskForm.impact}/25 · {scoreRating(riskForm.likelihood * riskForm.impact)}</strong></span><span>Residual score <strong>{riskForm.residual_likelihood && riskForm.residual_impact ? `${riskForm.residual_likelihood * riskForm.residual_impact}/25 · ${scoreRating(riskForm.residual_likelihood * riskForm.residual_impact)}` : "Not assessed"}</strong></span></div><div className="form-grid risk-treatment-planning"><label>{riskForm.treatment === 'Mitigate' ? 'Mitigation plan' : 'Treatment plan'}<textarea rows="4" value={riskForm.treatment_plan} onChange={event => setRiskForm({ ...riskForm, treatment_plan: event.target.value })} placeholder={riskForm.treatment === 'Mitigate' ? 'Describe the actions that will reduce or remove this risk.' : 'Describe how this treatment will be carried out.'} /><small className="field-hint">Write the next actions clearly so the owner knows what to implement.</small></label><label>Target implementation date<input type="date" value={riskForm.implementation_date || ''} onChange={event => setRiskForm({ ...riskForm, implementation_date: event.target.value })} /><small className="field-hint">When should this treatment be in place?</small></label></div><section className="finding-actions-editor"><div className="panel-heading"><div><strong>Treatment milestones</strong><p className="muted">Track steps toward reducing the risk.</p></div><button type="button" className="outline-button" onClick={() => setRiskForm({ ...riskForm, milestones: [...(riskForm.milestones || []), { title: "", owner_user_id: "", due_date: "", status: "Open" }] })}><Plus size={14} /> Add milestone</button></div>{(riskForm.milestones || []).map((milestone, index) => <div className="finding-action-edit" key={milestone.id || index}><label>Milestone<input required minLength="3" value={milestone.title} onChange={event => setRiskForm({ ...riskForm, milestones: riskForm.milestones.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item) })} /></label><UserPicker label="Milestone owner" people={eligibleRiskOwners} value={milestone.owner_user_id} departments={departments} onChange={owner_user_id => { const person = riskOwners.find(item => item.id === Number(owner_user_id)); setRiskForm({ ...riskForm, milestones: riskForm.milestones.map((item, itemIndex) => itemIndex === index ? { ...item, owner_user_id, owner: person?.full_name || "" } : item) }) }} /><label>Due date<input required type="date" value={milestone.due_date || ""} onChange={event => setRiskForm({ ...riskForm, milestones: riskForm.milestones.map((item, itemIndex) => itemIndex === index ? { ...item, due_date: event.target.value } : item) })} /></label><label>Status<select value={milestone.status || "Open"} onChange={event => setRiskForm({ ...riskForm, milestones: riskForm.milestones.map((item, itemIndex) => itemIndex === index ? { ...item, status: event.target.value } : item) })}>{["Open", "In Progress", "Complete"].map(value => <option key={value}>{value}</option>)}</select></label><button type="button" className="outline-button" onClick={() => setRiskForm({ ...riskForm, milestones: riskForm.milestones.filter((item, itemIndex) => itemIndex !== index) })}>Remove</button></div>)}</section>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setRiskModal(false)}>Cancel</button><button className="primary-button" disabled={saving}><Save size={15} />{saving ? 'Saving…' : 'Save risk'}</button></div></form></div>}

    {controlModal && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setControlModal(false) }}><form className="risk-modal control-modal" onSubmit={saveControl}><ModalHeader title={editingControl ? 'Edit control' : 'Add a control'} subtitle="Define the control and record its latest assessment." onClose={() => setControlModal(false)} /><div className="form-grid"><label>Control reference<input required minLength="3" maxLength="20" pattern="[A-Z]{2,5}-[0-9]{3,}" title="Use a format such as AC-003" value={controlForm.reference} onChange={event => updateControlField('reference', event.target.value.toUpperCase())} placeholder="e.g. AC-003" /></label><label>Department<select required value={controlForm.department_id} onChange={event => updateControlField('department_id', event.target.value)}><option value="">Select department</option>{departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>{canManageControlAssignments ? <UserPicker label="Control owner" people={eligibleControlOwners} value={controlForm.owner_user_id} departments={departments} onChange={owner_user_id => updateControlField("owner_user_id", owner_user_id)} /> : <label>Control owner<input readOnly value={controlForm.owner || "Unassigned"} /></label>}
{canManageControlAssignments && <div className="control-performer-assignment"><UserPicker label="Add control performer" people={eligibleControlPerformers.filter(person => !(controlForm.performer_user_ids || []).includes(person.id))} value="" departments={departments} emptyLabel="Select a performer" onChange={performerId => performerId && setControlForm(current => ({ ...current, performer_user_ids: [...new Set([...(current.performer_user_ids || []), Number(performerId)])] }))} /><div className="control-performer-list"><span>Assigned performers</span>{(controlForm.performer_user_ids || []).map(performerId => { const performer = riskOwners.find(person => person.id === Number(performerId)); return <span className="control-performer-chip" key={performerId}>{performer?.full_name || `User ${performerId}`}<button type="button" aria-label={`Remove ${performer?.full_name || "performer"}`} onClick={() => setControlForm(current => ({ ...current, performer_user_ids: current.performer_user_ids.filter(id => Number(id) !== Number(performerId)) }))}>×</button></span> })}{!(controlForm.performer_user_ids || []).length && <small>No performers assigned.</small>}</div></div>}<label>Assessment due date<input type="date" value={controlForm.due_date || ''} onChange={event => updateControlField('due_date', event.target.value)} /></label></div>{canAudit && <div className="form-grid"><UserPicker label="Assigned reviewer" people={reviewers} value={controlForm.reviewer_email} valueKey="email" allowClear emptyLabel="No reviewer selected" onChange={reviewer_email => updateControlField("reviewer_email", reviewer_email)} /><label>Review status<input readOnly value={controlForm.review_status || 'Not Submitted'} /></label></div>}{!canAudit && controlForm.reviewer_email && <p className="muted">Reviewer: {reviewers.find(item => item.email === controlForm.reviewer_email)?.full_name || controlForm.reviewer_email} - {controlForm.review_status}</p>}<label>Control name<input required minLength="3" maxLength="200" value={controlForm.title} onChange={event => updateControlField('title', event.target.value)} placeholder="e.g. Quarterly access recertification" /></label><div className="form-grid"><label>Classification<select value={controlForm.classification} onChange={event => updateControlField('classification', event.target.value)}>{classifications.map(value => <option key={value}>{value}</option>)}</select></label><label>Control type<select value={controlForm.control_type} onChange={event => updateControlField('control_type', event.target.value)}>{types.map(value => <option key={value}>{value}</option>)}</select></label><label>Frequency<select value={controlForm.frequency} onChange={event => updateControlField('frequency', event.target.value)}>{frequencies.map(value => <option key={value}>{value}</option>)}</select></label><label>Assessment status<select value={controlForm.assessment_status} onChange={event => updateControlField('assessment_status', event.target.value)}>{assessmentStatuses.map(value => <option key={value}>{value}</option>)}</select></label></div><label>Control description<textarea rows="3" value={controlForm.description} onChange={event => updateControlField('description', event.target.value)} placeholder="Describe how the control operates." /></label><label>Control objective<textarea rows="2" value={controlForm.objective} onChange={event => updateControlField('objective', event.target.value)} placeholder="What should this control achieve?" /></label><label>Evidence requirements<textarea rows="2" value={controlForm.evidence_description} onChange={event => updateControlField('evidence_description', event.target.value)} placeholder="Describe the evidence needed to assess this control." /></label>{controlForm.assessment_status === 'Assessed' && <label>Effectiveness rating<select required value={controlForm.rating} onChange={event => updateControlField('rating', event.target.value)}><option value="">Select a rating</option>{ratings.map(value => <option key={value}>{value}</option>)}</select></label>}<label>Assessment notes<textarea rows="3" value={controlForm.assessment_notes} onChange={event => updateControlField('assessment_notes', event.target.value)} placeholder="Record scope, work performed, exceptions, and follow-up." /></label>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setControlModal(false)}>Cancel</button><button className="primary-button" disabled={saving}><Save size={15} />{saving ? 'Saving…' : editingControl ? 'Save changes' : 'Create control'}</button></div></form></div>}
  </div>
}

function RiskMatrix({ risks, selectedCell, onSelectCell, bandFilter, onSelectBand }) {
  const axisLabels = ['Very low', 'Low', 'Medium', 'High', 'Very high']
  const counts = Object.fromEntries(riskBands.map(band => [band, risks.filter(risk => risk.inherent_rating === band).length]))
  const severityBands = riskBands.slice().reverse()
  const levels = [5, 4, 3, 2, 1]
  return <section className="panel risk-matrix-panel"><div className="risk-matrix-heading"><h2>Risk severity</h2><span>{risks.length} total risks</span></div><div className="risk-severity-summary" aria-label="Risk totals by severity">{severityBands.map(band => <button type="button" className={`risk-severity-total${bandFilter === band ? ' active' : ''}`} key={band} onClick={() => onSelectBand(band)} aria-pressed={bandFilter === band}><i className={`risk-band-swatch band-${band.toLowerCase().replaceAll(' ', '-')}`} /><span>{band}</span><strong>{counts[band]}</strong></button>)}</div><div className="risk-matrix-content"><div className="risk-matrix-plot"><div className="risk-matrix-y-label">Likelihood</div><div className="risk-matrix-grid"><div className="risk-matrix-axis-header"><span />{axisLabels.map(label => <span key={label}>{label}</span>)}</div>{levels.map(likelihood => <div className="risk-matrix-row" key={likelihood}><strong>{axisLabels[likelihood - 1]}</strong>{[1, 2, 3, 4, 5].map(impact => { const band = scoreRating(likelihood * impact); const count = risks.filter(risk => risk.likelihood === likelihood && risk.impact === impact).length; const active = selectedCell?.likelihood === likelihood && selectedCell?.impact === impact; return <button type="button" key={`${likelihood}-${impact}`} className={`risk-matrix-cell band-${band.toLowerCase().replaceAll(' ', '-')}${active ? ' selected' : ''}`} aria-label={`Likelihood ${likelihood} (${axisLabels[likelihood - 1]}), impact ${impact} (${axisLabels[impact - 1]}): ${count} ${count === 1 ? 'risk' : 'risks'}, ${band} severity`} aria-pressed={active} onClick={() => onSelectCell(active ? null : { likelihood, impact })}><span>{count || ''}</span></button> })}</div>)}<div className="risk-matrix-x-label">Impact</div></div></div><aside className="risk-matrix-legend" aria-label="Risk severity filters">{severityBands.map(band => { const percentage = risks.length ? (counts[band] / risks.length * 100).toFixed(2) : '0.00'; return <button type="button" className={`risk-band-filter${bandFilter === band ? ' active' : ''}`} key={band} aria-pressed={bandFilter === band} onClick={() => onSelectBand(band)}><i className={`risk-band-swatch band-${band.toLowerCase().replaceAll(' ', '-')}`} /><span>{band} ({percentage}%)</span><small>Filter by {band}</small></button> })}</aside></div></section>
}

function SearchBox({ value, onChange, placeholder }) { return <div className="search-field"><Search size={16} /><input aria-label={placeholder} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} /></div> }
function AnimatedNumber({ value, suffix = '' }) {
  const numericValue = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number.parseFloat(value) : NaN
  const target = Number.isFinite(numericValue) ? Math.max(0, numericValue) : null
  const unit = suffix || (typeof value === 'string' && value.trim().endsWith('%') ? '%' : '')
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (target === null) { setShown(0); return }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setShown(target); return }
    let frame
    const startedAt = performance.now()
    const duration = 1100
    const tick = now => {
      const progress = Math.min(1, (now - startedAt) / duration)
      setShown(Math.round(target * (1 - ((1 - progress) ** 3))))
      if (progress < 1) frame = window.requestAnimationFrame(tick)
    }
    setShown(0)
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [target])
  return target === null ? value : <span aria-label={`${target}${unit}`}>{shown.toLocaleString()}{unit}</span>
}
function RowActions({ onEdit, onDelete, canEdit = true, canDelete = true }) { return <div className="row-actions">{canEdit && <button type="button" onClick={onEdit} title="Edit" aria-label="Edit record"><Pencil size={15} /></button>}{canDelete && <button type="button" onClick={onDelete} title="Delete" aria-label="Delete record"><Trash2 size={15} /></button>}</div> }
function EmptyRow({ colSpan, hasItems, message, detail, action, onAction }) { return <tr><td colSpan={colSpan}><div className="table-empty"><strong>{hasItems ? 'No matching records' : message}</strong><p>{detail}</p>{action && <button className="primary-button" onClick={onAction}><Plus size={15} /> {action}</button>}</div></td></tr> }
function ModalHeader({ title, subtitle, onClose }) { return <div className="modal-heading"><div><h2>{title}</h2><p className="muted">{subtitle}</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog"><X /></button></div> }

function DashboardPage({ risks, filteredControls, controlOwners, dashboardClass, setDashboardClass, dashboardOwner, setDashboardOwner, dashboardStatus, setDashboardStatus, health, effectiveCount, ineffectiveCount, assessedCount, inProgressCount, openRiskCount, onNavigate }) {
  const countStatus = status => filteredControls.filter(control => control.assessment_status === status).length
  const countType = type => filteredControls.filter(control => control.control_type === type).length
  const classes = classifications.map(name => ({ name, count: filteredControls.filter(control => control.classification === name).length }))
  const maxClassCount = Math.max(1, ...classes.map(item => item.count))
  const riskGroups = riskBands.slice().reverse().map(name => ({ name, count: risks.filter(risk => risk.inherent_rating === name).length }))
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
    <section className="dashboard-filter-panel"><div className="dashboard-section-title"><h2><span className="filter-symbol">▽</span> Filters</h2><button className="text-button" onClick={() => { setDashboardClass('All'); setDashboardOwner('All Owners'); setDashboardStatus('All') }}>Reset filters</button></div><div className="dashboard-filter-grid"><label>Control classification<select value={dashboardClass} onChange={event => setDashboardClass(event.target.value)}><option>All</option>{classifications.map(value => <option key={value}>{value}</option>)}</select></label><UserPicker label="Control owner" people={[{ id: "All Owners", full_name: "All owners" }, ...controlOwners.map(name => ({ id: name, full_name: name }))]} value={dashboardOwner} onChange={setDashboardOwner} /><label>Assessment status<select value={dashboardStatus} onChange={event => setDashboardStatus(event.target.value)}><option>All</option>{assessmentStatuses.map(value => <option key={value}>{value}</option>)}</select></label></div></section>
    <div className="dashboard-metric-grid">{cards.map(([label, value, note, tone]) => <article className="dashboard-metric" key={label}><div className="dashboard-metric-top"><span>{label}</span><span className={`dashboard-metric-icon tone-${tone}`}>{label === 'Open risks' ? <AlertTriangle size={16} /> : <ShieldCheck size={16} />}</span></div><strong className="dashboard-metric-value"><AnimatedNumber value={value} /></strong><span className="dashboard-metric-note">{note}</span></article>)}</div>
    <div className="dashboard-chart-grid"><section className="dashboard-chart panel"><div className="dashboard-chart-heading"><div><h2>Control inventory by classification</h2><p>Controls in the current filter view</p></div><span className="chart-total"><AnimatedNumber value={filteredControls.length} /> controls</span></div><div className="classification-bars">{classes.map(item => <div className="classification-row" key={item.name}><span>{item.name}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${(item.count / maxClassCount) * 100}%` }} /></div><strong><AnimatedNumber value={item.count} /></strong></div>)}</div><div className="chart-legend"><span><i className="legend-dot legend-blue" />Control count</span><span>Source: control inventory</span></div></section>
      <section className="dashboard-chart panel"><div className="dashboard-chart-heading"><div><h2>Risk exposure by rating</h2><p>Current inherent risk rating distribution</p></div><button className="text-button" onClick={() => onNavigate('Risk register')}>View register →</button></div><div className="risk-bars">{riskGroups.map(item => <div className="risk-bar-column" key={item.name}><strong><AnimatedNumber value={item.count} /></strong><div className={`risk-bar risk-bar-${item.name.toLowerCase()}`} style={{ height: `${Math.max(item.count ? 14 : 3, (item.count / maxRiskCount) * 118)}px` }} /><span>{item.name}</span></div>)}</div><div className="chart-legend"><span><i className="legend-dot legend-red" />Risks</span><span><AnimatedNumber value={risks.length} /> total risks</span></div></section></div>
    <div className="dashboard-footnote"><span><Check size={14} /> Live inventory data</span><span>Organisation health: {health}{assessedCount ? ` · ${effectiveCount} effective / ${assessedCount} assessed` : ' · no completed assessments yet'}</span><span>Items marked ineffective: {ineffectiveCount} · Assessments in progress: {inProgressCount}</span></div>
  </div>
}

function DashboardReference({ risks, departments, departmentId, onDepartmentChange, controls, findings, filteredControls, controlOwners, dashboardPeriod, setDashboardPeriod, dashboardCategory, setDashboardCategory, dashboardOwner, setDashboardOwner, onNavigate }) {
  const today = new Date().toISOString().slice(0, 10)
  const periodStart = dashboardPeriod === 'all' ? null : Date.now() - Number(dashboardPeriod) * 86400000
  const dashboardFindings = findings.filter(item => (dashboardOwner === 'All Owners' || item.owner === dashboardOwner) && (!periodStart || !item.created_at || new Date(item.created_at).getTime() >= periodStart))
  const assessed = filteredControls.filter(control => control.assessment_status === 'Assessed')
  const effective = assessed.filter(control => control.rating === 'Effective').length
  const health = assessed.length ? `${Math.round(effective / assessed.length * 100)}%` : '—'
  const failed = assessed.filter(control => control.rating === 'Ineffective').length
  const resolved = dashboardFindings.filter(item => ['Remediated', 'Closed'].includes(item.status)).length
  const overdue = dashboardFindings.filter(item => item.due_date && item.due_date < today && !['Remediated', 'Closed'].includes(item.status)).length
  const highRiskCount = risks.filter(risk => ['High', 'Very high'].includes(risk.inherent_rating)).length
  const mediumRiskCount = risks.filter(risk => risk.inherent_rating === 'Medium').length
  const lowRiskCount = risks.filter(risk => ['Low', 'Very low'].includes(risk.inherent_rating)).length
  const groups = classifications.map(classification => ({
    classification,
    assessed: filteredControls.filter(control => control.classification === classification && control.assessment_status === 'Assessed').length,
    inProgress: filteredControls.filter(control => control.classification === classification && control.assessment_status === 'In Progress').length,
    waiting: filteredControls.filter(control => control.classification === classification && control.assessment_status === 'Not Assessed').length,
  }))
  const maxGroup = Math.max(1, ...groups.map(group => group.assessed + group.inProgress + group.waiting))
  const riskGroups = riskCategories.map(category => ({
    category,
    high: risks.filter(risk => risk.category === category && ['High', 'Very high'].includes(risk.inherent_rating)).length,
    medium: risks.filter(risk => risk.category === category && risk.inherent_rating === 'Medium').length,
    low: risks.filter(risk => risk.category === category && ['Low', 'Very low'].includes(risk.inherent_rating)).length,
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
    ['High Risk Deviations', highRiskCount, 'High or very high risks', 'red', 'alert'],
    ['Medium Risk Deviations', mediumRiskCount, 'Medium inherent rating', 'orange', 'shield'],
    ['Low Risk Deviations', lowRiskCount, 'Low or very low risks', 'green', 'shield'],
    ['Avg Resolution Time', '—', 'Resolution history unavailable', 'blue', 'clock'],
    ['Escalation Rate', '—', 'Escalation data unavailable', 'purple', 'arrow'],
    ['Overdue Issues', overdue, 'Open findings past due', 'red', 'clock'],
  ]
  const metricIcon = icon => icon === 'health' ? <Activity size={15} /> : icon === 'alert' ? <AlertTriangle size={15} /> : icon === 'check' ? <Check size={15} /> : icon === 'clock' ? <Clock3 size={15} /> : icon === 'arrow' ? <ArrowUp size={15} /> : <ShieldCheck size={15} />
  const clearFilters = () => { setDashboardPeriod('30'); setDashboardCategory('All Categories'); setDashboardOwner('All Owners') }
  const categoryLabel = category => category.replace(' Management', '').replace('Data Protection', 'Data').replace('Infrastructure', 'Infra').replace('Third-Party', 'Third party')
  return <div className="dashboard-page">
    <section className="dashboard-hero"><div className="dashboard-hero-art" aria-hidden="true"><span className="dashboard-hero-red" /><span className="dashboard-hero-dark" /></div><div className="dashboard-hero-copy"><h1>Control Center</h1><p>Home Dashboard · Executive Overview</p></div><div className="dashboard-hero-tools"><label className="dashboard-scope"><span>Department Scope</span><select aria-label="Department scope" value={departmentId} onChange={event => onDepartmentChange(event.target.value)}><option value="All">All available departments</option>{departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><div className="dashboard-shortcuts"><button className="outline-button" onClick={() => onNavigate('My Tasks')}><AlertTriangle size={14} /> Open Tasks</button><button className="outline-button" onClick={() => onNavigate('ITGC controls')}><ClipboardCheck size={14} /> Pending Reviews</button><button className="outline-button" onClick={() => onNavigate('Reports')}><Activity size={14} /> Reports</button></div></div></section>
    <section className="dashboard-filter-panel"><div className="dashboard-section-title"><h2><Filter size={15} /> Filters</h2><button className="text-button" onClick={clearFilters}>Reset filters</button></div><div className="dashboard-filter-grid"><label>Time Period<select value={dashboardPeriod} onChange={event => setDashboardPeriod(event.target.value)}><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option><option value="all">All time</option></select></label><label>Risk Category<select value={dashboardCategory} onChange={event => setDashboardCategory(event.target.value)}><option>All Categories</option>{riskCategories.map(value => <option key={value}>{value}</option>)}</select></label><UserPicker label="Process owner" people={[{ id: "All Owners", full_name: "All owners" }, ...controlOwners.map(name => ({ id: name, full_name: name }))]} value={dashboardOwner} onChange={setDashboardOwner} /></div></section>
    <div className="dashboard-metric-grid dashboard-metric-primary">{firstCards.map(([label, value, note, tone, icon]) => <article className="dashboard-metric" key={label}><div className="dashboard-metric-top"><span>{label}</span><span className={`dashboard-metric-icon tone-${tone}`}>{metricIcon(icon)}</span></div><strong className="dashboard-metric-value"><AnimatedNumber value={value} /></strong><span className="dashboard-metric-note">{note}</span></article>)}</div>
    <div className="dashboard-metric-grid dashboard-metric-secondary">{secondCards.map(([label, value, note, tone, icon]) => <article className="dashboard-metric" key={label}><div className="dashboard-metric-top"><span>{label}</span><span className={`dashboard-metric-icon tone-${tone}`}>{metricIcon(icon)}</span></div><strong className="dashboard-metric-value"><AnimatedNumber value={value} /></strong><span className="dashboard-metric-note">{note}</span></article>)}</div>
    <div className="dashboard-chart-grid"><section className="dashboard-chart panel"><div className="dashboard-chart-heading"><div><h2>Control Health by Classification</h2><p>Current control assessment status</p></div><span className="chart-trend"><Activity size={12} /> Current</span></div><div className="control-status-chart">{groups.map(group => { const total = group.assessed + group.inProgress + group.waiting; return <div className="control-status-row" key={group.classification}><span>{group.classification}</span><div className="control-status-track" title={`${total} controls`}><i className="segment-assessed" style={{ width: `${group.assessed / maxGroup * 100}%` }} /><i className="segment-progress" style={{ width: `${group.inProgress / maxGroup * 100}%` }} /><i className="segment-not-assessed" style={{ width: `${group.waiting / maxGroup * 100}%` }} /></div><strong><AnimatedNumber value={total} /></strong></div> })}</div><div className="chart-legend"><span><i className="legend-dot legend-green" />Assessed</span><span><i className="legend-dot legend-blue" />In progress</span><span><i className="legend-dot legend-orange" />Not assessed</span><span><AnimatedNumber value={filteredControls.length} /> controls</span></div></section>
      <section className="dashboard-chart panel"><div className="dashboard-chart-heading"><div><h2>Risk Heatmap by Category</h2><p>Risk distribution across control areas</p></div><button className="text-button" onClick={() => onNavigate('Risk register')}>View register →</button></div>{riskGroups.length ? <div className="risk-heatmap">{riskGroups.map(group => { const total = group.high + group.medium + group.low; return <div className="risk-heatmap-group" key={group.category}><strong><AnimatedNumber value={total} /></strong><div className="risk-heatmap-bars"><i className="heat-high" style={{ height: `${Math.max(7, group.high / maxRisk * 115)}px` }} /><i className="heat-medium" style={{ height: `${Math.max(7, group.medium / maxRisk * 115)}px` }} /><i className="heat-low" style={{ height: `${Math.max(7, group.low / maxRisk * 115)}px` }} /></div><span>{categoryLabel(group.category)}</span></div> })}</div> : <div className="risk-chart-empty">No risks match the current filters.</div>}<div className="chart-legend"><span><i className="legend-dot legend-red" />High / very high</span><span><i className="legend-dot legend-yellow" />Medium</span><span><i className="legend-dot legend-green" />Low / very low</span><span><AnimatedNumber value={risks.length} /> risks</span></div></section></div>
  </div>
}
