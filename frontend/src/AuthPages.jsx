import { useEffect, useState } from 'react'
import { Activity, Eye, EyeOff, FileClock, LockKeyhole, Plus, Save, Settings, ShieldCheck, UserRound, X } from 'lucide-react'
import { apiFetch, setCsrfToken } from './api'

const roles = ['Admin', 'Auditor', 'Control Owner', 'Viewer']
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
  return <main className="auth-screen"><section className="auth-card"><div className="auth-brand"><span className="auth-brand-icon"><ShieldCheck size={20} /></span><div><strong>OpenGRC</strong><small>CONTROL CENTER</small></div></div>{needsBootstrap ? <div className="auth-bootstrap"><div className="auth-lock-icon"><LockKeyhole size={21} /></div><h1>Set up the first administrator</h1><p>Sign-in is locked until an initial admin account is configured. Add these values to your local <code>.env</code> file, then run <code>docker compose up -d backend</code>:</p><pre>INITIAL_ADMIN_EMAIL=admin@example.com{ '\n' }INITIAL_ADMIN_PASSWORD=use-a-unique-password-12-chars-or-more</pre><p>Use a strong, unique password and keep the <code>.env</code> file private. The first administrator is created once; later password changes happen in User Management.</p></div> : <><div className="auth-heading"><h1>Welcome back</h1><p>Sign in to your OpenGRC workspace.</p></div><form className="auth-form" onSubmit={signIn}><label>Email address<input autoComplete="username" type="email" required value={email} onChange={event => setEmail(event.target.value)} /></label><label>Password<div className="password-field"><input autoComplete="current-password" type={showPassword ? 'text' : 'password'} required value={password} onChange={event => setPassword(event.target.value)} /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>{error && <div className="form-error" role="alert">{error}</div>}<button className="primary-button auth-submit" disabled={busy}><LockKeyhole size={15} />{busy ? 'Signing in…' : 'Sign in'}</button></form><p className="auth-security-note">Protected workspace · Session expires after the configured duration.</p></>}</section></main>
}

export function UsersPage({ currentUser }) {
  const [users, setUsers] = useState([])
  const [modal, setModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ email: '', full_name: '', role: 'Viewer', password: '', is_active: true })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() { const response = await apiFetch('/api/users'); if (response.ok) setUsers(await response.json()); else setError(await readError(response)) }
  useEffect(() => { load() }, [])
  function create() { setEditing(null); setForm({ email: '', full_name: '', role: 'Viewer', password: '', is_active: true }); setError(''); setModal(true) }
  function edit(user) { setEditing(user); setForm({ email: user.email, full_name: user.full_name, role: user.role, password: '', is_active: user.is_active }); setError(''); setModal(true) }
  async function save(event) {
    event.preventDefault(); setBusy(true); setError('')
    const payload = editing ? { full_name: form.full_name, role: form.role, is_active: form.is_active, ...(form.password ? { password: form.password } : {}) } : form
    try { const response = await apiFetch(editing ? `/api/users/${editing.id}` : '/api/users', { method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); if (!response.ok) throw Error(await readError(response)); setModal(false); await load() }
    catch (requestError) { setError(requestError.message) } finally { setBusy(false) }
  }
  async function remove(user) {
    if (!confirm(`Delete the account for ${user.full_name}?`)) return
    const response = await apiFetch(`/api/users/${user.id}`, { method: 'DELETE' })
    if (response.ok) await load(); else setError(await readError(response))
  }
  return <>
    <div className="welcome-row"><div><div className="eyebrow">ACCESS CONTROL</div><h1>User Management</h1><p className="muted">Manage accounts, roles, and access status.</p></div><button className="primary-button" onClick={create}><Plus size={15} /> Add user</button></div>
    <div className="role-help-grid">{roles.map(role => <article className="role-help-card" key={role}><strong>{role}</strong><small>{role === 'Admin' ? 'Full access, user and settings management' : role === 'Auditor' ? 'Review and manage risks, controls, findings, and evidence' : role === 'Control Owner' ? 'Update assigned controls and manage linked evidence' : 'Read-only access to registers and reports'}</small></article>)}</div>
    <section className="panel register-panel"><div className="panel-heading"><div><h3>Workspace users</h3><p className="muted">{users.length} accounts</p></div><button className="outline-button" onClick={load}><Activity size={14} /> Refresh</button></div><div className="table-wrap"><table className="phase4-table"><thead><tr><th>USER</th><th>ROLE</th><th>STATUS</th><th>CREATED</th><th>ACTIONS</th></tr></thead><tbody>{users.map(user => <tr key={user.id}><td><strong>{user.full_name}</strong><small>{user.email}</small></td><td><span className="user-role-pill">{user.role}</span></td><td><span className={`status-pill ${user.is_active ? 'status-assessed' : 'status-not-assessed'}`}>{user.is_active ? 'Active' : 'Inactive'}</span></td><td>{user.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}</td><td><div className="row-actions"><button type="button" onClick={() => edit(user)} aria-label={`Edit ${user.full_name}`}><UserRound size={15} /></button>{user.id !== currentUser.id && <button type="button" onClick={() => remove(user)} aria-label={`Delete ${user.full_name}`}><X size={15} /></button>}</div></td></tr>)}</tbody></table></div></section>{error && !modal && <div className="form-error" role="alert">{error}</div>}
    {modal && <div className="modal-backdrop"><form className="risk-modal phase4-modal" onSubmit={save}><div className="modal-heading"><div><h2>{editing ? 'Edit user' : 'Add a user'}</h2><p className="muted">Passwords must be at least 12 characters.</p></div><button type="button" className="icon-button" aria-label="Close dialog" onClick={() => setModal(false)}><X /></button></div>{!editing && <label>Email<input required type="email" autoComplete="off" value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label>}<label>Full name<input required minLength="2" maxLength="120" value={form.full_name} onChange={event => setForm({ ...form, full_name: event.target.value })} /></label><label>Role<select value={form.role} onChange={event => setForm({ ...form, role: event.target.value })}>{roles.map(role => <option key={role}>{role}</option>)}</select></label><label>{editing ? 'Reset password (optional)' : 'Password'}<input required={!editing} type="password" minLength="12" autoComplete="new-password" value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} /></label>{editing && <label className="active-user-toggle"><input type="checkbox" checked={form.is_active} onChange={event => setForm({ ...form, is_active: event.target.checked })} /> Account active</label>}{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setModal(false)}>Cancel</button><button className="primary-button" disabled={busy}><Save size={15} />{busy ? 'Saving…' : 'Save user'}</button></div></form></div>}
  </>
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
