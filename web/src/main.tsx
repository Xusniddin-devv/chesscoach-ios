import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { OpeningBook } from './core/analysis/OpeningBook'
import { loadPrefs, readPref } from './data/prefsStore'
import { initI18n } from './i18n'
import { startPurchases } from './purchases/store'
import { loadAccount } from './auth/account'
import { weeklyEmail } from './email/weeklyEmail'
import { profileSync } from './auth/profileSync'
import { persistOnOpen } from './data/persist'
import { listenForInstallPrompt } from './app/install'
import App from './App'
import { MOVE_PATH, isOldHost } from './app/move'
import { MoveReceiver, MoveScreen } from './app/MoveScreen'
import './ui/tokens.css'

listenForInstallPrompt()

// Opening names (book moves, the status line) load in the background.
void OpeningBook.load().catch(() => {})

// The old address only offers to move this device's progress to chessc.uz; chessc.uz/move takes it in.
const moving = isOldHost() ? 'send' : location.pathname === MOVE_PATH ? 'receive' : undefined

void Promise.allSettled([initI18n(), loadPrefs()]).finally(() => {
  if (moving) {
    createRoot(document.getElementById('root')!).render(<StrictMode>{moving === 'send' ? <MoveScreen /> : <MoveReceiver />}</StrictMode>)
    return
  }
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
  // The weekly report (when switched on): this week's numbers, at most once a day, after startup.
  setTimeout(() => void weeklyEmail.postIfDue(), 8000)
  // A signed-in account keeps the coach's setup (at most once a day), so another browser skips onboarding.
  setTimeout(() => void profileSync.pushIfDue(), 9000)
  // Set up here: ask the browser not to clear this site's data under storage pressure.
  if (readPref('hasOnboarded')) void persistOnOpen()
})
