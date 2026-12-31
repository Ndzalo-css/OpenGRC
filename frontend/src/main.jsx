import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ConfirmDialogProvider } from './ConfirmDialog'
import './styles.css'
import './controls.css'
import './phase4.css'
import './auth.css'
import './khula-theme.css'
import './confirm-dialog.css'
import './dashboard-hero.css'
import './notifications.css'
import './risk-reassessment.css'
import './record-link-search.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ConfirmDialogProvider><App /></ConfirmDialogProvider>
  </React.StrictMode>,
)
