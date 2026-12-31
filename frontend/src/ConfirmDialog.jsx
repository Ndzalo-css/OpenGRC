import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'

const ConfirmContext = createContext(null)

export function ConfirmDialogProvider({ children }) {
  const [dialog, setDialog] = useState(null)
  const resolverRef = useRef(null)
  const cancelRef = useRef(null)
  const previousFocusRef = useRef(null)

  const askToConfirm = useCallback(options => new Promise(resolve => {
    if (resolverRef.current) resolverRef.current(false)
    previousFocusRef.current = document.activeElement
    resolverRef.current = resolve
    setDialog({
      title: options.title || 'Please confirm',
      message: options.message || 'Are you sure you want to continue?',
      confirmLabel: options.confirmLabel || 'Confirm',
      cancelLabel: options.cancelLabel || 'Cancel',
      tone: options.tone || 'danger',
    })
  }), [])

  const finish = useCallback(result => {
    resolverRef.current?.(result)
    resolverRef.current = null
    setDialog(null)
  }, [])

  useEffect(() => {
    if (!dialog) return undefined
    cancelRef.current?.focus()
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        finish(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      window.setTimeout(() => previousFocusRef.current?.focus?.(), 0)
    }
  }, [dialog, finish])

  return <ConfirmContext.Provider value={askToConfirm}>
    {children}
    {dialog && <div className="confirm-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) finish(false) }}>
      <section className="confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-message">
        <div className={`confirm-icon ${dialog.tone === 'danger' ? 'confirm-icon-danger' : ''}`}><AlertTriangle size={20} /></div>
        <button className="confirm-close" type="button" aria-label="Close dialog" onClick={() => finish(false)}><X size={18} /></button>
        <h2 id="confirm-dialog-title">{dialog.title}</h2>
        <p id="confirm-dialog-message">{dialog.message}</p>
        <div className="confirm-actions">
          <button ref={cancelRef} type="button" className="outline-button" onClick={() => finish(false)}>{dialog.cancelLabel}</button>
          <button type="button" className="primary-button" onClick={() => finish(true)}>{dialog.confirmLabel}</button>
        </div>
      </section>
    </div>}
  </ConfirmContext.Provider>
}

export function useConfirmDialog() {
  const askToConfirm = useContext(ConfirmContext)
  if (!askToConfirm) throw new Error('useConfirmDialog must be used inside ConfirmDialogProvider')
  return askToConfirm
}
