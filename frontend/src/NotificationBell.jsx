import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, Bell, CheckCircle2, ClipboardCheck, FileText, ListTodo, ShieldAlert } from 'lucide-react'

function notificationKind(task) {
  if (task.kind === 'acceptance-review' || task.kind === 'review') return 'Review required'
  if (task.kind.startsWith('action-')) return 'Finding action'
  if (task.kind.startsWith('milestone-')) return 'Risk milestone'
  if (task.kind === 'reassessment') return 'Risk reassessment'
  if (task.kind === 'owner-follow-up') return 'Risk owner follow-up'
  if (task.entity === 'control') return 'Control assessment'
  return 'Finding remediation'
}

function notificationIcon(task) {
  if (task.kind.includes('review')) return <FileText size={15} />
  if (task.entity === 'risk') return <ShieldAlert size={15} />
  if (task.entity === 'control') return <ClipboardCheck size={15} />
  return <AlertTriangle size={15} />
}

export function NotificationBell({ notifications, onSelect, onOpenTasks }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const closeOutside = event => { if (!rootRef.current?.contains(event.target)) setOpen(false) }
    const closeOnEscape = event => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  const count = notifications.length
  return <div className="notification-bell-wrap" ref={rootRef}>
    <button className={`header-icon-button notification-bell-button ${open ? 'notification-bell-open' : ''}`} aria-label={`Notifications${count ? `, ${count} open items` : ''}`} aria-expanded={open} aria-controls="notification-panel" title="Notifications" onClick={() => setOpen(value => !value)}>
      <Bell size={17} />{count > 0 && <span className="header-alert-count">{count > 99 ? '99+' : count}</span>}
    </button>
    {open && <section className="notification-panel" id="notification-panel" aria-label="Notifications">
      <header className="notification-panel-heading"><div><h2>Notifications</h2><p>{count ? `${count} assigned item${count === 1 ? '' : 's'} need attention` : 'You’re all caught up'}</p></div><span className="notification-panel-count">{count}</span></header>
      {count ? <div className="notification-list">{notifications.slice(0, 8).map(task => <button className={`notification-item ${task.overdue ? 'notification-item-overdue' : ''}`} key={task.id} onClick={() => { setOpen(false); onSelect(task) }}>
        <span className={`notification-item-icon notification-icon-${task.entity}`}>{notificationIcon(task)}</span>
        <span className="notification-item-copy"><strong>{task.record_title || task.title}</strong><small>{task.reference} · {notificationKind(task)}</small><small className={task.overdue ? 'notification-due-overdue' : ''}>{task.overdue ? 'Overdue' : task.due_date ? `Due ${task.due_date}` : 'No due date'}</small></span>
        <ArrowRight className="notification-item-arrow" size={15} />
      </button>)}</div> : <div className="notification-empty"><span><CheckCircle2 size={19} /></span><strong>No notifications</strong><p>Assigned tasks and reviews will appear here.</p></div>}
      <footer className="notification-panel-footer"><button type="button" onClick={() => { setOpen(false); onOpenTasks() }}><ListTodo size={14} /> View all tasks <ArrowRight size={14} /></button></footer>
    </section>}
  </div>
}
