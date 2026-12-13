import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import { Shell, isTabRoot } from './app/Shell'
import { getProfile } from './data/db'
import { usePref } from './data/prefsStore'
import { OnboardingScreen } from './features/onboarding/OnboardingScreen'
import { PaywallScreen } from './features/paywall/PaywallScreen'
import { FreeplayScreen } from './features/freeplay/FreeplayScreen'
import { GuessScreen } from './features/guess/GuessScreen'
import { LearnScreen } from './features/learn/LearnScreen'
import { LessonScreen } from './features/learn/LessonScreen'
import { ProfileScreen } from './features/profile/ProfileScreen'
import { LanguageScreen, SettingsScreen } from './features/settings/SettingsScreen'
import { LicensesScreen, LicenseTextScreen } from './features/settings/LicensesScreen'
import { HomeScreen } from './features/home/HomeScreen'
import { BotPicker } from './features/play/BotPicker'
import { PlayScreen } from './features/play/PlayScreen'
import { PuzzleSessionScreen } from './features/puzzles/PuzzleSessionScreen'
import { PuzzlesScreen } from './features/puzzles/PuzzlesScreen'
import { ReviewScreen } from './features/review/ReviewScreen'

export default function App() {
  return (
    <Shell>
      <OnboardingGate>
        <Routes>
          <Route path="/onboarding" element={<OnboardingScreen />} />
          <Route path="/paywall" element={<PaywallScreen />} />
          <Route path="/" element={<HomeScreen />} />
          <Route path="/puzzles" element={<PuzzlesScreen />} />
          <Route path="/puzzles/session" element={<PuzzleSessionScreen />} />
          <Route path="/learn" element={<LearnScreen />} />
          <Route path="/learn/lesson/:id" element={<LessonScreen />} />
          <Route path="/you" element={<ProfileScreen />} />
          <Route path="/you/settings" element={<SettingsScreen />} />
          <Route path="/you/settings/language" element={<LanguageScreen />} />
          <Route path="/you/settings/licenses" element={<LicensesScreen />} />
          <Route path="/you/settings/licenses/:id" element={<LicenseTextScreen />} />
          <Route path="/play" element={<BotPicker />} />
          <Route path="/play/game" element={<PlayScreen />} />
          <Route path="/review/:id" element={<ReviewScreen />} />
          <Route path="/review/:id/guess" element={<GuessScreen />} />
          <Route path="/analysis" element={<FreeplayScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </OnboardingGate>
    </Shell>
  )
}

/**
 * First launch (iOS `LaunchRoute`): with no profile stored and onboarding never finished, the
 * tabs give way to onboarding. Waits for the profile check before showing a tab.
 */
function OnboardingGate({ children }: { children: ReactNode }) {
  const hasOnboarded = usePref('hasOnboarded')
  const { pathname } = useLocation()
  const [hasProfile, setHasProfile] = useState<boolean>()
  useEffect(() => {
    if (hasOnboarded) return
    let live = true
    getProfile()
      .then((p) => live && setHasProfile(p !== undefined))
      .catch(() => live && setHasProfile(false))
    return () => {
      live = false
    }
  }, [hasOnboarded, pathname])
  if (hasOnboarded || !isTabRoot(pathname)) return children
  if (hasProfile === undefined) return null
  return hasProfile ? children : <Navigate to="/onboarding" replace />
}
