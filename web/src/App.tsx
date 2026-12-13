import { Navigate, Route, Routes } from 'react-router'
import { Shell } from './app/Shell'
import { FreeplayScreen } from './features/freeplay/FreeplayScreen'
import { GuessScreen } from './features/guess/GuessScreen'
import { LearnScreen } from './features/learn/LearnScreen'
import { LessonScreen } from './features/learn/LessonScreen'
import { HomeScreen } from './features/home/HomeScreen'
import { TabPlaceholder } from './features/home/HomePlaceholder'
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
        <Route path="/you" element={<TabPlaceholder title="You" />} />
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
