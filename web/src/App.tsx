import { Navigate, Route, Routes } from 'react-router'
import { Shell } from './app/Shell'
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
      <Routes>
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
    </Shell>
  )
}
