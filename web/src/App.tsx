import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import { Shell, isTabRoot } from './app/Shell'
import { modalBackground } from './app/modal'
import { getProfile } from './data/db'
import { usePref } from './data/prefsStore'
import { resolveLaunchRoute } from './purchases/LaunchRoute'
import { usePurchases } from './purchases/store'
import { OnboardingScreen } from './features/onboarding/OnboardingScreen'
import { PaywallScreen } from './features/paywall/PaywallScreen'
import { ProPage } from './features/paywall/ProPage'
import { FreeplayScreen } from './features/freeplay/FreeplayScreen'
import { GuessScreen } from './features/guess/GuessScreen'
import { LearnScreen } from './features/learn/LearnScreen'
import { LessonScreen } from './features/learn/LessonScreen'
import { ProfileScreen } from './features/profile/ProfileScreen'
import { DrillScreen } from './features/repertoire/DrillScreen'
import { RepertoireScreen } from './features/repertoire/RepertoireScreen'
import { LanguageScreen, SettingsScreen } from './features/settings/SettingsScreen'
import { LicensesScreen, LicenseTextScreen } from './features/settings/LicensesScreen'
import { HomeScreen } from './features/home/HomeScreen'
import { BotPicker } from './features/play/BotPicker'
import { PlayScreen } from './features/play/PlayScreen'
import { PuzzleSessionScreen } from './features/puzzles/PuzzleSessionScreen'
import { PuzzlesScreen } from './features/puzzles/PuzzlesScreen'
import { RushScreen } from './features/puzzles/RushScreen'
import { ChallengeScreen } from './features/puzzles/ChallengeScreen'
import { ReviewScreen } from './features/review/ReviewScreen'
import { HeadToHeadScreen } from './features/pro/HeadToHeadScreen'
import { ProEventScreen } from './features/pro/ProEventScreen'
import { ProGamesScreen } from './features/pro/ProGamesScreen'
import { useIsDesktop } from './ui/observable'

export default function App() {
  const location = useLocation()
  const desktop = useIsDesktop()
  // Desktop: the paywall from a Pro feature is a modal over the screen it was opened on.
  const background = desktop ? modalBackground(location.state) : undefined
  return (
    <Shell>
      <OnboardingGate>
        <Routes location={background ?? location}>
          <Route path="/onboarding" element={<OnboardingScreen />} />
          <Route path="/paywall" element={<PaywallScreen />} />
          <Route path="/" element={<HomeScreen />} />
          <Route path="/puzzles" element={<PuzzlesScreen />} />
          <Route path="/puzzles/session" element={<PuzzleSessionScreen />} />
          <Route path="/puzzles/rush" element={<RushScreen />} />
          <Route path="/challenge" element={<ChallengeScreen />} />
          <Route path="/learn" element={<LearnScreen />} />
          <Route path="/learn/lesson/:id" element={<LessonScreen />} />
          <Route path="/you" element={<ProfileScreen />} />
          <Route path="/you/openings" element={<RepertoireScreen />} />
          <Route path="/you/openings/drill" element={<DrillScreen />} />
          <Route path="/you/settings" element={<SettingsScreen />} />
          <Route path="/you/settings/language" element={<LanguageScreen />} />
          <Route path="/you/settings/pro" element={<ProPage />} />
          <Route path="/you/settings/licenses" element={<LicensesScreen />} />
          <Route path="/you/settings/licenses/:id" element={<LicenseTextScreen />} />
          <Route path="/play" element={<BotPicker />} />
          <Route path="/play/game" element={<PlayScreen />} />
          <Route path="/review/:id" element={<ReviewScreen />} />
          <Route path="/review/:id/guess" element={<GuessScreen />} />
          <Route path="/analysis" element={<FreeplayScreen />} />
          <Route path="/pro" element={<ProGamesScreen />} />
          <Route path="/pro/event/:tourId" element={<ProEventScreen />} />
          <Route path="/pro/h2h" element={<HeadToHeadScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        {background && <PaywallScreen modal />}
      </OnboardingGate>
    </Shell>
  )
}

/**
 * iOS `LaunchRoute`: with no profile stored and onboarding never finished, the tabs give way to
 * onboarding (waits for the profile check before showing a tab). Onboarded without Pro under the
 * hard paywall (payments configured), every screen gives way to the paywall gate.
 */
function OnboardingGate({ children }: { children: ReactNode }) {
  const hasOnboarded = usePref('hasOnboarded')
  const { pathname } = useLocation()
  const store = usePurchases()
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
  const onboarded = hasOnboarded || hasProfile === true
  // A friend's challenge opens for anyone: no account, no paywall in front of it.
  if (onboarded && pathname !== '/paywall' && pathname !== '/onboarding' && pathname !== '/challenge') {
    const route = resolveLaunchRoute({ onboarded, configured: store.hardPaywall, status: store.forced === undefined ? store.status : store.forced ? 'pro' : 'free', freeFallback: store.freeFallback })
    if (route === 'checking') return null
    if (route === 'paywall') return <Navigate to="/paywall?from=launch" replace />
  }
  if (hasOnboarded || !isTabRoot(pathname)) return children
  if (hasProfile === undefined) return null
  return hasProfile ? children : <Navigate to="/onboarding" replace />
}
