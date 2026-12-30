import { useState } from 'react'
import { AlertTriangle, Check, ClipboardCheck, Clock3, FileText, RefreshCw, Send, X } from 'lucide-react'
import { apiFetch } from './api'

export function WorkflowPage({ tasks, onRefresh, onNavigate, canReview }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  async function decide(task, decision) {
    const notes = window.prompt(decision === 'Approved' ? 'Review notes (optional):' : 'What changes are required?')
    if (notes === null) return
    if (decision === 'Changes Requested' && !notes.trim()) { setError('Add a note explaining the requested changes.'); return }
    setBusy(task.id); setError('')
    try {
      const response = await apiFetch(`/api/workflow/${task.entity}/${task.entity_id}/decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision, notes }) })
      if (!response.ok) throw Error((await response.json()).detail || 'Could not save the review decision.')
      await onRefresh()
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
    <div className="welcome-row"><div><div className="eyebrow">WORKFLOW · FOLLOW-UP</div><h1>My tasks</h1><p className="muted">Your assigned assessments, remediation work, and reviews.</p></div><button className="outline-button" onClick={onRefresh}><RefreshCw size={14} /> Refresh</button></div>
    <div className="metric-grid phase4-metrics workflow-metrics">{[['Assigned items', tasks.length, ClipboardCheck], ['Pending reviews', reviews, FileText], ['Overdue', overdue, AlertTriangle], ['Due in 7 days', tasks.filter(task => task.reminder && !task.overdue).length, Clock3]].map(([label, value, Icon]) => <article className="metric-card" key={label}><div className="metric-top">{label}<Icon size={17} /></div><div className="metric-value">{value}</div></article>)}</div>
    {error && <div className="form-error workflow-error" role="alert">{error}</div>}
    <section className="workflow-list">{tasks.length ? tasks.map(task => { const reviewTask = task.kind === 'review' || task.kind === 'acceptance-review'; const milestoneTask = task.kind.startsWith('milestone-'); const taskLabel = reviewTask ? 'Review submission' : task.kind.startsWith('action-') ? 'Finding remediation action' : milestoneTask ? 'Risk treatment milestone' : task.kind === 'reassessment' ? 'Risk reassessment' : task.entity === 'control' ? 'Control assessment' : 'Finding remediation'; const destination = task.entity === 'control' ? 'ITGC controls' : task.entity === 'risk' ? 'Risk register' : 'Audit findings'; return <article className={`workflow-task ${task.overdue ? 'workflow-task-overdue' : ''}`} key={task.id}><div className="workflow-task-icon">{reviewTask ? <FileText size={17} /> : task.entity === 'control' ? <ClipboardCheck size={17} /> : <AlertTriangle size={17} />}</div><div className="workflow-task-main"><div className="workflow-task-heading"><strong>{task.reference} · {task.title}</strong>{task.overdue ? <span className="workflow-badge overdue">Overdue</span> : task.reminder ? <span className="workflow-badge reminder">Due soon</span> : null}</div><p>{taskLabel}{task.due_date ? ` · Due ${task.due_date}` : ' · No due date'}</p></div><div className="workflow-task-actions">{reviewTask && canReview ? <><button className="outline-button" disabled={busy === task.id} onClick={() => decide(task, 'Changes Requested')}><X size={13} /> Request changes</button><button className="primary-button" disabled={busy === task.id} onClick={() => decide(task, 'Approved')}><Check size={13} /> Approve</button></> : milestoneTask ? <><button className="outline-button" onClick={() => onNavigate(destination)}><Send size={13} /> Open risk</button><button className="primary-button" disabled={busy === task.id} onClick={() => completeMilestone(task)}><Check size={13} /> Mark complete</button></> : <button className="outline-button" onClick={() => onNavigate(destination)}><Send size={13} /> Open item</button>}</div></article>}) : <div className="workflow-empty"><span><Check size={20} /></span><strong>You’re all caught up</strong><p>New assignments, upcoming due dates, and pending reviews will appear here.</p></div>}</section>
  </>
}
