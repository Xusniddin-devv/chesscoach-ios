import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../data/backgroundAnalysis', () => ({ backgroundAnalysis: { hold: () => ({}), release: () => {} } }))
vi.mock('../../data/training', () => ({ completeLesson: async () => {}, recordActivity: async () => {} }))
vi.mock('../../engine/StockfishEngine', () => ({ getEngine: () => ({}) }))

const { LessonLibrary } = await import('../../core/lessons/Lesson')
const { LessonModel, nextQuestion } = await import('./LessonModel')

afterEach(() => vi.useRealTimers())

describe('a line lesson holds its reply after a correct move', () => {
  const lesson = LessonLibrary.all.find((l) => l.goal === 'line' && l.steps.some((st) => st.side === 'auto' && st !== l.steps[0]))!

  test('the reply waits for resume(), then plays', () => {
    vi.useFakeTimers()
    const model = new LessonModel(lesson, { onComplete: () => {} })
    model.start()
    vi.runAllTimers()
    const q = nextQuestion(model.player)!
    expect(q).toBeDefined()
    const done = model.player.played.length
    expect(model.move(q.correct.uci, { hold: true })).toBe(true)
    expect(model.held).toBe(true)
    vi.advanceTimersByTime(5000)
    expect(model.player.played.length).toBe(done + 1)
    model.resume()
    vi.advanceTimersByTime(5000)
    expect(model.held).toBe(false)
    expect(model.player.played.length).toBeGreaterThan(done + 1)
    model.dispose()
  })
})
