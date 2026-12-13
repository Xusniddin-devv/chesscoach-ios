import { describe, expect, test } from 'vitest'
import { Position, Rules, type Color } from '../rules/Rules'
import { LessonLibrary, type Lesson, type LessonGoal } from './Lesson'
import { LessonPlayer } from './LessonPlayer'

describe('Lessons', () => {
  test('libraryHasAllThirtyFourLessons', () => {
    expect(LessonLibrary.rowCount).toBe(34)
    expect(LessonLibrary.all.length).toBe(34)
    expect(LessonLibrary.lessons('openings').length).toBe(12)
    expect(LessonLibrary.lessons('endgames').length).toBe(12)
    expect(LessonLibrary.lessons('checkmates').length).toBe(10)
    expect(new Set(LessonLibrary.all.map((l) => l.id)).size).toBe(34)
  })

  test.each(LessonLibrary.all.map((l) => [l.id, l] as const))('lessonPositionIsLegal %s', (_id, lesson) => {
    expect(Position.parse(lesson.startFen)).toBeDefined()
    expect(Rules.opponentInCheck(lesson.startFen)).toBe(false)
    expect(Rules.legalMoves(lesson.startFen).length).toBeGreaterThan(0)
    expect(lesson.summary.length).toBeGreaterThan(0)
  })

  test.each(LessonLibrary.all.map((l) => [l.id, l] as const))('lessonScriptIsLegalInSequence %s', (_id, lesson) => {
    let fen = lesson.startFen
    for (const step of lesson.steps) {
      const applied = Rules.apply(step.uci, fen)
      expect(applied).toBeDefined()
      if (!applied) return
      expect(Rules.opponentInCheck(applied.fenAfter)).toBe(false)
      fen = applied.fenAfter
    }
    switch (lesson.goal) {
      case 'line':
        expect(lesson.steps.length).toBeGreaterThanOrEqual(10)
        expect(lesson.steps.some((s) => s.side === 'user')).toBe(true)
        expect(lesson.steps.filter((s) => s.side === 'user').every((s) => s.explanation.length > 0)).toBe(true)
        break
      case 'mate':
        expect(lesson.steps.length).toBe(1)
        expect(lesson.userColor).toBe('w')
        expect(Rules.isCheckmate(fen)).toBe(true)
        break
      case 'win':
      case 'draw': {
        expect(lesson.steps).toEqual([])
        const toMove: Color = lesson.startFen.includes(' b ') ? 'b' : 'w'
        expect(toMove).toBe(lesson.userColor)
        break
      }
    }
  })

  test('sanResolvesIncludingChecksAndCastling', () => {
    expect(Rules.uci('e4', Rules.startFen)).toBe('e2e4')
    expect(Rules.uci('Nf3', Rules.startFen)).toBe('g1f3')
    expect(Rules.uci('O-O', 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')).toBe('e1g1')
    expect(Rules.uci('Qe7', Rules.startFen)).toBeUndefined()
    const italian = LessonLibrary.lesson('opening-italian')!
    expect(italian.steps[italian.steps.length - 1].san).toBe('Nc3')
    expect(italian.steps[11].san).toBe('Bb4+')
  })

  test('scriptedLineGuidesTheUserToTheEnd', () => {
    const lesson = LessonLibrary.lesson('opening-italian')!
    const p = new LessonPlayer(lesson)
    expect(p.status).toEqual({ kind: 'userTurn' })
    expect(p.explanation).toBe(lesson.summary)
    expect(p.submit('d2d4')).toBe('wrong')
    expect(p.hintLevel).toBe(1)
    expect(p.played).toEqual([])
    expect(p.submit('a2a3')).toBe('wrong')
    expect(p.hintLevel).toBe(2)
    expect(p.submit('e2e4')).toBe('accepted')
    expect(p.hintLevel).toBe(0)
    expect(p.explanation).toBe(lesson.steps[0].explanation)
    expect(p.status).toEqual({ kind: 'autoTurn' })
    expect(p.playAuto()).toBe('e7e5')
    while (p.status.kind !== 'completed') {
      if (p.status.kind === 'autoTurn') p.playAuto()
      else expect(p.submit(p.expectedMove!)).toBe('accepted')
    }
    expect(p.played).toEqual(lesson.steps.map((s) => s.uci))
    expect(p.userMovesDone).toBe(p.userMovesTotal)
  })

  test('blackRepertoireStartsWithTheAutoMove', () => {
    const p = new LessonPlayer(LessonLibrary.lesson('opening-caro-kann')!)
    expect(p.status).toEqual({ kind: 'autoTurn' })
    expect(p.playAuto()).toBe('e2e4')
    expect(p.status).toEqual({ kind: 'userTurn' })
    expect(p.expectedMove).toBe('c7c6')
  })

  test('mateLessonAcceptsTheMate', () => {
    const p = new LessonPlayer(LessonLibrary.lesson('mate-back-rank')!)
    expect(p.submit('a1a7')).toBe('wrong')
    expect(p.submit('a1a8')).toBe('accepted')
    expect(p.status).toEqual({ kind: 'completed' })
  })

  test('endgameFreePlayAsksForTheEngine', () => {
    const p = new LessonPlayer(LessonLibrary.lesson('endgame-kq-vs-k')!)
    expect(p.status).toEqual({ kind: 'userTurn' })
    expect(p.submit('c2c7')).toBe('accepted')
    expect(p.status).toEqual({ kind: 'opponentTurn' })
    expect(p.applyOpponent('e1e2')).toBe(false)
    expect(p.applyOpponent('e8f8')).toBe(true)
    expect(p.status).toEqual({ kind: 'userTurn' })
  })

  const drill = (goal: LessonGoal): Lesson => ({
    id: 't', track: 'endgames', title: 't', summary: 's', startFen: '4k3/8/8/8/8/8/3n4/4K3 w - - 0 1', userColor: 'w', goal, steps: [],
  })

  test('endgameDrawGoalCompletesOnDrawAndWinGoalFails', () => {
    const hold = new LessonPlayer(drill('draw'))
    hold.submit('e1d2')
    expect(hold.status).toEqual({ kind: 'completed' })
    const win = new LessonPlayer(drill('win'))
    win.submit('e1d2')
    expect(win.status.kind).toBe('failed')
  })

  test('endgameWinGoalCompletesOnMate', () => {
    const p = new LessonPlayer({
      id: 't', track: 'endgames', title: 't', summary: 's', startFen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', userColor: 'w', goal: 'win', steps: [],
    })
    p.submit('a1a8')
    expect(p.status).toEqual({ kind: 'completed' })
  })
})
