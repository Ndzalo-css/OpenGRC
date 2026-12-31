import { useEffect, useState } from 'react'
import { Activity, Eye, EyeOff, FileClock, LockKeyhole, Plus, Save, Settings, UserRound, X } from 'lucide-react'
import { apiFetch, setCsrfToken } from './api'
import khulaLogo from './assets/khula-control-point-logo.png'
import { UserPicker } from './UserPicker'
import { useConfirmDialog } from './ConfirmDialog'

const roles = ['Super Administrator', 'GRC Manager', 'Department Manager', 'GRC Officer', 'Contributor / Owner', 'Auditor', 'Viewer']
const responsibilities = ['Control Owner', 'Risk Owner', 'Control Performer', 'Remediation Owner', 'Evidence Contributor']
const roleDescriptions = {
  'Super Administrator': 'Full platform access, system configuration, user management, and audit logs.',
  'GRC Manager': 'Oversees GRC operations, assignments, reviews, and compliance dashboards.',
  'Department Manager': 'Manages GRC records and users in assigned departments.',
  'GRC Officer': 'Coordinates risk and compliance registers, assessments, and treatment follow-up.',
  'Contributor / Owner': 'Receives record-level responsibilities and works only on assigned GRC items.',
  'Auditor': 'Performs assurance work, tests controls, manages findings, and reviews submissions.',
  'Viewer': 'Read-only access to authorised dashboards, records, and reports.',
}
const responsibilityDescriptions = { 'Control Owner': 'Accountable for assigned controls.', 'Risk Owner': 'Owns assigned risks and treatment plans.', 'Control Performer': 'Performs assigned control activities and assessments.', 'Remediation Owner': 'Completes assigned finding actions.', 'Evidence Contributor': 'Uploads evidence for assigned records.' }
const blankUser = () => ({ email: '', first_name: '', last_name: '', job_title: '', department_ids: [], employee_id: '', phone: '', office_location: '', manager_user_id: '', roles: ['Viewer'], responsibilities: [], password: '', is_active: true })
const readError = async response => {
  try { const body = await response.json(); return typeof body.detail === 'string' ? body.detail : 'Check the submitted details.' }
  catch { return 'The request could not be completed.' }
}

export function AuthPage({ status, onSignedIn }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function signIn(event) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const response = await fetch('/api/auth/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })
      if (!response.ok) throw Error(await readError(response))
      const result = await response.json(); setCsrfToken(result.csrf_token); onSignedIn(result.user)
    } catch (requestError) { setError(requestError.message) } finally { setBusy(false) }
  }
  const needsBootstrap = status?.setup_needed && !status?.initial_admin_configured
  return <main className="auth-screen"><section className="auth-card"><div className="auth-brand"><img src={khulaLogo} alt="Khula Control Point" /></div>{needsBootstrap ? <div className="auth-bootstrap"><div className="auth-lock-icon"><LockKeyhole size={21} /></div><h1>Set up the first administrator</h1><p>Sign-in is locked until an initial admin account is configured. Add these values to your local <code>.env</code> file, then run <code>docker compose up -d backend</code>:</p><pre>INITIAL_ADMIN_EMAIL=admin@example.com{ '\n' }INITIAL_ADMIN_PASSWORD=use-a-unique-password-12-chars-or-more</pre><p>Use a strong, unique password and keep the <code>.env</code> file private. The first administrator is created once; later password changes happen in User Management.</p></div> : <><div className="auth-heading"><h1>Welcome back</h1><p>Sign in to Khula Control Point.</p></div><form className="auth-form" onSubmit={signIn}><label>Email address<input autoComplete="username" type="email" required value={email} onChange={event => setEmail(event.target.value)} /></label><label>Password<div className="password-field"><input autoComplete="current-password" type={showPassword ? 'text' : 'password'} required value={password} onChange={event => setPassword(event.target.value)} /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>{error && <div className="form-error" role="alert">{error}</div>}<button className="primary-button auth-submit" disabled={busy}><LockKeyhole size={15} />{busy ? 'Signing in…' : 'Sign in'}</button></form><p className="auth-security-note">Protected workspace · Session expires after the configured duration.</p></>}</section></main>
}

export function UsersPage({ currentUser }) {
  const confirmDialog = useConfirmDialog()
  const [users, setUsers] = useState([])
  const [departments, setDepartments] = useState([])
  const [modal, setModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(blankUser)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() { const [response, departmentResponse] = await Promise.all([apiFetch('/api/users'), apiFetch('/api/departments')]); if (response.ok) setUsers(await response.json()); else setError(await readError(response)); if (departmentResponse.ok) setDepartments(await departmentResponse.json()) }
  useEffect(() => { load() }, [])
  function create() { setEditing(null); setForm(blankUser()); setError(''); setModal(true) }
  function edit(user) { const legacyParts = (user.full_name || '').trim().split(/\s+/); setEditing(user); setForm({ ...blankUser(), ...user, first_name: user.first_name || legacyParts[0] || '', last_name: user.last_name || legacyParts.slice(1).join(' '), manager_user_id: user.manager_user_id || '', password: '' }); setError(''); setModal(true) }
  async function save(event) {
    event.preventDefault(); setBusy(true); setError('')
    if (!(form.roles || []).length) { setBusy(false); setError('Select at least one system role.'); return }
    if ((form.responsibilities || []).length && !(form.roles || []).includes('Contributor / Owner')) { setBusy(false); setError('Select Contributor / Owner before adding responsibilities.'); return }
    const profile = { first_name: form.first_name.trim(), last_name: form.last_name.trim(), job_title: form.job_title, department_ids: form.department_ids || [], employee_id: form.employee_id, phone: form.phone, office_location: form.office_location, manager_user_id: form.manager_user_id ? Number(form.manager_user_id) : null, roles: form.roles, responsibilities: form.responsibilities || [] }
    const payload = editing ? { ...profile, is_active: form.is_active, ...(form.password ? { password: form.password } : {}) } : { ...profile, email: form.email, password: form.password }
    try { const response = await apiFetch(editing ? `/api/users/${editing.id}` : '/api/users', { method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); if (!response.ok) throw Error(await readError(response)); setModal(false); await load() }
    catch (requestError) { setError(requestError.message) } finally { setBusy(false) }
  }
  async function remove(user) {
    if (!await confirmDialog({ title: 'Delete this user?', message: `Delete the account for ${user.full_name}? Their account access will be removed.`, confirmLabel: 'Delete user' })) return
    const response = await apiFetch(`/api/users/${user.id}`, { method: 'DELETE' })
    if (response.ok) await load(); else setError(await readError(response))
  }
  function toggleSystemRole(role) {
    const nextRoles = (form.roles || []).includes(role) ? form.roles.filter(item => item !== role) : [...(form.roles || []), role]
    setForm({ ...form, roles: nextRoles, ...(role === 'Contributor / Owner' && !nextRoles.includes(role) ? { responsibilities: [] } : {}) })
  }
  function toggleResponsibility(responsibility) {
    const current = form.responsibilities || []
    setForm({ ...form, responsibilities: current.includes(responsibility) ? current.filter(item => item !== responsibility) : [...current, responsibility] })
  }
  return <>
    <div className="welcome-row"><div><div className="eyebrow">ACCESS CONTROL</div><h1>User Management</h1><p className="muted">Manage accounts, roles, and access status.</p></div><button className="primary-button" onClick={create}><Plus size={15} /> Add user</button></div>
    <div className="role-help-grid">{roles.map(role => <article className="role-help-card" key={role}><strong>{role}</strong><small>{roleDescriptions[role]}</small></article>)}</div>
    <section className="panel register-panel"><div className="panel-heading"><div><h3>Workspace users</h3><p className="muted">{users.length} accounts</p></div><button className="outline-button" onClick={load}><Activity size={14} /> Refresh</button></div><div className="table-wrap"><table className="phase4-table user-directory-table"><thead><tr><th>USER</th><th>POSITION</th><th>MANAGER</th><th>ROLE</th><th>STATUS</th><th>CREATED</th><th>ACTIONS</th></tr></thead><tbody>{users.map(user => <tr key={user.id}><td><strong>{user.full_name}</strong><small>{user.email}{user.employee_id ? ` (ID: ${user.employee_id})` : ''}</small></td><td><strong>{user.job_title || 'Not provided'}</strong><small>{user.departments?.map(department => department.name).join(', ') || user.department || 'Department not set'}{user.office_location ? ` - ${user.office_location}` : ''}</small></td><td>{users.find(manager => manager.id === user.manager_user_id)?.full_name || 'Not assigned'}</td><td><span className="user-role-pill">{(user.roles || [user.role]).join(", ")}</span><small>{user.responsibilities?.length ? `Responsibilities: ${user.responsibilities.join(", ")}` : "No added responsibilities"}</small></td><td><span className={`status-pill ${user.is_active ? 'status-assessed' : 'status-not-assessed'}`}>{user.is_active ? 'Active' : 'Inactive'}</span></td><td>{user.created_at ? new Date(user.created_at).toLocaleDateString() : 'Not available'}</td><td><div className="row-actions"><button type="button" onClick={() => edit(user)} aria-label={`Edit ${user.full_name}`}><UserRound size={15} /></button>{user.id !== currentUser.id && <button type="button" onClick={() => remove(user)} aria-label={`Delete ${user.full_name}`}><X size={15} /></button>}</div></td></tr>)}</tbody></table></div></section>{error && !modal && <div className="form-error" role="alert">{error}</div>}
    {modal && <div className="modal-backdrop"><form className="risk-modal phase4-modal user-form-modal" onSubmit={save}><div className="modal-heading"><div><h2>{editing ? 'Edit user' : 'Add a user'}</h2><p className="muted">Account, work profile, and reporting details.</p></div><button type="button" className="icon-button" aria-label="Close dialog" onClick={() => setModal(false)}><X /></button></div>{!editing && <label>Email<input required type="email" autoComplete="off" value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label>}<div className="user-profile-grid"><label>First name<input required minLength="1" maxLength="60" autoComplete="given-name" value={form.first_name} onChange={event => setForm({ ...form, first_name: event.target.value })} /></label><label>Last name<input required minLength="1" maxLength="60" autoComplete="family-name" value={form.last_name} onChange={event => setForm({ ...form, last_name: event.target.value })} /></label><label>Job title<input maxLength="120" value={form.job_title} onChange={event => setForm({ ...form, job_title: event.target.value })} placeholder="e.g. Finance Manager" /></label><label>Employee ID<input maxLength="40" value={form.employee_id} onChange={event => setForm({ ...form, employee_id: event.target.value })} /></label><label>Phone<input type="tel" maxLength="40" value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label><label>Office location<input maxLength="120" value={form.office_location} onChange={event => setForm({ ...form, office_location: event.target.value })} placeholder="e.g. Johannesburg" /></label><UserPicker label="Reporting manager" people={users.filter(user => user.is_active && user.id !== editing?.id)} value={form.manager_user_id} allowClear emptyLabel="No manager assigned" onChange={manager_user_id => setForm({ ...form, manager_user_id })} /></div><fieldset className="user-dept-picker"><legend>Department memberships</legend>{departments.map(department => <label key={department.id}><input type="checkbox" checked={(form.department_ids || []).includes(department.id)} onChange={event => setForm({ ...form, department_ids: event.target.checked ? [...(form.department_ids || []), department.id] : (form.department_ids || []).filter(id => id !== department.id) })} /><span>{department.name}</span></label>)}{!departments.length && <small>Create a department before assigning memberships.</small>}</fieldset><div className="user-access-grid"><fieldset className="user-role-picker"><legend>System roles</legend>{roles.map(role => <label key={role}><input type="checkbox" checked={(form.roles || []).includes(role)} onChange={() => toggleSystemRole(role)} /><span>{role}</span></label>)}</fieldset>{(form.roles || []).includes('Contributor / Owner') && <fieldset className="user-role-picker user-responsibility-picker"><legend>Contributor responsibilities</legend>{responsibilities.map(responsibility => <label key={responsibility}><input type="checkbox" checked={(form.responsibilities || []).includes(responsibility)} onChange={() => toggleResponsibility(responsibility)} /><span><strong>{responsibility}</strong><small>{responsibilityDescriptions[responsibility]}</small></span></label>)}</fieldset>}<label>{editing ? 'Reset password (optional)' : 'Password'}<input required={!editing} type="password" minLength="12" autoComplete="new-password" value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} /></label></div>{editing && <label className="active-user-toggle"><input type="checkbox" checked={form.is_active} onChange={event => setForm({ ...form, is_active: event.target.checked })} /> Account active</label>}{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setModal(false)}>Cancel</button><button className="primary-button" disabled={busy}><Save size={15} />{busy ? 'Saving...' : 'Save user'}</button></div></form></div>}
  </>
}

export function DepartmentsPage({ canManage, onOpenRegister }) {
  const [departments, setDepartments] = useState([])
  const [users, setUsers] = useState([])
  const [summaries, setSummaries] = useState({})
  const [editing, setEditing] = useState(null)
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState({ name: '', code: '', description: '', manager_user_id: '', member_user_ids: [], is_active: true })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() {
    const response = await apiFetch('/api/departments')
    if (!response.ok) { setError(await readError(response)); return }
    const items = await response.json(); setDepartments(items)
    const summaryItems = await Promise.all(items.map(async item => { const result = await apiFetch(`/api/departments/${item.id}/summary`); return [item.id, result.ok ? await result.json() : null] }))
    setSummaries(Object.fromEntries(summaryItems))
    if (canManage) { const usersResponse = await apiFetch('/api/users'); if (usersResponse.ok) setUsers(await usersResponse.json()) }
  }
  useEffect(() => { load() }, [])
  function openCreate() { setEditing(null); setForm({ name: '', code: '', description: '', manager_user_id: '', member_user_ids: [], is_active: true }); setError(''); setModal(true) }
  function openEdit(department) { setEditing(department); setForm({ ...department, manager_user_id: department.manager_user_id || '', member_user_ids: (department.members || []).map(member => member.id) }); setError(''); setModal(true) }
  async function save(event) {
    event.preventDefault(); setBusy(true); setError('')
    const payload = { ...form, code: form.code.toUpperCase(), manager_user_id: form.manager_user_id ? Number(form.manager_user_id) : null, member_user_ids: [...new Set([...(form.member_user_ids || []).map(Number), ...(form.manager_user_id ? [Number(form.manager_user_id)] : [])])] }
    try { const response = await apiFetch(editing?.id ? `/api/departments/${editing.id}` : '/api/departments', { method: editing?.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); if (!response.ok) throw Error(await readError(response)); setModal(false); await load() }
    catch (requestError) { setError(requestError.message) } finally { setBusy(false) }
  }
  const managers = users.filter(user => user.is_active && (user.roles || [user.role]).includes('Department Manager'))
  return <>
    <div className="welcome-row"><div><div className="eyebrow">ORGANISATION STRUCTURE</div><h1>Departments</h1><p className="muted">Department ownership, membership, and scoped GRC activity.</p></div>{canManage && <button className="primary-button" onClick={openCreate}><Plus size={15} /> Add department</button>}</div>
    <div className="department-card-grid">{departments.map(department => { const summary = summaries[department.id]; const records = summary?.records || {}; return <article className="panel department-card" key={department.id}><div className="department-card-header"><div><span className="department-code">{department.code}</span><h2>{department.name}</h2></div>{canManage && <button className="outline-button" onClick={() => openEdit(department)}><UserRound size={14} /> Edit</button>}</div><p>{department.description || 'Department GRC overview and current work.'}</p><small>{department.member_count} members{department.manager_name ? ` · Manager: ${department.manager_name}` : ' · Manager not assigned'}{department.is_active ? '' : ' · Inactive'}</small>{summary ? <><div className="department-metrics">{[['Risks', summary.risks.total], ['High risks', summary.risks.high_or_very_high], ['Controls', summary.controls.total], ['Assessments due', summary.controls.outstanding_assessments], ['Open findings', summary.findings.open], ['Overdue actions', summary.findings.overdue_remediation], ['Evidence', summary.evidence.total]].map(([label, value]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div><details className="department-activity"><summary>View department records</summary><div className="department-record-grid">{[['Risks', records.risks, 'Risk register', item => <><strong>{item.title}</strong><span>{item.rating} · {item.status}{item.owner ? ` · ${item.owner}` : ''}</span></>], ['Controls', records.controls, 'ITGC controls', item => <><strong>{item.reference} · {item.title}</strong><span>{item.status}{item.due_date ? ` · Due ${item.due_date}` : ''}</span></>], ['Audit findings', records.findings, 'Audit findings', item => <><strong>{item.reference} · {item.title}</strong><span>{item.severity} · {item.status}{item.due_date ? ` · Due ${item.due_date}` : ''}</span></>], ['Recent evidence', records.evidence, 'Evidence', item => <><strong>{item.title}</strong><span>{item.filename}</span></>]].map(([label, items, targetPage, renderItem]) => <section key={label}><h3>{label}<button type="button" className="department-open-register" onClick={() => onOpenRegister?.(department.id, targetPage)}>Open register</button></h3>{items?.length ? items.map(item => <div className="department-record" key={item.id}>{renderItem(item)}</div>) : <p className="muted">No records in this department.</p>}</section>)}</div></details></> : <div className="department-summary-loading">Loading department dashboard…</div>}</article> })}{!departments.length && <div className="table-empty"><strong>No departments have been set up</strong><p>{canManage ? 'Add the departments that make up your organisation.' : 'Ask your GRC Manager to set up your department.'}</p></div>}</div>
    {modal && <div className="modal-backdrop"><form className="risk-modal department-modal" onSubmit={save}><div className="modal-heading"><div><h2>{editing ? 'Edit department' : 'Add department'}</h2><p className="muted">Set the department lead and assign active users to this department.</p></div><button type="button" className="icon-button" onClick={() => setModal(false)} aria-label="Close dialog"><X /></button></div><label>Department name<input required minLength="2" maxLength="120" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label><label>Code<input required minLength="2" maxLength="20" pattern="[A-Za-z0-9_-]+" value={form.code} onChange={event => setForm({ ...form, code: event.target.value.toUpperCase() })} /></label><label>Description<textarea rows="3" value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label><div><UserPicker label="Department manager" people={managers} value={form.manager_user_id} allowClear emptyLabel="No manager assigned" onChange={manager_user_id => setForm({ ...form, manager_user_id })} /><small className="field-hint">Only active users with the Department Manager role can be selected.</small></div><fieldset className="user-dept-picker"><legend>Department members</legend>{users.filter(person => person.is_active).map(person => <label key={person.id}><input type="checkbox" checked={(form.member_user_ids || []).includes(person.id)} onChange={event => setForm({ ...form, member_user_ids: event.target.checked ? [...(form.member_user_ids || []), person.id] : (form.member_user_ids || []).filter(id => id !== person.id) })} /><span>{person.full_name} · {(person.roles || [person.role]).join(', ')}</span></label>)}{!users.some(person => person.is_active) && <small>Add active user accounts before assigning department members.</small>}</fieldset><label className="active-user-toggle"><input type="checkbox" checked={form.is_active} onChange={event => setForm({ ...form, is_active: event.target.checked })} /> Department active</label>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setModal(false)}>Cancel</button><button className="primary-button" disabled={busy}><Save size={15} />{busy ? 'Saving...' : editing ? 'Save changes' : 'Create department'}</button></div></form></div>}
  </>
}


export function OrganizationPage() {
  const [form, setForm] = useState({ name: '', code: '', legal_name: '', description: '' })
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { apiFetch('/api/organization').then(async response => { if (!response.ok) throw Error(await readError(response)); setForm(await response.json()) }).catch(requestError => setError(requestError.message)) }, [])
  async function save(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('')
    try { const response = await apiFetch('/api/organization', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) }); if (!response.ok) throw Error(await readError(response)); setForm(await response.json()); setMessage('Organisation details saved.') }
    catch (requestError) { setError(requestError.message) } finally { setBusy(false) }
  }
  return <><div className="welcome-row"><div><div className="eyebrow">ORGANISATION SETUP</div><h1>Organisation</h1><p className="muted">Organisation identity and the boundary for users, departments, and GRC records.</p></div></div><section className="panel settings-panel"><form className="settings-form" onSubmit={save}><label>Organisation name<input required minLength="2" maxLength="160" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label><div className="form-grid"><label>Organisation code<input required minLength="2" maxLength="30" pattern="[A-Za-z0-9_-]+" value={form.code} onChange={event => setForm({ ...form, code: event.target.value.toUpperCase() })} /><small className="field-hint">Stable internal identifier used to separate organisation data.</small></label><label>Legal name<input maxLength="200" value={form.legal_name || ''} onChange={event => setForm({ ...form, legal_name: event.target.value })} /></label></div><label>Description<textarea rows="3" value={form.description || ''} onChange={event => setForm({ ...form, description: event.target.value })} /></label>{error && <div className="form-error" role="alert">{error}</div>}{message && <div className="settings-success">{message}</div>}<button className="primary-button" disabled={busy}><Save size={15} />{busy ? 'Saving…' : 'Save organisation'}</button></form></section></>
}

const grantPermissions = ['risk.read', 'risk.write', 'control.read', 'control.write', 'finding.read', 'finding.write', 'evidence.read', 'evidence.write', 'report.read']
const emptyGrant = { user_id: '', permission: 'risk.read', scope_type: 'department', department_id: '', entity_type: 'risk', entity_id: '', effect: 'allow', reason: '', expires_at: '' }
export function AccessGrantsPage() {
  const [users, setUsers] = useState([])
  const [departments, setDepartments] = useState([])
  const [grants, setGrants] = useState([])
  const [form, setForm] = useState(emptyGrant)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() {
    const [userResponse, departmentResponse, grantResponse] = await Promise.all([apiFetch('/api/users'), apiFetch('/api/departments'), apiFetch('/api/access-grants')])
    if (!userResponse.ok || !departmentResponse.ok || !grantResponse.ok) { setError('Could not load access-management data.'); return }
    setUsers(await userResponse.json()); setDepartments(await departmentResponse.json()); setGrants(await grantResponse.json())
  }
  useEffect(() => { load() }, [])
  async function save(event) {
    event.preventDefault(); setBusy(true); setError('')
    if (!form.user_id) { setBusy(false); setError('Choose a user from the search results.'); return }
    const payload = { ...form, user_id: Number(form.user_id), department_id: form.scope_type === 'department' ? Number(form.department_id) : null, entity_id: form.scope_type === 'record' ? Number(form.entity_id) : null, entity_type: form.scope_type === 'record' ? form.entity_type : null, expires_at: form.expires_at ? new Date(form.expires_at).toISOString() : null }
    try { const response = await apiFetch('/api/access-grants', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); if (!response.ok) throw Error(await readError(response)); setForm(emptyGrant); await load() }
    catch (requestError) { setError(requestError.message) } finally { setBusy(false) }
  }
  async function revoke(grant) { const response = await apiFetch(`/api/access-grants/${grant.id}`, { method: 'DELETE' }); if (response.ok) await load(); else setError(await readError(response)) }
  return <><div className="welcome-row"><div><div className="eyebrow">ROLE EXCEPTIONS · ACCESS CONTROL</div><h1>Access grants</h1><p className="muted">Grant or deny a specific permission for one user at organisation, department, or record level.</p></div></div><section className="panel register-panel"><div className="panel-heading"><div><h3>Add an access grant</h3><p className="muted">Explicit deny rules override normal role and assignment access.</p></div></div><form className="settings-form grant-form" onSubmit={save}><div className="form-grid"><UserPicker label="User" people={users.filter(item => item.is_active)} value={form.user_id} onChange={user_id => setForm({ ...form, user_id })} /><label>Permission<select value={form.permission} onChange={event => setForm({ ...form, permission: event.target.value })}>{grantPermissions.map(item => <option key={item}>{item}</option>)}</select></label><label>Scope<select value={form.scope_type} onChange={event => setForm({ ...form, scope_type: event.target.value })}><option value="organization">Organisation</option><option value="department">Department</option><option value="record">One record</option></select></label><label>Effect<select value={form.effect} onChange={event => setForm({ ...form, effect: event.target.value })}><option value="allow">Allow</option><option value="deny">Deny</option></select></label>{form.scope_type === 'department' && <label>Department<select required value={form.department_id} onChange={event => setForm({ ...form, department_id: event.target.value })}><option value="">Select department</option>{departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}{form.scope_type === 'record' && <><label>Record type<select value={form.entity_type} onChange={event => setForm({ ...form, entity_type: event.target.value })}>{['risk', 'control', 'finding', 'evidence'].map(item => <option key={item}>{item}</option>)}</select></label><label>Record ID<input type="number" required min="1" value={form.entity_id} onChange={event => setForm({ ...form, entity_id: event.target.value })} /></label></>}<label>Expires at (optional)<input type="datetime-local" value={form.expires_at} onChange={event => setForm({ ...form, expires_at: event.target.value })} /></label></div><label>Reason<input maxLength="1000" value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} placeholder="Why is this exception required?" /></label>{error && <div className="form-error" role="alert">{error}</div>}<button className="primary-button" disabled={busy || !users.length}><Plus size={15} />{busy ? 'Saving…' : 'Add grant'}</button></form></section><section className="panel register-panel"><div className="panel-heading"><div><h3>Current grants</h3><p className="muted">{grants.length} explicit access rules</p></div></div><div className="table-wrap"><table className="phase4-table"><thead><tr><th>USER</th><th>PERMISSION</th><th>SCOPE</th><th>EFFECT</th><th>EXPIRES</th><th>REASON</th><th>ACTIONS</th></tr></thead><tbody>{grants.map(grant => <tr key={grant.id}><td>{grant.user_name}</td><td><code>{grant.permission}</code></td><td>{grant.scope_type === 'department' ? departments.find(item => item.id === grant.department_id)?.name || 'Department' : grant.scope_type === 'record' ? `${grant.entity_type} #${grant.entity_id}` : 'Organisation'}</td><td><span className="user-role-pill">{grant.effect}</span></td><td>{grant.expires_at ? new Date(grant.expires_at).toLocaleString() : 'No expiry'}</td><td>{grant.reason || '—'}</td><td><button className="outline-button" onClick={() => revoke(grant)}>Revoke</button></td></tr>)}{!grants.length && <tr><td colSpan="7" className="table-empty">No explicit access grants.</td></tr>}</tbody></table></div></section></>
}

export function SettingsPage() {
  const [workspaceName, setWorkspaceName] = useState('')
  const [sessionTtl, setSessionTtl] = useState(12)
  const [secureCookie, setSecureCookie] = useState(false)
  const [emailRemindersEnabled, setEmailRemindersEnabled] = useState(false)
  const [reminderDays, setReminderDays] = useState(7)
  const [smtpConfigured, setSmtpConfigured] = useState(false)
  const [smtpSender, setSmtpSender] = useState('')
  const [recentDeliveries, setRecentDeliveries] = useState([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() { const response = await apiFetch('/api/settings'); if (!response.ok) { setError(await readError(response)); return }; const data = await response.json(); setWorkspaceName(data.workspace_name); setSessionTtl(data.session_ttl_hours); setSecureCookie(data.secure_cookie); setEmailRemindersEnabled(data.email_reminders_enabled); setReminderDays(data.reminder_days); setSmtpConfigured(data.smtp_configured); setSmtpSender(data.smtp_sender || ''); setRecentDeliveries(data.recent_notification_deliveries || []) }
  useEffect(() => { load() }, [])
  async function save(event) { event.preventDefault(); setBusy(true); setError(''); setMessage(''); try { const response = await apiFetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspace_name: workspaceName, email_reminders_enabled: emailRemindersEnabled, reminder_days: Number(reminderDays) }) }); if (!response.ok) throw Error(await readError(response)); setMessage('Workspace and reminder settings saved.') } catch (requestError) { setError(requestError.message) } finally { setBusy(false) } }
  return <><div className="welcome-row"><div><div className="eyebrow">WORKSPACE CONFIGURATION</div><h1>Settings</h1><p className="muted">Configure workspace identity, reminder delivery, and session security.</p></div></div><section className="panel settings-panel"><div className="settings-heading"><span className="report-export-icon"><Settings size={18} /></span><div><h2>Workspace settings</h2><p className="muted">Changes are recorded in the audit log.</p></div></div><form className="settings-form" onSubmit={save}><label>Workspace name<input required minLength="2" maxLength="120" value={workspaceName} onChange={event => setWorkspaceName(event.target.value)} /></label><div className="settings-readonly"><div><strong>Session lifetime</strong><span>{sessionTtl} hours</span></div><div><strong>Secure cookie</strong><span>{secureCookie ? 'Enabled (HTTPS)' : 'Disabled for local HTTP'}</span></div></div><div className="settings-notification"><div><strong>Email reminders</strong><span>{smtpConfigured ? `SMTP configured${smtpSender ? ` · ${smtpSender}` : ''}` : 'SMTP is not configured on the backend yet.'}</span></div><label className="settings-reminder-toggle"><input type="checkbox" checked={emailRemindersEnabled} disabled={!smtpConfigured} onChange={event => setEmailRemindersEnabled(event.target.checked)} /> Enable</label></div><label>Remind owners and reviewers ahead of due dates<select value={reminderDays} onChange={event => setReminderDays(Number(event.target.value))}><option value="1">1 day</option><option value="3">3 days</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option></select></label><p className="settings-help">Reminder emails include overdue work and work due within the selected number of days. Delivery is checked hourly.</p><div className="settings-deliveries"><strong>Recent email delivery</strong>{recentDeliveries.length ? recentDeliveries.map((delivery, index) => <div className="settings-delivery-row" key={`${delivery.recipient}-${delivery.delivery_date}-${index}`}><span>{delivery.recipient} · {delivery.delivery_date}</span><b className={delivery.status === 'Sent' ? 'delivery-sent' : 'delivery-failed'}>{delivery.status}</b>{delivery.last_error && <small>{delivery.last_error}</small>}</div>) : <small>No reminder emails have been sent.</small>}</div>{error && <div className="form-error" role="alert">{error}</div>}{message && <div className="settings-success">{message}</div>}<button className="primary-button" disabled={busy}><Save size={15} />{busy ? 'Saving…' : 'Save settings'}</button></form></section></>
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState([])
  const [error, setError] = useState('')
  async function load() { const response = await apiFetch('/api/audit-logs?limit=200'); if (!response.ok) setError(await readError(response)); else setLogs(await response.json()) }
  useEffect(() => { load() }, [])
  return <><div className="welcome-row"><div><div className="eyebrow">ACCOUNTABILITY · CHANGE HISTORY</div><h1>Audit Logs</h1><p className="muted">Review recorded sign-ins and changes to GRC records.</p></div><button className="outline-button" onClick={load}><Activity size={14} /> Refresh logs</button></div>{error && <div className="form-error" role="alert">{error}</div>}<section className="panel register-panel"><div className="panel-heading"><div><h3>Activity history</h3><p className="muted">Newest activity first · {logs.length} entries loaded</p></div><span className="audit-lock"><FileClock size={15} /> Append-only</span></div><div className="table-wrap"><table className="phase4-table audit-table"><thead><tr><th>TIME</th><th>ACTOR</th><th>ACTION</th><th>RECORD</th><th>DETAIL</th></tr></thead><tbody>{logs.map(log => <tr key={log.id}><td>{log.created_at ? new Date(log.created_at).toLocaleString() : '—'}</td><td>{log.actor_email}</td><td><span className="user-role-pill">{log.action}</span></td><td>{log.entity}{log.entity_id ? ` · ${log.entity_id}` : ''}</td><td>{log.details || '—'}</td></tr>)}</tbody></table></div></section></>
}
