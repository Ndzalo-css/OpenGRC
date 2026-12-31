import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Download, FileText, Pencil, Plus, RefreshCw, Save, Search, Trash2, UploadCloud, X, ExternalLink } from 'lucide-react'
import { apiFetch } from './api'
import { UserPicker } from './UserPicker'
import { useConfirmDialog } from './ConfirmDialog'

const findingStatuses = ['Open', 'In Progress', 'Remediated', 'Closed']
const severities = ['Low', 'Medium', 'High', 'Critical']
const blankFinding = { reference: '', title: '', description: '', live_document: '', audit_source: '', audit_period: '', criteria: '', cause: '', impact: '', recommendation: '', management_response: '', department_id: '', severity: 'Medium', status: 'Open', owner: '', assignee_ids: [], actions: [], risk_ids: [], control_ids: [], remediation_plan: '', due_date: '', review_status: 'Not Submitted', reviewer_email: '', review_notes: '', control_id: '', risk_id: '' }
const errorMessage = async response => {
  try { const body = await response.json(); return typeof body.detail === 'string' ? body.detail : 'Please review the form fields.' }
  catch { return 'The request could not be completed.' }
}
const formatBytes = bytes => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`

export function FindingsPage({ findings, controls, risks, departments = [], canWrite, canCreate = false, canAssignReview, reviewers = [], assignees = [], canDelete, onChanged, searchTerm = '' }) {
  const confirmDialog = useConfirmDialog()
  const [query, setQuery] = useState('')
  useEffect(() => { setQuery(searchTerm) }, [searchTerm])
  const [statusFilter, setStatusFilter] = useState('All')
  const [modal, setModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(blankFinding)
  const [riskLinkQuery, setRiskLinkQuery] = useState('')
  const [controlLinkQuery, setControlLinkQuery] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [sourceFile, setSourceFile] = useState(null)
  const [documentVersion, setDocumentVersion] = useState(0)
  const [documentVersions, setDocumentVersions] = useState([])
  const [compareVersion, setCompareVersion] = useState(null)
  const [documentNotice, setDocumentNotice] = useState('')
  const [documentConflict, setDocumentConflict] = useState(null)
  const [documentReady, setDocumentReady] = useState(false)
  const documentVersionRef = useRef(0)
  const savedDocumentRef = useRef(null)
  const liveDocumentRef = useRef(form.live_document)
  liveDocumentRef.current = form.live_document
  const shown = useMemo(() => findings.filter(item => (statusFilter === 'All' || item.status === statusFilter) && [item.reference, item.title, item.owner, item.description].join(' ').toLowerCase().includes(query.toLowerCase())), [findings, query, statusFilter])
  const matchingRiskLinks = useMemo(() => { const term = riskLinkQuery.trim().toLowerCase(); return risks.filter(risk => !term || [risk.title, risk.owner, risk.category, risk.description, `risk-${risk.id}`].join(' ').toLowerCase().includes(term)) }, [risks, riskLinkQuery])
  const matchingControlLinks = useMemo(() => { const term = controlLinkQuery.trim().toLowerCase(); return controls.filter(control => !term || [control.reference, control.title, control.owner, control.classification, control.description].join(' ').toLowerCase().includes(term)) }, [controls, controlLinkQuery])
  function openNew() { setEditing(null); setForm({ ...blankFinding, department_id: departments.length === 1 ? String(departments[0].id) : '' }); setRiskLinkQuery(''); setControlLinkQuery(''); setSourceFile(null); setError(''); setModal(true) }
  function openEdit(item) { setEditing(item.id); setForm({ ...item, department_id: item.department_id ? String(item.department_id) : '', assignee_ids: item.assignee_ids || [], actions: item.actions || [], risk_ids: item.risk_ids || (item.risk_id ? [item.risk_id] : []), control_ids: item.control_ids || (item.control_id ? [item.control_id] : []), due_date: item.due_date || '', control_id: '', risk_id: '' }); setRiskLinkQuery(''); setControlLinkQuery(''); setSourceFile(null); setDocumentReady(false); setDocumentVersions([]); setCompareVersion(null); setDocumentConflict(null); setDocumentNotice(''); setError(''); setModal(true) }
  useEffect(() => {
    if (!modal || !editing) { documentVersionRef.current = 0; savedDocumentRef.current = null; return }
    let active = true
    async function refreshDocument(initial = false) {
      try {
        const response = await apiFetch(`/api/findings/${editing}/document`)
        if (!response.ok) return
        const remote = await response.json()
        if (!active) return
        if (initial) {
          documentVersionRef.current = remote.version
          savedDocumentRef.current = remote.content
          setDocumentVersion(remote.version)
          setDocumentReady(true)
          setForm(current => ({ ...current, live_document: remote.content }))
          const versionsResponse = await apiFetch(`/api/findings/${editing}/document/versions`)
          if (versionsResponse.ok && active) setDocumentVersions(await versionsResponse.json())
        } else if (remote.version > documentVersionRef.current) {
          if (liveDocumentRef.current === savedDocumentRef.current) {
            documentVersionRef.current = remote.version
            savedDocumentRef.current = remote.content
            setDocumentVersion(remote.version)
            setForm(current => ({ ...current, live_document: remote.content }))
            setDocumentNotice('Updated from another editor.')
          } else {
            setDocumentConflict(remote)
          }
        }
      } catch { if (active) setDocumentNotice('Could not sync the shared document. Your text remains here.') }
    }
    refreshDocument(true)
    const timer = window.setInterval(() => refreshDocument(false), 2500)
    return () => { active = false; window.clearInterval(timer) }
  }, [modal, editing])
  useEffect(() => {
    if (!modal || !editing || !documentReady || savedDocumentRef.current === form.live_document) return
    const content = form.live_document || ''
    const timer = window.setTimeout(async () => {
      try {
        const response = await apiFetch(`/api/findings/${editing}/document`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, base_version: documentVersionRef.current }) })
        if (!response.ok) {
          if (response.status === 409) { const body = await response.json(); setDocumentConflict(body.detail); setDocumentNotice('Another editor saved first. Your draft is preserved below.') }
          else setDocumentNotice('Autosave failed. Use Save finding to retry.')
          return
        }
        const result = await response.json()
        documentVersionRef.current = result.version
        savedDocumentRef.current = content
        setDocumentVersion(result.version)
        setDocumentNotice(`Saved version ${result.version}.`)
        const versionsResponse = await apiFetch(`/api/findings/${editing}/document/versions`)
        if (versionsResponse.ok) setDocumentVersions(await versionsResponse.json())
      } catch { setDocumentNotice('Autosave failed. Use Save finding to retry.') }
    }, 900)
    return () => window.clearTimeout(timer)
  }, [modal, editing, form.live_document, documentReady, documentConflict])
  async function save(event) {
    event.preventDefault(); setSaving(true); setError('')
    if (documentConflict) { setSaving(false); setError('Resolve the shared document conflict before saving this finding.'); return }
    if (canAssignReview && !(form.assignee_ids || []).length) { setSaving(false); setError('Assign this finding to at least one person before publishing.'); return }
    if ((form.actions || []).some(action => !action.owner_user_id)) { setSaving(false); setError('Choose an owner for each remediation action.'); return }
    const payload = { ...form, department_id: form.department_id ? Number(form.department_id) : null, control_id: form.control_id ? Number(form.control_id) : null, risk_id: form.risk_id ? Number(form.risk_id) : null, due_date: form.due_date || null, actions: (form.actions || []).map(action => ({ ...action, owner_user_id: action.owner_user_id ? Number(action.owner_user_id) : null, due_date: action.due_date || null })) }
    if (!editing && !payload.live_document.trim()) payload.live_document = `Finding ${form.reference}\n${form.title}\n\nAuditor's observation\n${form.description || 'Add the auditorâ€™s observation here.'}\n\nResponse and remediation plan\n${form.remediation_plan || 'Assigned personnel can add their response and remediation steps here.'}`
    try {
      const response = await apiFetch(editing ? `/api/findings/${editing}` : '/api/findings', { method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!response.ok) throw Error(await errorMessage(response))
      const savedFinding = await response.json()
      if (sourceFile) {
        const data = new FormData(); data.append('file', sourceFile); data.append('title', `External auditor report - ${savedFinding.reference}`); data.append('description', 'Original audit finding document'); data.append('finding_id', String(savedFinding.id))
        const upload = await apiFetch('/api/evidence', { method: 'POST', body: data })
        if (!upload.ok) { setModal(false); await onChanged(); throw Error(`Finding saved, but its source file was not attached: ${await errorMessage(upload)}`) }
      }
      setModal(false); await onChanged()
    } catch (requestError) { setError(requestError.message) } finally { setSaving(false) }
  }
  async function remove(item) {
    if (!await confirmDialog({ title: 'Delete this finding?', message: `Delete finding ${item.reference}: ${item.title}? This action cannot be undone.`, confirmLabel: 'Delete finding' })) return
    const response = await apiFetch(`/api/findings/${item.id}`, { method: 'DELETE' })
    if (response.ok) await onChanged(); else setError('Could not delete the finding.')
  }
  return <>
    <div className="welcome-row"><div><div className="eyebrow">ASSURANCE Â· REMEDIATION</div><h1>Audit findings</h1><p className="muted">Track observations, owners, due dates, and remediation progress.</p></div>{canCreate && <button className="primary-button" onClick={openNew}><Plus size={16} /> Add finding</button>}</div>
    <div className="metric-grid phase4-metrics">{[['Total findings', findings.length], ['Open', findings.filter(item => item.status === 'Open').length], ['In progress', findings.filter(item => item.status === 'In Progress').length], ['Overdue', findings.filter(item => item.due_date && item.due_date < new Date().toISOString().slice(0, 10) && !['Remediated', 'Closed'].includes(item.status)).length]].map(([label, value]) => <div className="metric-card" key={label}><div className="metric-top">{label}<AlertTriangle size={17} /></div><div className="metric-value">{value}</div></div>)}</div>
    <section className="panel register-panel"><div className="panel-heading"><div><h3>Finding register</h3><p className="muted">Showing {shown.length} of {findings.length}</p></div><button className="outline-button" onClick={onChanged}><RefreshCw size={14} /> Refresh</button></div><div className="filters"><div className="search-field"><Search size={16} /><input aria-label="Search findings" placeholder="Search findings, owners, or references" value={query} onChange={event => setQuery(event.target.value)} /></div><select aria-label="Filter findings by status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option>All</option>{findingStatuses.map(value => <option key={value}>{value}</option>)}</select></div><div className="table-wrap"><table className="phase4-table"><thead><tr><th>FINDING</th><th>SEVERITY</th><th>STATUS</th><th>OWNER</th><th>DUE DATE</th><th>LINKED RECORDS</th><th>ACTIONS</th></tr></thead><tbody>{shown.map(item => <tr key={item.id}><td><strong>{item.reference} Â· {item.title}</strong><small>{item.description || item.remediation_plan || 'No description provided'}</small></td><td><span className={`finding-severity severity-${item.severity.toLowerCase()}`}>{item.severity}</span></td><td><span className={`status-pill finding-status-${item.status.toLowerCase().replaceAll(' ', '-')}`}>{item.status}</span></td><td>{item.owner || 'Unassigned'}</td><td>{item.due_date || 'â€”'}</td><td>{[...(item.control_ids || []).map(id => controls.find(control => control.id === id)?.reference).filter(Boolean), ...(item.risk_ids || []).map(id => { const risk = risks.find(entry => entry.id === id); return risk ? `Risk: ${risk.title}` : null }).filter(Boolean)].join(', ') || 'â€”'}</td><td>{canWrite ? <div className="row-actions"><button type="button" onClick={() => openEdit(item)} aria-label={`Edit ${item.reference}`}><Pencil size={15} /></button>{canDelete && <button type="button" onClick={() => remove(item)} aria-label={`Delete ${item.reference}`}><Trash2 size={15} /></button>}</div> : <span className="muted">View only</span>}</td></tr>)}{!shown.length && <tr><td colSpan="7"><div className="table-empty"><strong>{findings.length ? 'No matching findings' : 'No audit findings recorded'}</strong><p>{canWrite ? 'Create a finding to assign an owner and remediation plan.' : 'No findings match your view.'}</p>{canCreate && <button className="primary-button" onClick={openNew}><Plus size={15} /> Add finding</button>}</div></td></tr>}</tbody></table></div></section>{error && !modal && <div className="form-error" role="alert">{error}</div>}
    {modal && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setModal(false) }}><form className="risk-modal phase4-modal" onSubmit={save}><div className="modal-heading"><div><h2>{editing ? 'Edit live finding' : 'Create live finding'}</h2><p className="muted">Assign the people involved and prepare a shared response document.</p></div><button type="button" className="icon-button" aria-label="Close dialog" onClick={() => setModal(false)}><X /></button></div><div className="form-grid"><label>Department<select required value={form.department_id} onChange={event => setForm({ ...form, department_id: event.target.value })}><option value="">Select department</option>{departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Reference<input required pattern="AF-[0-9]{3,}" title="Use a format such as AF-001" value={form.reference} onChange={event => setForm({ ...form, reference: event.target.value.toUpperCase() })} placeholder="AF-001" /></label><label>Due date<input type="date" value={form.due_date || ''} onChange={event => setForm({ ...form, due_date: event.target.value })} /></label><label>Severity<select value={form.severity} onChange={event => setForm({ ...form, severity: event.target.value })}>{severities.map(value => <option key={value}>{value}</option>)}</select></label><label>Status<select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}>{(canAssignReview ? findingStatuses : [...new Set([form.status, 'In Progress', 'Remediated'])]).map(value => <option key={value}>{value}</option>)}</select></label></div>{canAssignReview && <><label>People assigned <span className="field-hint">Select everyone responsible for responding to this finding.</span><div className="assignee-picker">{assignees.length ? assignees.map(person => <label className="assignee-option" key={person.id}><input type="checkbox" checked={(form.assignee_ids || []).includes(person.id)} onChange={event => setForm({ ...form, assignee_ids: event.target.checked ? [...(form.assignee_ids || []), person.id] : (form.assignee_ids || []).filter(id => id !== person.id) })} /><span><strong>{person.full_name}</strong><small>{person.email}</small></span></label>) : <span className="muted">No active Control Owner accounts are available. Add staff under Users first.</span>}</div></label><div className="form-grid"><UserPicker label="Assigned reviewer" people={reviewers} value={form.reviewer_email} valueKey="email" allowClear emptyLabel="No reviewer selected" onChange={reviewer_email => setForm({ ...form, reviewer_email })} /><label>Review status<input readOnly value={form.review_status || 'Not Submitted'} /></label></div></>}{!canAssignReview && form.reviewer_email && <p className="muted">Reviewer: {reviewers.find(item => item.email === form.reviewer_email)?.full_name || form.reviewer_email} - {form.review_status}</p>}<label>Finding title<input required minLength="3" maxLength="200" value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></label><label>Auditor observation<textarea rows="3" value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label><div className="form-grid"><label>Audit source<input maxLength="200" value={form.audit_source} onChange={event => setForm({ ...form, audit_source: event.target.value })} placeholder="External audit firm or internal audit" /></label><label>Audit period<input maxLength="100" value={form.audit_period} onChange={event => setForm({ ...form, audit_period: event.target.value })} placeholder="e.g. FY2026 Q2" /></label></div><label>Criteria<textarea rows="2" value={form.criteria} onChange={event => setForm({ ...form, criteria: event.target.value })} placeholder="Policy, standard, or requirement that should have been met" /></label><label>Cause<textarea rows="2" value={form.cause} onChange={event => setForm({ ...form, cause: event.target.value })} /></label><label>Impact<textarea rows="2" value={form.impact} onChange={event => setForm({ ...form, impact: event.target.value })} /></label><label>Auditor recommendation<textarea rows="2" value={form.recommendation} onChange={event => setForm({ ...form, recommendation: event.target.value })} /></label><label>Management response<textarea rows="2" value={form.management_response} onChange={event => setForm({ ...form, management_response: event.target.value })} /></label><div className="form-grid"><label>Linked controls <span className="field-hint">{(form.control_ids || []).length} selected � Search by reference, title, owner, or classification.</span><div className="search-field link-picker-search"><Search size={14} /><input aria-label="Search linked controls" placeholder="Search controls..." value={controlLinkQuery} onChange={event => setControlLinkQuery(event.target.value)} /></div><div className="assignee-picker">{matchingControlLinks.length ? matchingControlLinks.map(control => <label className="assignee-option" key={control.id}><input type="checkbox" checked={(form.control_ids || []).includes(control.id)} onChange={event => setForm({ ...form, control_ids: event.target.checked ? [...(form.control_ids || []), control.id] : form.control_ids.filter(id => id !== control.id) })} /><span><strong>{control.reference}</strong><small>{control.title}</small></span></label>) : <small className="muted link-picker-empty">No controls match your search.</small>}</div></label><label>Linked risks <span className="field-hint">{(form.risk_ids || []).length} selected � Search by title, owner, category, or risk ID.</span><div className="search-field link-picker-search"><Search size={14} /><input aria-label="Search linked risks" placeholder="Search risks..." value={riskLinkQuery} onChange={event => setRiskLinkQuery(event.target.value)} /></div><div className="assignee-picker">{matchingRiskLinks.length ? matchingRiskLinks.map(risk => <label className="assignee-option" key={risk.id}><input type="checkbox" checked={(form.risk_ids || []).includes(risk.id)} onChange={event => setForm({ ...form, risk_ids: event.target.checked ? [...(form.risk_ids || []), risk.id] : form.risk_ids.filter(id => id !== risk.id) })} /><span><strong>{risk.title}</strong><small>{risk.owner || "Unassigned owner"}</small></span></label>) : <small className="muted link-picker-empty">No risks match your search.</small>}</div></label></div><label>Shared response document<textarea className="live-document-editor" rows="12" value={form.live_document || ''} onChange={event => setForm({ ...form, live_document: event.target.value })} placeholder="Add the response document content here. Assigned personnel can continue editing it from their accounts." /><span className="field-hint">Shared document Â· version {documentVersion} Â· updates sync every few seconds and autosave.</span>{documentNotice && <small className="field-hint" role="status">{documentNotice}</small>}{documentConflict && <div className="document-conflict" role="alert"><span>Another editor has a newer version. Your draft is preserved.</span><button type="button" className="outline-button" onClick={() => { documentVersionRef.current = documentConflict.version; savedDocumentRef.current = documentConflict.content; setDocumentVersion(documentConflict.version); setForm(current => ({ ...current, live_document: documentConflict.content })); setDocumentConflict(null) }}>Load latest</button><button type="button" className="outline-button" onClick={() => { documentVersionRef.current = documentConflict.version; setDocumentVersion(documentConflict.version); setDocumentConflict(null) }}>Keep my draft</button></div>}{documentVersions.length > 0 && <details className="document-history"><summary>Version history ({documentVersions.length})</summary>{documentVersions.slice(0, 12).map(version => <div key={version.id}><span>v{version.version_number} Â· {version.editor_name} Â· {version.created_at ? new Date(version.created_at).toLocaleString() : ''}</span><button type="button" className="outline-button" onClick={() => setCompareVersion(version)}>Compare</button><button type="button" className="outline-button" onClick={() => { setForm(current => ({ ...current, live_document: version.content })); setDocumentNotice(`Restoring version ${version.version_number} as a new version.`) }}>Restore</button></div>)}</details>}{compareVersion && <div className="document-compare"><div className="document-compare-heading"><strong>Version {compareVersion.version_number} compared with current draft</strong><button type="button" className="outline-button" onClick={() => setCompareVersion(null)}>Close comparison</button></div><div><pre>{compareVersion.content}</pre><pre>{form.live_document}</pre></div></div>}</label><label>Auditor's original document<input type="file" accept=".pdf,.txt,.csv,.png,.jpg,.jpeg,.docx,.xlsx,.pptx" onChange={event => setSourceFile(event.target.files?.[0] || null)} /><span className="field-hint">Kept as an attached source file; the shared response above is edited in Khula Control Point.</span></label><label>Remediation plan<textarea rows="3" value={form.remediation_plan} onChange={event => setForm({ ...form, remediation_plan: event.target.value })} /></label><section className="finding-actions-editor"><div className="panel-heading"><div><strong>Remediation actions</strong><p className="muted">Give each action its own owner and due date.</p></div><button type="button" className="outline-button" onClick={() => setForm({ ...form, actions: [...(form.actions || []), { title: "", description: "", owner_user_id: "", owner: "", due_date: "", status: "Open" }] })}><Plus size={14} /> Add action</button></div>{(form.actions || []).map((action, index) => <div className="finding-action-edit" key={action.id || index}><label>Action<input required minLength="3" value={action.title} onChange={event => setForm({ ...form, actions: form.actions.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item) })} /></label><UserPicker label="Action owner" people={assignees} value={action.owner_user_id} onChange={owner_user_id => { const person = assignees.find(item => item.id === Number(owner_user_id)); setForm({ ...form, actions: form.actions.map((item, itemIndex) => itemIndex === index ? { ...item, owner_user_id, owner: person?.full_name || "" } : item) }) }} /><label>Due date<input required type="date" value={action.due_date || ""} onChange={event => setForm({ ...form, actions: form.actions.map((item, itemIndex) => itemIndex === index ? { ...item, due_date: event.target.value } : item) })} /></label><label>Status<select value={action.status || "Open"} onChange={event => setForm({ ...form, actions: form.actions.map((item, itemIndex) => itemIndex === index ? { ...item, status: event.target.value } : item) })}>{["Open", "In Progress", "Complete"].map(value => <option key={value}>{value}</option>)}</select></label><button type="button" className="outline-button" onClick={() => setForm({ ...form, actions: form.actions.filter((item, itemIndex) => itemIndex !== index) })}>Remove action</button></div>)}</section>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => setModal(false)}>Cancel</button><button className="primary-button" disabled={saving}><Save size={15} />{saving ? 'Savingâ€¦' : 'Save and publish'}</button></div></form></div>}
  </>
}

function EvidenceDocumentEditor({ item, onClose }) {
  const editorNode = useRef(null)
  const editorRef = useRef(null)
  const [error, setError] = useState('')
  const [versions, setVersions] = useState([])
  useEffect(() => {
    let active = true
    async function mount() {
      try {
        const [configResponse, versionsResponse] = await Promise.all([
          apiFetch(`/api/evidence/${item.id}/editor-config`),
          apiFetch(`/api/evidence/${item.id}/versions`),
        ])
        if (!configResponse.ok) throw Error(await errorMessage(configResponse))
        const result = await configResponse.json()
        if (versionsResponse.ok) setVersions(await versionsResponse.json())
        const scriptUrl = `${result.document_server_url}/web-apps/apps/api/documents/api.js`
        if (!window.DocsAPI) await new Promise((resolve, reject) => {
          const existing = document.querySelector(`script[src="${scriptUrl}"]`)
          if (existing) { existing.addEventListener('load', resolve, { once: true }); existing.addEventListener('error', reject, { once: true }); return }
          const script = document.createElement('script'); script.src = scriptUrl; script.onload = resolve; script.onerror = reject; document.body.appendChild(script)
        })
        if (!active) return
        editorRef.current = new window.DocsAPI.DocEditor(`opengrc-document-${item.id}`, { ...result.config, events: { onError: event => setError(event?.data?.errorDescription || 'The document editor reported an error.') } })
      } catch (requestError) { if (active) setError(requestError.message || 'Could not connect to the document editor.') }
    }
    mount()
    return () => { active = false; editorRef.current?.destroyEditor?.(); editorRef.current = null }
  }, [item.id])
  return <div className="doc-editor-backdrop" role="dialog" aria-modal="true" aria-label={`Edit ${item.original_filename}`}><section className="doc-editor-window"><header className="doc-editor-header"><div><strong>{item.original_filename}</strong><small>Shared editing Â· changes are saved to Khula Control Point</small></div><button className="icon-button" aria-label="Close editor" onClick={onClose}><X /></button></header>{error && <div className="form-error doc-editor-error" role="alert">{error}</div>}<div className="doc-editor-canvas" id={`opengrc-document-${item.id}`} ref={editorNode} />{versions.length > 0 && <details className="doc-editor-history"><summary>Saved versions ({versions.length})</summary>{versions.map(version => <div key={version.id || 'source'}><span>Version {version.version_number} Â· {version.editor_name || 'Original upload'} Â· {version.created_at ? new Date(version.created_at).toLocaleString() : 'Date unavailable'}{version.current ? ' Â· Current' : ''}</span>{version.id && <a href={`/api/evidence/${item.id}/versions/${version.id}/download`}><Download size={13} /> Download</a>}</div>)}</details>}</section></div>
}

export function EvidencePage({ evidence, controls, findings, departments = [], selectedDepartmentId = 'All', canWrite, canDelete, onChanged }) {
  const confirmDialog = useConfirmDialog()
  const [query, setQuery] = useState('')
  const [file, setFile] = useState(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [controlId, setControlId] = useState('')
  const [findingId, setFindingId] = useState('')
  const [departmentId, setDepartmentId] = useState(selectedDepartmentId !== 'All' ? selectedDepartmentId : departments.length === 1 ? String(departments[0].id) : '')
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [documentToEdit, setDocumentToEdit] = useState(null)
  const shown = useMemo(() => evidence.filter(item => [item.title, item.original_filename, item.description].join(' ').toLowerCase().includes(query.toLowerCase())), [evidence, query])
  useEffect(() => { if (!editing) setDepartmentId(selectedDepartmentId !== 'All' ? selectedDepartmentId : departments.length === 1 ? String(departments[0].id) : '') }, [selectedDepartmentId, departments, editing])
  function clearForm() { setFile(null); setTitle(''); setDescription(''); setControlId(''); setFindingId(''); setDepartmentId(selectedDepartmentId !== 'All' ? selectedDepartmentId : departments.length === 1 ? String(departments[0].id) : ''); setEditing(null); setError('') }
  function edit(item) { setEditing(item); setTitle(item.title); setDescription(item.description || ''); setControlId(item.control_id || ''); setFindingId(item.finding_id || ''); setDepartmentId(item.department_id ? String(item.department_id) : ''); setFile(null); setError('') }
  async function submit(event) {
    event.preventDefault(); setSaving(true); setError('')
    try {
      let response
      if (editing) {
        response = await apiFetch(`/api/evidence/${editing.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, description, control_id: controlId ? Number(controlId) : null, finding_id: findingId ? Number(findingId) : null, department_id: departmentId ? Number(departmentId) : null }) })
      } else {
        if (!file) throw Error('Choose a file to upload.')
        const data = new FormData(); data.append('file', file); data.append('title', title); data.append('description', description); if (controlId) data.append('control_id', controlId); if (findingId) data.append('finding_id', findingId); if (departmentId) data.append('department_id', departmentId)
        response = await apiFetch('/api/evidence', { method: 'POST', body: data })
      }
      if (!response.ok) throw Error(await errorMessage(response))
      clearForm(); await onChanged()
    } catch (requestError) { setError(requestError.message) } finally { setSaving(false) }
  }
  async function remove(item) {
    if (!await confirmDialog({ title: 'Delete this evidence file?', message: `Delete evidence file: ${item.original_filename}? This action cannot be undone.`, confirmLabel: 'Delete evidence' })) return
    const response = await apiFetch(`/api/evidence/${item.id}`, { method: 'DELETE' })
    if (response.ok) await onChanged(); else setError('Could not delete this evidence file.')
  }
  return <>
    <div className="welcome-row"><div><div className="eyebrow">DOCUMENTATION Â· SUPPORTING RECORDS</div><h1>Evidence repository</h1><p className="muted">Store evidence files and link them to controls and audit findings.</p></div></div>
    <div className="evidence-layout">{canWrite && <section className="panel evidence-upload-panel"><div className="evidence-form-title"><span className="evidence-form-icon"><UploadCloud size={18} /></span><div><h2>{editing ? 'Edit evidence details' : 'Add evidence'}</h2><p className="muted">PDF, text, CSV, image, Word, Excel, or PowerPoint Â· up to 20 MB</p></div></div><form className="evidence-form" onSubmit={submit}>{!editing && <label>Evidence file<input type="file" required accept=".pdf,.txt,.csv,.png,.jpg,.jpeg,.docx,.xlsx,.pptx" onChange={event => { const chosen = event.target.files?.[0] || null; setFile(chosen); if (chosen && !title) setTitle(chosen.name.replace(/\.[^.]+$/, '')) }} /></label>}<label>Evidence title<input required minLength="3" maxLength="200" value={title} onChange={event => setTitle(event.target.value)} placeholder="e.g. Q2 access review sign-off" /></label><label>Description<textarea rows="3" value={description} onChange={event => setDescription(event.target.value)} placeholder="What does this file support?" /></label><label>Department<select value={departmentId} onChange={event => setDepartmentId(event.target.value)} disabled={Boolean(controlId || findingId)}><option value="">Organisation-wide evidence</option>{departments.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}</select><small className="field-hint">Linked evidence inherits the control or finding department.</small></label><div className="form-grid"><label>Linked control<select value={controlId} onChange={event => setControlId(event.target.value)}><option value="">No control linked</option>{controls.map(control => <option key={control.id} value={control.id}>{control.reference} Â· {control.title}</option>)}</select></label><label>Linked finding<select value={findingId} onChange={event => setFindingId(event.target.value)}><option value="">No finding linked</option>{findings.map(item => <option key={item.id} value={item.id}>{item.reference} Â· {item.title}</option>)}</select></label></div>{error && <div className="form-error" role="alert">{error}</div>}<div className="evidence-form-actions">{editing && <button type="button" className="outline-button" onClick={clearForm}>Cancel edit</button>}<button className="primary-button" disabled={saving}><Save size={15} />{saving ? 'Savingâ€¦' : editing ? 'Save details' : 'Upload evidence'}</button></div></form></section>}
      <section className="panel register-panel evidence-library"><div className="panel-heading"><div><h3>Evidence files</h3><p className="muted">{shown.length} of {evidence.length} records</p></div><button className="outline-button" onClick={onChanged}><RefreshCw size={14} /> Refresh</button></div><div className="filters"><div className="search-field"><Search size={16} /><input aria-label="Search evidence" placeholder="Search evidence files" value={query} onChange={event => setQuery(event.target.value)} /></div></div><div className="table-wrap"><table className="phase4-table"><thead><tr><th>EVIDENCE</th><th>DEPARTMENT</th><th>LINKED TO</th><th>FILE SIZE</th><th>UPLOADED</th><th>ACTIONS</th></tr></thead><tbody>{shown.map(item => <tr key={item.id}><td><div className="evidence-file-label"><span className="evidence-file-icon"><FileText size={16} /></span><div><strong>{item.title}</strong><small>{item.original_filename}</small></div></div><small>{item.description}</small></td><td>{departments.find(department => department.id === item.department_id)?.name || 'Organisation-wide'}</td><td>{controls.find(control => control.id === item.control_id)?.reference || 'â€”'}{item.finding_id && <small>{findings.find(finding => finding.id === item.finding_id)?.reference || 'Finding removed'}</small>}</td><td>{formatBytes(item.size_bytes)}</td><td>{item.uploaded_at ? new Date(item.uploaded_at).toLocaleDateString() : 'â€”'}</td><td><div className="row-actions"><a className="evidence-download" href={`/api/evidence/${item.id}/download`} aria-label={`Download ${item.original_filename}`} title="Download"><Download size={15} /></a>{canWrite && ['.docx', '.pdf'].includes(item.original_filename.slice(item.original_filename.lastIndexOf('.')).toLowerCase()) && <button type="button" onClick={() => setDocumentToEdit(item)} aria-label={`Open editor for ${item.original_filename}`} title="Edit in Khula Control Point"><ExternalLink size={15} /></button>}{canWrite && <button type="button" onClick={() => edit(item)} aria-label={`Edit details for ${item.title}`}><Pencil size={15} /></button>}{canDelete && <button type="button" onClick={() => remove(item)} aria-label={`Delete ${item.title}`}><Trash2 size={15} /></button>}</div></td></tr>)}{!shown.length && <tr><td colSpan="6"><div className="table-empty"><strong>{evidence.length ? 'No matching evidence' : 'No evidence uploaded yet'}</strong><p>{canWrite ? 'Upload an evidence file and optionally link it to a control or finding.' : 'No evidence matches your view.'}</p></div></td></tr>}</tbody></table></div></section></div>
    {documentToEdit && <EvidenceDocumentEditor item={documentToEdit} onClose={() => { setDocumentToEdit(null); onChanged() }} />}
  </>
}

export function ReportsPage({ departments = [], departmentId = 'All' }) {
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true); setError('')
    try { const scope = departmentId === 'All' ? '' : `?department_id=${encodeURIComponent(departmentId)}`; const response = await apiFetch(`/api/reports/summary${scope}`); if (!response.ok) throw Error(await errorMessage(response)); setSummary(await response.json()) }
    catch (requestError) { setError(requestError.message) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [departmentId])
  const reportScope = departmentId === 'All' ? '' : `department_id=${encodeURIComponent(departmentId)}`
  const scopedUrl = path => `${path}${reportScope ? `${path.includes('?') ? '&' : '?'}${reportScope}` : ''}`
  const exports = [['risks', 'Risk register', 'Risk assessments, owners, ratings, and treatment plans.'], ['controls', 'ITGC controls', 'Control inventory, assessments, and evidence requirements.'], ['findings', 'Audit findings', 'Severity, remediation, linked records, and due dates.'], ['evidence', 'Evidence index', 'Evidence metadata and links. Files are not embedded in this CSV.']]
  return <>
    <div className="welcome-row"><div><div className="eyebrow">REPORTING Â· EXPORTS</div><h1>Reports</h1><p className="muted">Review {departmentId === 'All' ? 'available' : departments.find(item => String(item.id) === String(departmentId))?.name || 'department'} GRC inventory totals and export records for analysis.</p></div><button className="outline-button" onClick={load}><RefreshCw size={14} /> Refresh summary</button></div>
    {error && <div className="form-error" role="alert">{error}</div>}
    {summary && <><div className="report-summary-grid">{[['Risks', summary.risks.total, `${summary.risks.open} open Â· ${summary.risks.high_or_very_high} high or very high`], ['Controls', summary.controls.total, `${summary.controls.assessed} assessed Â· ${summary.controls.not_assessed} not assessed`], ['Findings', summary.findings.total, `${summary.findings.open} open Â· ${summary.findings.overdue} overdue`], ['Evidence', summary.evidence.total, 'Files in evidence repository']].map(([label, value, note]) => <article className="report-summary-card" key={label}><span>{label}</span><strong>{loading ? 'â€¦' : value}</strong><small>{note}</small></article>)}</div><section className="panel report-export-panel"><div className="panel-heading"><div><h2>Export registers</h2><p className="muted">CSV downloads include the selected department scope. The audit pack is formatted for printing or saving as PDF.</p></div><a className="primary-button" href={scopedUrl('/api/reports/audit-pack')} target="_blank" rel="noreferrer"><FileText size={14} /> Open audit pack</a></div><div className="report-export-grid">{exports.map(([dataset, title, description]) => <article className="report-export-card" key={dataset}><span className="report-export-icon"><FileText size={18} /></span><div><h3>{title}</h3><p>{description}</p><a className="outline-button" href={scopedUrl(`/api/reports/export?dataset=${dataset}`)} download><Download size={14} /> Export CSV</a></div></article>)}</div></section></>}
  </>
}
