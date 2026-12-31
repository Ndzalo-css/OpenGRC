import { useState } from 'react'
import { AlertTriangle, Check, ClipboardCheck, Clock3, Eye, FileText, RefreshCw, Send, X } from 'lucide-react'
import { apiFetch } from './api'

async function workflowError(response, fallback) {
  const body = await response.text()
  try {
    const parsed = JSON.parse(body)
    if (typeof parsed.detail === 'string') return parsed.detail
  } catch { /* Non-JSON server responses get a readable fallback below. */ }
  if (response.status >= 500) return `${fallback} (server error ${response.status}).`
  return body.trim().slice(0, 500) || fallback
}

export function WorkflowPage({ tasks, onRefresh, onNavigate, onSelectTask, canReview, departments = [] }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [reviewTask, setReviewTask] = useState(null)
  const [reviewRisk, setReviewRisk] = useState(null)
  const [reviewLoading, setReviewLoading] = useState(false)
  const [reviewDecision, setReviewDecision] = useState('')
  const [reviewNotes, setReviewNotes] = useState('')
  const [reassessmentTask, setReassessmentTask] = useState(null)
  const [reassessmentRisk, setReassessmentRisk] = useState(null)
  const [reassessmentHistory, setReassessmentHistory] = useState([])
  const [reassessmentForm, setReassessmentForm] = useState({ residual_likelihood: '', residual_impact: '', notes: '', next_reassessment_date: '' })
  const [reassessmentLoading, setReassessmentLoading] = useState(false)
  async function openReview(task, initialDecision = '') {
    setReviewTask(task); setReviewRisk(null); setReviewDecision(initialDecision); setReviewNotes(''); setError('')
    if (task.entity !== 'risk') { setReviewRisk({ generic: true }); return }
    setReviewLoading(true)
    try {
      const response = await apiFetch(`/api/risks/${task.entity_id}`)
      if (!response.ok) throw Error(await workflowError(response, 'Could not load the risk for review.'))
      setReviewRisk(await response.json())
    } catch (requestError) { setError(requestError.message); setReviewTask(null) } finally { setReviewLoading(false) }
  }
  async function decide(task, decision) {
    const notes = reviewNotes.trim()
    if (decision === 'Changes Requested' && !notes) { setError('Add a note explaining the requested changes.'); return }
    setBusy(task.id); setError('')
    try {
      const response = await apiFetch(`/api/workflow/${task.entity}/${task.entity_id}/decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision, notes }) })
      if (!response.ok) throw Error(await workflowError(response, 'Could not save the review decision.'))
      setReviewTask(null); setReviewRisk(null); setReviewDecision(''); setReviewNotes(''); await onRefresh()
    } catch (requestError) { setError(requestError.message) } finally { setBusy('') }
  }
  async function openReassessment(task) {
    setReassessmentTask(task); setReassessmentRisk(null); setReassessmentHistory([]); setError(''); setReassessmentLoading(true)
    try {
      const [riskResponse, historyResponse] = await Promise.all([
        apiFetch(`/api/risks/${task.entity_id}`),
        apiFetch(`/api/risks/${task.entity_id}/reassessments`),
      ])
      if (!riskResponse.ok) throw Error(await workflowError(riskResponse, 'Could not load the risk for reassessment.'))
      if (!historyResponse.ok) throw Error(await workflowError(historyResponse, 'Could not load reassessment history.'))
      const risk = await riskResponse.json()
      setReassessmentRisk(risk)
      setReassessmentHistory(await historyResponse.json())
      setReassessmentForm({ residual_likelihood: risk.residual_likelihood || '', residual_impact: risk.residual_impact || '', notes: '', next_reassessment_date: '' })
    } catch (requestError) { setError(requestError.message); setReassessmentTask(null) } finally { setReassessmentLoading(false) }
  }
  async function submitReassessment() {
    if (!reassessmentTask) return
    const notes = reassessmentForm.notes.trim()
    if (!reassessmentForm.residual_likelihood || !reassessmentForm.residual_impact) { setError('Enter both residual likelihood and impact.'); return }
    if (notes.length < 10) { setError('Add reassessment notes with at least 10 characters.'); return }
    if (!reassessmentForm.next_reassessment_date) { setError('Choose the next reassessment date.'); return }
    setBusy(reassessmentTask.id); setError('')
    try {
      const response = await apiFetch(`/api/risks/${reassessmentTask.entity_id}/reassessments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...reassessmentForm, residual_likelihood: Number(reassessmentForm.residual_likelihood), residual_impact: Number(reassessmentForm.residual_impact), notes }) })
      if (!response.ok) throw Error(await workflowError(response, 'Could not submit the reassessment.'))
      setReassessmentTask(null); setReassessmentRisk(null); setReassessmentHistory([]); await onRefresh()
    } catch (requestError) { setError(requestError.message) } finally { setBusy('') }
  }
  async function completeMilestone(task) {
    const milestoneId = task.kind.slice('milestone-'.length)
    setBusy(task.id); setError('')
    try {
      const response = await apiFetch(`/api/risks/${task.entity_id}/milestones/${milestoneId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'Complete' }) })
      if (!response.ok) throw Error((await response.json()).detail || 'Could not complete this milestone.')
      await onRefresh()
    } catch (requestError) { setError(requestError.message) } finally { setBusy('') }
  }
  const overdue = tasks.filter(task => task.overdue).length
  const reviews = tasks.filter(task => task.kind === 'review' || task.kind === 'acceptance-review').length
  return <>
    <div className="welcome-row"><div><div className="eyebrow">WORKFLOW · FOLLOW-UP</div><h1>My tasks</h1><p className="muted">Your assigned risk treatment, assessments, remediation work, and reviews.</p></div><button className="outline-button" onClick={onRefresh}><RefreshCw size={14} /> Refresh</button></div>
    <div className="metric-grid phase4-metrics workflow-metrics">{[['Assigned items', tasks.length, ClipboardCheck], ['Pending reviews', reviews, FileText], ['Overdue', overdue, AlertTriangle], ['Due in 7 days', tasks.filter(task => task.reminder && !task.overdue).length, Clock3]].map(([label, value, Icon]) => <article className="metric-card" key={label}><div className="metric-top">{label}<Icon size={17} /></div><div className="metric-value">{value}</div></article>)}</div>
    {error && <div className="form-error workflow-error" role="alert">{error}</div>}
    <section className="workflow-list">{tasks.length ? tasks.map(task => { const isReview = task.kind === 'review' || task.kind === 'acceptance-review'; const isRiskAcceptance = task.kind === 'acceptance-review' && task.entity === 'risk'; const milestoneTask = task.kind.startsWith('milestone-'); const taskLabel = isReview ? (isRiskAcceptance ? 'Risk acceptance review' : 'Review submission') : task.kind.startsWith('action-') ? 'Finding remediation action' : milestoneTask ? 'Risk treatment milestone' : task.kind === 'owner-follow-up' ? 'Risk mitigation plan' : task.kind === 'reassessment' ? 'Risk reassessment' : task.entity === 'control' ? 'Control assessment' : 'Finding remediation'; const destination = task.entity === 'control' ? 'ITGC controls' : task.entity === 'risk' ? 'Risk register' : 'Audit findings'; const openTaskRecord = () => onSelectTask ? onSelectTask(task) : onNavigate(destination); return <article className={`workflow-task ${task.overdue ? 'workflow-task-overdue' : ''}`} key={task.id}><div className="workflow-task-icon">{isReview ? <FileText size={17} /> : task.entity === 'control' ? <ClipboardCheck size={17} /> : <AlertTriangle size={17} />}</div><div className="workflow-task-main"><div className="workflow-task-heading"><strong>{task.reference} · {task.title}</strong>{task.overdue ? <span className="workflow-badge overdue">Overdue</span> : task.reminder ? <span className="workflow-badge reminder">Due soon</span> : null}</div><p>{taskLabel}{task.due_date ? ` · Due ${task.due_date}` : ' · No due date'}</p></div><div className="workflow-task-actions">{isRiskAcceptance && canReview ? <button className="primary-button" disabled={busy === task.id} onClick={() => openReview(task)}><Eye size={13} /> Review risk</button> : isReview && canReview ? <><button className="outline-button" disabled={busy === task.id} onClick={() => openReview(task, 'Changes Requested')}><X size={13} /> Request changes</button><button className="primary-button" disabled={busy === task.id} onClick={() => openReview(task, 'Approved')}><Check size={13} /> Approve</button></> : milestoneTask ? <><button className="outline-button" onClick={openTaskRecord}><Send size={13} /> Open risk</button><button className="primary-button" disabled={busy === task.id} onClick={() => completeMilestone(task)}><Check size={13} /> Mark complete</button></> : task.kind === 'owner-follow-up' ? <button className="primary-button" onClick={openTaskRecord}><Send size={13} /> Add plan and date</button> : task.kind === 'reassessment' ? <button className="primary-button" disabled={busy === task.id} onClick={() => openReassessment(task)}><Eye size={13} /> Review risk</button> : <button className="outline-button" onClick={openTaskRecord}><Send size={13} /> Open item</button>}</div></article>}) : <div className="workflow-empty"><span><Check size={20} /></span><strong>You’re all caught up</strong><p>New assignments, upcoming due dates, and pending reviews will appear here.</p></div>}</section>
    {reviewTask && <div className="modal-backdrop workflow-review-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) { setReviewTask(null); setReviewRisk(null); setError('') } }}><section className="risk-modal workflow-review-modal" role="dialog" aria-modal="true" aria-labelledby="workflow-review-title"><div className="modal-heading"><div><div className="eyebrow">{reviewTask.entity === 'risk' ? 'RISK ACCEPTANCE REVIEW' : 'SUBMISSION REVIEW'}</div><h2 id="workflow-review-title">Review {reviewTask.reference}</h2><p className="muted">{reviewTask.entity === 'risk' ? 'Review the submitted risk assessment and treatment before deciding.' : 'Review the submitted record before deciding.'}</p></div><button type="button" className="icon-button" aria-label="Close review" onClick={() => { setReviewTask(null); setReviewRisk(null); setError('') }} disabled={Boolean(busy)}><X /></button></div>{reviewLoading ? <div className="workflow-review-loading">Loading risk details…</div> : reviewRisk && <>{reviewRisk.generic ? <div className="workflow-generic-review"><strong>{reviewTask.reference} · {reviewTask.title}</strong><p>Confirm the submitted record is complete and supported before choosing a review decision.</p></div> : <div className="workflow-risk-summary"><div><span>Risk</span><strong>{reviewRisk.title}</strong></div><div><span>Department</span><strong>{departments.find(item => item.id === reviewRisk.department_id)?.name || (reviewRisk.department_id ? `Department ${reviewRisk.department_id}` : 'Organisation-wide')}</strong></div><div><span>Owner</span><strong>{reviewRisk.owner || 'Not assigned'}</strong></div><div><span>Category</span><strong>{reviewRisk.category}</strong></div><div><span>Inherent assessment</span><strong>{reviewRisk.likelihood}/5 likelihood · {reviewRisk.impact}/5 impact</strong><small>{reviewRisk.inherent_score}/25 · {reviewRisk.inherent_rating}</small></div><div><span>Residual assessment</span><strong>{reviewRisk.residual_score ? `${reviewRisk.residual_likelihood}/5 likelihood · ${reviewRisk.residual_impact}/5 impact` : 'Not assessed'}</strong><small>{reviewRisk.residual_score ? `${reviewRisk.residual_score}/25 · ${reviewRisk.residual_rating}` : 'Residual exposure has not been recorded.'}</small></div><div><span>Treatment</span><strong>{reviewRisk.treatment}</strong></div><div><span>Reassess by</span><strong>{reviewRisk.reassessment_date || 'Not scheduled'}</strong></div><div className="workflow-risk-description"><span>Description</span><p>{reviewRisk.description || 'No description provided.'}</p></div><div className="workflow-risk-description"><span>Treatment plan</span><p>{reviewRisk.treatment_plan || 'No treatment plan provided.'}</p></div>{reviewRisk.acceptance_notes && <div className="workflow-risk-description"><span>Previous review notes</span><p>{reviewRisk.acceptance_notes}</p></div>}</div>}<label className="workflow-review-notes">{reviewDecision === 'Changes Requested' ? 'Changes required' : 'Review notes (optional)'}<textarea rows="4" value={reviewNotes} onChange={event => setReviewNotes(event.target.value)} placeholder={reviewDecision === 'Changes Requested' ? 'Explain what the risk owner needs to update…' : 'Add context for your decision…'} /></label>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => { setReviewTask(null); setReviewRisk(null); setError('') }} disabled={Boolean(busy)}>Cancel</button>{reviewDecision ? <><button type="button" className="outline-button" onClick={() => setReviewDecision('')}>Back to review</button><button type="button" className="primary-button" disabled={busy === reviewTask.id || (reviewDecision === 'Changes Requested' && !reviewNotes.trim())} onClick={() => decide(reviewTask, reviewDecision)}><Check size={14} />{busy === reviewTask.id ? 'Saving…' : reviewDecision === 'Approved' ? 'Confirm approval' : 'Send change request'}</button></> : <><button type="button" className="outline-button" onClick={() => setReviewDecision('Changes Requested')}><X size={14} /> Request changes</button><button type="button" className="primary-button" disabled={Boolean(busy)} onClick={() => reviewTask.entity === 'risk' ? decide(reviewTask, 'Approved') : setReviewDecision('Approved')}><Check size={14} />{reviewTask.entity === 'risk' ? 'Approve risk' : 'Approve submission'}</button></>}</div></>}</section></div>}
    {reassessmentTask && <div className="modal-backdrop workflow-review-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) { setReassessmentTask(null); setReassessmentRisk(null); setError('') } }}><section className="risk-modal workflow-review-modal" role="dialog" aria-modal="true" aria-labelledby="risk-reassessment-title"><div className="modal-heading"><div><div className="eyebrow">RISK REASSESSMENT</div><h2 id="risk-reassessment-title">Review {reassessmentTask.reference}</h2><p className="muted">Record the current residual exposure, review notes, and next review date.</p></div><button type="button" className="icon-button" aria-label="Close reassessment" onClick={() => { setReassessmentTask(null); setReassessmentRisk(null); setError('') }} disabled={Boolean(busy)}><X /></button></div>{reassessmentLoading ? <div className="workflow-review-loading">Loading risk and reassessment history…</div> : reassessmentRisk && <><div className="workflow-risk-summary"><div><span>Risk</span><strong>{reassessmentRisk.title}</strong></div><div><span>Reassessment due</span><strong>{reassessmentRisk.reassessment_date || 'Due now'}</strong></div><div><span>Inherent exposure</span><strong>{reassessmentRisk.likelihood}/5 likelihood · {reassessmentRisk.impact}/5 impact</strong><small>{reassessmentRisk.inherent_score}/25 · {reassessmentRisk.inherent_rating}</small></div><div><span>Current residual exposure</span><strong>{reassessmentRisk.residual_score ? `${reassessmentRisk.residual_likelihood}/5 likelihood · ${reassessmentRisk.residual_impact}/5 impact` : 'Not assessed'}</strong><small>{reassessmentRisk.residual_score ? `${reassessmentRisk.residual_score}/25 · ${reassessmentRisk.residual_rating}` : 'Enter the current residual rating below.'}</small></div></div>{reassessmentHistory.length > 0 && <section className="risk-reassessment-history"><strong>Previous reassessments</strong>{reassessmentHistory.slice(0, 3).map(item => <article key={item.id}><div><b>{item.assessed_on} · {item.assessed_by}</b><span>Residual {item.residual_likelihood} × {item.residual_impact} · next review {item.next_reassessment_date}</span></div><p>{item.notes}</p></article>)}</section>}<div className="form-grid"><label>Residual likelihood<select required value={reassessmentForm.residual_likelihood} onChange={event => setReassessmentForm({ ...reassessmentForm, residual_likelihood: event.target.value })}><option value="">Select likelihood</option>{[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value}</option>)}</select></label><label>Residual impact<select required value={reassessmentForm.residual_impact} onChange={event => setReassessmentForm({ ...reassessmentForm, residual_impact: event.target.value })}><option value="">Select impact</option>{[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value}</option>)}</select></label></div><label className="workflow-review-notes">Reassessment notes<textarea required minLength={10} rows={4} value={reassessmentForm.notes} onChange={event => setReassessmentForm({ ...reassessmentForm, notes: event.target.value })} placeholder="What changed since the last review? Are controls working? Why is the current residual rating appropriate?" /></label><label className="workflow-reassessment-date">Next reassessment date<input required type="date" min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)} value={reassessmentForm.next_reassessment_date} onChange={event => setReassessmentForm({ ...reassessmentForm, next_reassessment_date: event.target.value })} /><small className="field-hint">Choose a future date for the next review.</small></label>{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="outline-button" onClick={() => { setReassessmentTask(null); setReassessmentRisk(null); setError('') }} disabled={Boolean(busy)}>Cancel</button><button type="button" className="primary-button" disabled={Boolean(busy) || reassessmentLoading || !reassessmentRisk} onClick={submitReassessment}><Check size={14} />{busy === reassessmentTask.id ? 'Submitting…' : 'Submit reassessment'}</button></div></>}</section></div>}
  </>
}
