import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Download, FileText, Pencil, Plus, RefreshCw, Save, Search, Trash2, UploadCloud, X } from 'lucide-react'
import { apiFetch } from './api'

const findingStatuses = ['Open', 'In Progress', 'Remediated', 'Closed']
const severities = ['Low', 'Medium', 'High', 'Critical']
const blankFinding = { reference: '', title: '', description: '', severity: 'Medium', status: 'Open', owner: '', remediation_plan: '', due_date: '', review_status: 'Not Submitted', reviewer_email: '', review_notes: '', control_id: '', risk_id: '' }
const errorMessage = async response => {
  try { const body = await response.json(); return typeof body.detail === 'string' ? body.detail : 'Please review the form fields.' }
  catch { return 'The request could not be completed.' }
}
const formatBytes = bytes => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`

export function FindingsPage({ findings, controls, risks, canWrite, canAssignReview, reviewers = [], canDelete, onChanged }) {
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [modal, setModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(blankFinding)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const shown = useMemo(() => findings.filter(item => (statusFilter === 'All' || item.status === statusFilter) && [item.reference, item.title, item.owner, item.description].join(' ').toLowerCase().includes(query.toLowerCase())), [findings, query, statusFilter])
  function openNew() { setEditing(null); setForm({ ...blankFinding }); setError(''); setModal(true) }
  function openEdit(item) { setEditing(item.id); setForm({ ...item, due_date: item.due_date || '', control_id: item.control_id || '', risk_id: item.risk_id || '' }); setError(''); setModal(true) }
  async function save(event) {
    event.preventDefault(); setSaving(true); setError('')
    const payload = { ...form, control_id: form.control_id ? Number(form.control_id) : null, risk_id: form.risk_id ? Number(form.risk_id) : null, due_date: form.due_date || null }
    try {
      const response = await apiFetch(editing ? `/api/findings/${editing}` : '/api/findings', { method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!response.ok) throw Error(await errorMessage(response))
      setModal(false); await onChanged()
    } catch (requestError) { setError(requestError.message) } finally { setSaving(false) }
  }
  async function remove(item) {
    if (!confirm(`Delete finding ${item.reference}: ${item.title}?`)) return
    const response = await apiFetch(`/api/findings/${item.id}`, { method: 'DELETE' })
    if (response.ok) await onChanged(); else setError('Could not delete the finding.')
  }
  return <>
    <div className="welcome-row"><div><div className="eyebrow">ASSURANCE · REMEDIATION</div><h1>Audit findings</h1><p className="muted">Track observations, owners, due dates, and remediation progress.</p></div>{canAssignReview && <button className="primary-button" onClick={openNew}><Plus size={16} /> Add finding</button>}</div>
    <div className="metric-grid phase4-metrics">{[['Total findings', findings.length], ['Open', findings.filter(item => item.status === 'Open').length], ['In progress', findings.filter(item => item.status === 'In Progress').length], ['Overdue', findings.filter(item => item.due_date && item.due_date < new Date().toISOString().slice(0, 10) && !['Remediated', 'Closed'].includes(item.status)).length]].map(([label, value]) => <div className="metric-card" key={label}><div className="metric-top">{label}<AlertTriangle size={17} /></div><div className="metric-value">{value}</div></div>)}</div>
    <section className="panel register-panel"><div className="panel-heading"><div><h3>Finding register</h3><p className="muted">Showing {shown.length} of {findings.length}</p></div><button className="outline-button" onClick={onChanged}><RefreshCw size={14} /> Refresh</button></div><div className="filters"><div className="search-field"><Search size={16} /><input aria-label="Search findings" placeholder="Search findings, owners, or references" value={query} onChange={event => setQuery(event.target.value)} /></div><select aria-label="Filter findings by status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option>All</option>{findingStatuses.map(value => <option key={value}>{value}</option>)}</select></div><div className="table-wrap"><table className="phase4-table"><thead><tr><th>FINDING</th><th>SEVERITY</th><th>STATUS</th><th>OWNER</th><th>DUE DATE</th><th>LINKED RECORD</th><th>ACTIONS</th></tr></thead><tbody>{shown.map(item => <tr key={item.id}><td><strong>{item.reference} · {item.title}</strong><small>{item.description || item.remediation_plan || 'No description provided'}</small></td><td><span className={`finding-severity severity-${item.severity.toLowerCase()}`}>{item.severity}</span></td><td><span className={`status-pill finding-status-${item.status.toLowerCase().replaceAll(' ', '-')}`}>{item.status}</span></td><td>{item.owner || 'Unassigned'}</td><td>{item.due_date || '—'}</td><td>{controls.find(control => control.id === item.control_id)?.reference || (item.risk_id ? `Risk #${item.risk_id}` : '—')}</td><td>{canWrite ? <div className="row-actions"><button type="button" onClick={() => openEdit(item)} aria-label={`Edit ${item.reference}`}><Pencil size={15} /></button>{canDelete && <button type="button" onClick={() => remove(item)} aria-label={`Delete ${item.reference}`}><Trash2 size={15} /></button>}</div> : <span className="muted">View only</span>}</td></tr>)}{!shown.length && <tr><td colSpan="7"><div className="table-empty"><strong>{findings.length ? 'No matching findings' : 'No audit findings recorded'}</strong><p>{canWrite ? 'Create a finding to assign an owner and remediation plan.' : 'No findings match your view.'}</p>{canAssignReview && <button className="primary-button" onClick={openNew}><Plus size={15} /> Add finding</button>}</div></td></tr>}</tbody></table></div></section>{error && !modal && <div className="form-error" role="alert">{error}</div>}
    {modal && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setModal(false) }}><form className="risk-modal phase4-modal" onSubmit={save}><div className="modal-heading"><div><h2>{editing ? 'Edit finding' : 'Add an audit finding'}</h2><p className="muted">Record the observation and track remediation.</p></div><button type="button" className="icon-button" aria-label="Close dialog" onClick={() => setModal(false)}><X /></button></div><div className="form-grid"><label>Reference<input required pattern="AF-[0-9]{3,}" title="Use a format such as AF-001" value={form.reference} onChange={event => setForm({ ...form, reference: event.target.value.toUpperCase() })} placeholder="AF-001" /></label><label>Finding owner<input value={form.owner} onChange={event => setForm({ ...form, owner: event.target.value })} /></label><label>Due date<input type="date" value={form.due_date || ''} onChange={event => setForm({ ...form, due_date: event.target.value })} /></label></div>{canAssignReview && <div className="form-grid"><label>Assigned reviewer<select value={form.reviewer_email || ''} onChange={event => setForm({ ...form, reviewer_email: event.target.value })}><option value="">Select reviewer</option>{reviewers.map(reviewer => <option key={reviewer.email} value={reviewer.email}>{reviewer.full_name} - {reviewer.role}</option>)}</select></label><label>Review status<input readOnly value={form.review_status || 'Not Submitted'} /></label></div>}{!canAssignReview && form.reviewer_email && <p className="muted">Reviewer: {reviewers.find(item => item.email === form.reviewer_email)?.full_name || form.reviewer_email} - {form.review_status}</p>}<label>Title<input required minLength="3" maxLength="200" value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></label><label>Description<textarea rows="3" value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label><div className="form-grid"><label>Severity<select value={form.severity} onChange={event => setForm({ ...form, severity: event.target.value })}>{severities.map(value => <option key={value}>{value}</option>)}</select></label><label>Status<select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}>{(canAssignReview ? findingStatuses : [...new Set([form.status, 'In Progress', 'Remediated'])]).map(value => <option key={value}>{value}</option>)}</select></label><label>Linked control<select value={form.control_id} onChange={event => setForm({ ...form, control_id: event.target.value })}><option value="">No control linked</option>{controls.map(control => <option value={control.id} key={control.id}>{control.reference} · {control.title}</option>)}</select></label><label>Linked risk<select value={form.risk_id} onChange={event => setForm({ ...form, risk_id: event.target.value })}><option value="">No risk linked</option>{risks.map(risk => <option value={risk.id} key={risk.id}>#{risk.id} · {risk.title}</option>)}</select></label></div><label>Remediation plan<textarea rows="3" value={form.remediation_plan} onChange={event => setForm({ ...form, remediation_plan: event.target.value })} /></label>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setModal(false)}>Cancel</button><button className="primary-button" disabled={saving}><Save size={15} />{saving ? 'Saving…' : 'Save finding'}</button></div></form></div>}
  </>
}

export function EvidencePage({ evidence, controls, findings, canWrite, canDelete, onChanged }) {
  const [query, setQuery] = useState('')
  const [file, setFile] = useState(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [controlId, setControlId] = useState('')
  const [findingId, setFindingId] = useState('')
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const shown = useMemo(() => evidence.filter(item => [item.title, item.original_filename, item.description].join(' ').toLowerCase().includes(query.toLowerCase())), [evidence, query])
  function clearForm() { setFile(null); setTitle(''); setDescription(''); setControlId(''); setFindingId(''); setEditing(null); setError('') }
  function edit(item) { setEditing(item); setTitle(item.title); setDescription(item.description || ''); setControlId(item.control_id || ''); setFindingId(item.finding_id || ''); setFile(null); setError('') }
  async function submit(event) {
    event.preventDefault(); setSaving(true); setError('')
    try {
      let response
      if (editing) {
        response = await apiFetch(`/api/evidence/${editing.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, description, control_id: controlId ? Number(controlId) : null, finding_id: findingId ? Number(findingId) : null }) })
      } else {
        if (!file) throw Error('Choose a file to upload.')
        const data = new FormData(); data.append('file', file); data.append('title', title); data.append('description', description); if (controlId) data.append('control_id', controlId); if (findingId) data.append('finding_id', findingId)
        response = await apiFetch('/api/evidence', { method: 'POST', body: data })
      }
      if (!response.ok) throw Error(await errorMessage(response))
      clearForm(); await onChanged()
    } catch (requestError) { setError(requestError.message) } finally { setSaving(false) }
  }
  async function remove(item) {
    if (!confirm(`Delete evidence file: ${item.original_filename}?`)) return
    const response = await apiFetch(`/api/evidence/${item.id}`, { method: 'DELETE' })
    if (response.ok) await onChanged(); else setError('Could not delete this evidence file.')
  }
  return <>
    <div className="welcome-row"><div><div className="eyebrow">DOCUMENTATION · SUPPORTING RECORDS</div><h1>Evidence repository</h1><p className="muted">Store evidence files and link them to controls and audit findings.</p></div></div>
    <div className="evidence-layout">{canWrite && <section className="panel evidence-upload-panel"><div className="evidence-form-title"><span className="evidence-form-icon"><UploadCloud size={18} /></span><div><h2>{editing ? 'Edit evidence details' : 'Add evidence'}</h2><p className="muted">PDF, text, CSV, image, Word, Excel, or PowerPoint · up to 20 MB</p></div></div><form className="evidence-form" onSubmit={submit}>{!editing && <label>Evidence file<input type="file" required accept=".pdf,.txt,.csv,.png,.jpg,.jpeg,.docx,.xlsx,.pptx" onChange={event => { const chosen = event.target.files?.[0] || null; setFile(chosen); if (chosen && !title) setTitle(chosen.name.replace(/\.[^.]+$/, '')) }} /></label>}<label>Evidence title<input required minLength="3" maxLength="200" value={title} onChange={event => setTitle(event.target.value)} placeholder="e.g. Q2 access review sign-off" /></label><label>Description<textarea rows="3" value={description} onChange={event => setDescription(event.target.value)} placeholder="What does this file support?" /></label><div className="form-grid"><label>Linked control<select value={controlId} onChange={event => setControlId(event.target.value)}><option value="">No control linked</option>{controls.map(control => <option key={control.id} value={control.id}>{control.reference} · {control.title}</option>)}</select></label><label>Linked finding<select value={findingId} onChange={event => setFindingId(event.target.value)}><option value="">No finding linked</option>{findings.map(item => <option key={item.id} value={item.id}>{item.reference} · {item.title}</option>)}</select></label></div>{error && <div className="form-error" role="alert">{error}</div>}<div className="evidence-form-actions">{editing && <button type="button" className="outline-button" onClick={clearForm}>Cancel edit</button>}<button className="primary-button" disabled={saving}><Save size={15} />{saving ? 'Saving…' : editing ? 'Save details' : 'Upload evidence'}</button></div></form></section>}
      <section className="panel register-panel evidence-library"><div className="panel-heading"><div><h3>Evidence files</h3><p className="muted">{shown.length} of {evidence.length} records</p></div><button className="outline-button" onClick={onChanged}><RefreshCw size={14} /> Refresh</button></div><div className="filters"><div className="search-field"><Search size={16} /><input aria-label="Search evidence" placeholder="Search evidence files" value={query} onChange={event => setQuery(event.target.value)} /></div></div><div className="table-wrap"><table className="phase4-table"><thead><tr><th>EVIDENCE</th><th>LINKED TO</th><th>FILE SIZE</th><th>UPLOADED</th><th>ACTIONS</th></tr></thead><tbody>{shown.map(item => <tr key={item.id}><td><div className="evidence-file-label"><span className="evidence-file-icon"><FileText size={16} /></span><div><strong>{item.title}</strong><small>{item.original_filename}</small></div></div><small>{item.description}</small></td><td>{controls.find(control => control.id === item.control_id)?.reference || '—'}{item.finding_id && <small>{findings.find(finding => finding.id === item.finding_id)?.reference || 'Finding removed'}</small>}</td><td>{formatBytes(item.size_bytes)}</td><td>{item.uploaded_at ? new Date(item.uploaded_at).toLocaleDateString() : '—'}</td><td><div className="row-actions"><a className="evidence-download" href={`/api/evidence/${item.id}/download`} aria-label={`Download ${item.original_filename}`} title="Download"><Download size={15} /></a>{canWrite && <button type="button" onClick={() => edit(item)} aria-label={`Edit ${item.title}`}><Pencil size={15} /></button>}{canDelete && <button type="button" onClick={() => remove(item)} aria-label={`Delete ${item.title}`}><Trash2 size={15} /></button>}</div></td></tr>)}{!shown.length && <tr><td colSpan="5"><div className="table-empty"><strong>{evidence.length ? 'No matching evidence' : 'No evidence uploaded yet'}</strong><p>{canWrite ? 'Upload an evidence file and optionally link it to a control or finding.' : 'No evidence matches your view.'}</p></div></td></tr>}</tbody></table></div></section></div>
  </>
}

export function ReportsPage() {
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true); setError('')
    try { const response = await apiFetch('/api/reports/summary'); if (!response.ok) throw Error(await errorMessage(response)); setSummary(await response.json()) }
    catch (requestError) { setError(requestError.message) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])
  const exports = [['risks', 'Risk register', 'Risk assessments, owners, ratings, and treatment plans.'], ['controls', 'ITGC controls', 'Control inventory, assessments, and evidence requirements.'], ['findings', 'Audit findings', 'Severity, remediation, linked records, and due dates.'], ['evidence', 'Evidence index', 'Evidence metadata and links. Files are not embedded in this CSV.']]
  return <>
    <div className="welcome-row"><div><div className="eyebrow">REPORTING · EXPORTS</div><h1>Reports</h1><p className="muted">Review current GRC inventory totals and export records for analysis.</p></div><button className="outline-button" onClick={load}><RefreshCw size={14} /> Refresh summary</button></div>
    {error && <div className="form-error" role="alert">{error}</div>}
    {summary && <><div className="report-summary-grid">{[['Risks', summary.risks.total, `${summary.risks.open} open · ${summary.risks.high_or_critical} high or critical`], ['Controls', summary.controls.total, `${summary.controls.assessed} assessed · ${summary.controls.not_assessed} not assessed`], ['Findings', summary.findings.total, `${summary.findings.open} open · ${summary.findings.overdue} overdue`], ['Evidence', summary.evidence.total, 'Files in evidence repository']].map(([label, value, note]) => <article className="report-summary-card" key={label}><span>{label}</span><strong>{loading ? '…' : value}</strong><small>{note}</small></article>)}</div><section className="panel report-export-panel"><div className="panel-heading"><div><h2>Export registers</h2><p className="muted">CSV downloads include current records and can be opened in spreadsheet software.</p></div></div><div className="report-export-grid">{exports.map(([dataset, title, description]) => <article className="report-export-card" key={dataset}><span className="report-export-icon"><FileText size={18} /></span><div><h3>{title}</h3><p>{description}</p><a className="outline-button" href={`/api/reports/export?dataset=${dataset}`} download><Download size={14} /> Export CSV</a></div></article>)}</div></section></>}
  </>
}
