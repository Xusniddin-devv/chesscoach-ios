import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { OpeningBook } from './core/analysis/OpeningBook'
import { loadPrefs, readPref } from './data/prefsStore'
import { initI18n } from './i18n'
import { startPurchases } from './purchases/store'
import { loadAccount } from './auth/account'
import { listenForInstallPrompt } from './app/install'
import App from './App'
import './ui/tokens.css'

listenForInstallPrompt()

// Opening names (book moves, the status line) load in the background.
void OpeningBook.load().catch(() => {})

void Promise.allSettled([initI18n(), loadPrefs()]).finally(() => {
  // Pro status from the cache now, RevenueCat in the background. A signed-in account's id wins;
  // else an earlier build kept the Support ID in prefs: reuse it.
  startPurchases(readPref('rc.appUserId') || undefined, loadAccount()?.userId)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  )
})
