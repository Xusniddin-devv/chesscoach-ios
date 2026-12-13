import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { OpeningBook } from './core/analysis/OpeningBook'
import { loadPrefs } from './data/prefsStore'
import { initI18n } from './i18n'
import App from './App'
import './ui/tokens.css'

// Opening names (book moves, the status line) load in the background.
void OpeningBook.load().catch(() => {})

void Promise.allSettled([initI18n(), loadPrefs()]).finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  )
})
