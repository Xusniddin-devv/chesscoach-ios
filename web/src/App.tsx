import { Route, Routes } from 'react-router'
import TestPage from './features/dev/TestPage'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<TestPage />} />
    </Routes>
  )
}
