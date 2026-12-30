// Port of Tests/ChessCoreTests/OnboardingTests.swift.
import { beforeAll, describe, expect, test } from 'vitest'
import type { Verdict } from '../analysis/Classifier'
import { makeGameAnalysis } from '../analysis/GameAnalysis'
import type { MoveClass } from '../analysis/MoveClass'
import type { Motif } from '../analysis/Motifs'
import { calendarFor } from '../calendar'
import { LessonLibrary } from '../lessons/Lesson'
import { makeSnapshot, type GameResult, type GameSnapshot } from '../persistence/GameSnapshot'
import { RatingTier } from '../profile/ProfileStats'
import { PuzzleBank } from '../puzzles/PuzzleBank'
import { START_FEN, type Color } from '../rules/Rules'
import { CoachCommentary } from './CoachCommentary'
import { GoalModel, RatingDistribution } from './GoalModel'
import { makeWeaknessReport, weaknessReportTop } from './OnboardingAnalysis'
import {
  ALL_PLAY_FREQUENCIES,
  NewPlayerAnswers,
  playFrequencyTitle,
  TrainingPlan,
  type TrainingPlan as Plan,
} from './TrainingPlan'

beforeAll(async () => {
  await PuzzleBank.load()
})

function game(moves: string[], user: Color = 'w', result: GameResult = '1-0'): GameSnapshot {
  return makeSnapshot({
    id: crypto.randomUUID(), date: new Date(), botId: 'lichess', userColor: user, mode: 'silent', startFen: START_FEN,
    moves, sans: [], result, verdicts: [], analysisVersion: 1, playerRatingUsed: 900, source: 'lichess', opponentName: 'opp',
  })
}

function verdict(
  ply: number, mover: Color, cls: MoveClass, motifs: Motif[], drop: number,
  o: { uci?: string; best?: string; fen?: string } = {},
): Verdict {
  const uci = o.uci ?? 'e2e4'
  const best = o.best ?? 'd2d4'
  const fen = o.fen ?? START_FEN
  return {
    ply, san: 'x', uci, mover, classification: cls, cpLoss: 300, winDrop: drop, evalWhiteCp: 0,
    bestMove: best, bestSan: 'y', bestLineSan: [], motifs,
    facts: {
      fenBefore: fen, fenAfter: fen, playedUci: uci, playedSan: 'x', bestUci: best, bestPv: [best],
      bestReplyUci: '', cpLoss: 300, evalAfterWhiteCp: 0, moveNumber: Math.trunc((ply + 1) / 2), mover,
    },
  }
}

function analysed(verdicts: Verdict[], user: Color = 'w', acc = 70, result: GameResult = '0-1'): GameSnapshot {
  const g = game(['e2e4'], user, result)
  g.analysis = makeGameAnalysis({
    depth: 12, verdicts, whiteWin: [50, 50],
    accuracyWhite: user === 'w' ? acc : 50, accuracyBlack: user === 'b' ? acc : 50,
  })
  return g
}

describe('OnboardingAnalysisTests', () => {
  test('weaknessReportRanksMotifsByCountThenGames', () => {
    const g1 = analysed([
      verdict(1, 'w', 'blunder', ['hanging-piece'], 30),
      verdict(3, 'w', 'mistake', ['hanging-piece', 'allowed-fork'], 12),
      verdict(2, 'b', 'blunder', ['missed-mate'], 40), // opponent: ignored
    ], 'w', 60)
    const g2 = analysed([
      verdict(2, 'b', 'blunder', ['allowed-fork'], 50),
      verdict(4, 'b', 'inaccuracy', ['hanging-piece'], 5), // not costly enough
    ], 'b', 80)
    const r = makeWeaknessReport([g1, g2, game(['e2e4'])])
    expect(r.gamesAnalysed).toBe(2)
    expect(r.averageAccuracy).toBe(70)
    expect(weaknessReportTop(r)).toEqual(['allowed-fork', 'hanging-piece']) // 2 each; forks in 2 games
    expect(r.weaknesses[0].example?.winDrop).toBe(50)
    expect(r.weaknesses[0].exampleGameId).toBe(g2.id)
    expect(r.blunders).toBe(2)
    expect(r.mistakes).toBe(1)
  })

  test('commentaryNamesTheHangingPieceAndSquare', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 2'
    const g = analysed([verdict(3, 'w', 'blunder', ['hanging-piece'], 30, { uci: 'f3g5', fen })], 'w', 70, '1-0')
    const line = CoachCommentary.afterGame(3, g)
    expect(line.mood).toBe('concerned')
    expect(line.text).toBe('Game 4: your knight on [g5] was left hanging on move 2. Noted. You won anyway.')
    const clean = CoachCommentary.afterGame(0, analysed([], 'w', 92))
    expect(clean.mood).toBe('pleased')
    expect(clean.text).toContain('92 accuracy')
  })
})

describe('RatingTierTests', () => {
  test('tiersFollowTheProfileConcept', () => {
    expect(RatingTier.of(799)).toBe('pawn')
    expect(RatingTier.of(800)).toBe('knight')
    expect(RatingTier.of(940)).toBe('knight')
    expect(RatingTier.of(1200)).toBe('bishop')
    expect(RatingTier.of(1799)).toBe('rook')
    expect(RatingTier.of(1800)).toBe('queen')
    expect(RatingTier.of(2100)).toBe('king')
    expect(RatingTier.pointsToNext(1140)).toBe(60)
    expect(RatingTier.pointsToNext(2500)).toBeUndefined()
  })
})

describe('GoalModelTests', () => {
  test('distributionIsMonotoneAndBucketsSumToAll', () => {
    for (const d of [RatingDistribution.chesscom, RatingDistribution.lichess]) {
      const ratings: number[] = []
      for (let r = 100; r <= 3000; r += 50) ratings.push(d.below(r))
      expect(ratings.slice(1).every((x, i) => ratings[i] <= x)).toBe(true)
      expect(Math.abs(d.buckets.reduce((s, b) => s + b.share, 0) - 100)).toBeLessThan(0.001)
    }
    expect(RatingDistribution.chesscom.topPercent(1200)).toBe(14.5)
    expect(RatingDistribution.lichess.topPercent(1500)).toBe(64)
    expect(RatingDistribution.chesscom.topPercent(3000)).toBe(0.1)
  })

  test('monthlyGainFallsWithRating', () => {
    expect(GoalModel.monthlyGain(600)).toBe(70)
    expect(GoalModel.monthlyGain(1700)).toBeLessThan(GoalModel.monthlyGain(900))
    const gain = GoalModel.expectedGain(940, 3)
    expect(gain > 140 && gain < 160).toBe(true)
  })

  test('chanceIsClampedAndOrdered', () => {
    expect(GoalModel.chance(940, 900, 3)).toBe(97)
    expect(GoalModel.chance(940, 2000, 1)).toBe(3)
    const c3 = GoalModel.chance(940, 1100, 3)
    const c6 = GoalModel.chance(940, 1100, 6)
    expect(c3 > 20 && c3 < 60).toBe(true)
    expect(c6).toBeGreaterThan(c3)
    // Exactly the expected gain: a coin flip.
    const expected = Math.round(GoalModel.expectedGain(1000, 6))
    expect(Math.abs(GoalModel.chance(1000, 1000 + expected, 6) - 50)).toBeLessThanOrEqual(1)
  })

  test('verdictCopy', () => {
    expect(GoalModel.verdict(18, 3)).toBe('Ambitious. About 18 in 100 players who practise daily get there in 3 months.')
    expect(GoalModel.verdict(80, 1).startsWith('Very doable')).toBe(true)
    expect(GoalModel.suggestedTarget(940) % 50).toBe(0)
  })

  // Web addition: the JS erf stand-in against known values.
  test('phiMatchesTheNormalCDF', () => {
    expect(GoalModel.phi(0)).toBe(0.5)
    expect(GoalModel.phi(1)).toBeCloseTo(0.8413447460685429, 12)
    expect(GoalModel.phi(-1.96)).toBeCloseTo(0.024997895148220435, 12)
    expect(GoalModel.phi(3.5)).toBeCloseTo(0.9997673709209645, 12)
    expect(GoalModel.phi(-8)).toBeLessThan(1e-14) // 1 + erf cancels here, in Swift too
  })
})

describe('TrainingPlanTests', () => {
  test('sevenDaysFromTheTopWeaknesses', () => {
    const now = new Date(1_790_000_000 * 1000)
    const plan = TrainingPlan.make({ weaknesses: ['allowed-fork', 'hanging-piece'], rating: 950, ownMistakes: 8, now })
    expect(plan.days.length).toBe(7)
    expect(plan.focus).toEqual(['allowed-fork', 'hanging-piece', 'missed-mate'])
    // Day 1: own mistakes + the free first lesson of the track.
    expect(plan.days[0].tasks.map((t) => t.kind)).toEqual(['ownMistakes', 'lesson'])
    expect(plan.days[0].tasks[1].lessonId).toBe(LessonLibrary.lessons('endgames')[0]?.id)
    // Puzzle tasks are themed, near the rating, and never repeat a puzzle.
    const puzzleTasks = plan.days.flatMap((d) => d.tasks).filter((t) => t.kind === 'puzzles')
    const ids = puzzleTasks.flatMap((t) => t.puzzleIds)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
    for (const task of puzzleTasks) {
      const themes = new Set(PuzzleBank.themes(task.motif!))
      for (const id of task.puzzleIds) expect(PuzzleBank.puzzle(id)!.themes.some((x) => themes.has(x))).toBe(true)
    }
    // Sparring partner and the test-day step up.
    expect(plan.days[1].tasks[plan.days[1].tasks.length - 1].botId).toBe('ron')
    expect(plan.days[6].tasks[plan.days[6].tasks.length - 1].botId).toBe('cadet')
    expect(TrainingPlan.dayIndex(plan, now)).toBe(0)
    expect(TrainingPlan.dayIndex(plan, new Date(now.getTime() + (6 * 86_400 + 60) * 1000))).toBe(6)
    expect(TrainingPlan.dayIndex(plan, new Date(now.getTime() + 8 * 86_400 * 1000))).toBeUndefined()
  })

  test('dayIndexCountsCalendarDays', () => {
    // 23:30 on day one, 00:30 the next day: one calendar day later although only an hour passed.
    const utc = calendarFor('UTC')
    const plan = TrainingPlan.make({ weaknesses: [], rating: 900, ownMistakes: 0, now: new Date('2026-12-01T23:30:00Z') })
    expect(TrainingPlan.dayIndex(plan, new Date('2026-12-02T00:30:00Z'), utc)).toBe(1)
  })

  test('emptyPlanHasNoDay', () => {
    const plan: Plan = { ...TrainingPlan.make({ weaknesses: [], rating: 500, ownMistakes: 0 }), days: [] }
    expect(TrainingPlan.dayIndex(plan, plan.created)).toBeUndefined()
    expect(TrainingPlan.dayIndex(plan, new Date(plan.created.getTime() - 3 * 86_400 * 1000))).toBeUndefined()
  })

  test('noOwnMistakesStartsWithBankPuzzles', () => {
    const plan = TrainingPlan.make({ weaknesses: [], rating: 500, ownMistakes: 0 })
    expect(plan.days[0].tasks[0]?.kind).toBe('puzzles')
    expect(plan.focus).toEqual(TrainingPlan.defaultFocus)
    expect(TrainingPlan.recommendedBot(500).id).toBe('pip')
    expect(TrainingPlan.recommendedBot(2500).id).toBe('apex')
  })

  test('newPlayerAnswersEstimateAndSteer', () => {
    const a: NewPlayerAnswers = { rules: 'learning', played: 'never', goal: 'checkmates' }
    expect(NewPlayerAnswers.estimatedRating(a)).toBe(400)
    expect(NewPlayerAnswers.estimatedRating({ rules: 'knowTactics', played: 'lots', goal: 'winMore' })).toBe(1000)
    const plan = TrainingPlan.make({
      weaknesses: NewPlayerAnswers.weaknesses(a), rating: NewPlayerAnswers.estimatedRating(a), ownMistakes: 0,
      preferredTrack: NewPlayerAnswers.track(a),
    })
    expect(plan.focus[0]).toBe('missed-mate')
    expect(plan.days[0].tasks.some((t) => t.lessonId === LessonLibrary.lessons('checkmates')[0]?.id)).toBe(true)
  })

  test('playFrequencySizesTheWeek', () => {
    const daily = TrainingPlan.make({ weaknesses: ['hanging-piece'], rating: 900, ownMistakes: 10, frequency: 'daily' })
    const weekends = TrainingPlan.make({ weaknesses: ['hanging-piece'], rating: 900, ownMistakes: 10, frequency: 'weekends' })
    const usual = TrainingPlan.make({ weaknesses: ['hanging-piece'], rating: 900, ownMistakes: 10 })
    const puzzles = (p: Plan) => p.days.flatMap((d) => d.tasks).filter((t) => t.kind === 'puzzles').map((t) => t.count)
    expect(puzzles(daily).every((n) => n === 8)).toBe(true)
    expect(puzzles(weekends).every((n) => n === 3)).toBe(true)
    expect(puzzles(usual).every((n) => n === 5)).toBe(true) // few times a week: the old size
    expect(daily.days[0].tasks[0]?.count).toBe(8) // own mistakes too
    expect(ALL_PLAY_FREQUENCIES.map(playFrequencyTitle)).toEqual(['Daily', 'Few times a week', 'Weekends'])
  })

  test('planRoundTripsAsJSON', () => {
    const plan = TrainingPlan.make({ weaknesses: ['missed-capture'], rating: 1300, ownMistakes: 2 })
    const data = JSON.stringify(TrainingPlan.encode(plan))
    expect(TrainingPlan.decode(JSON.parse(data))).toEqual(plan)
  })
})

// Saved plans rebuild their text on load (`TrainingPlan.localized`); in English that must
// reproduce exactly what `make` wrote, for every task kind and day.
test.each([0, 5])('relocalizedPlanMatchesTheOriginal (ownMistakes: %i)', (ownMistakes) => {
  const sets: Motif[][] = [[], ['allowed-fork', 'missed-mate'], ['opening-principle', 'hanging-piece', 'allowed-mate']]
  for (const weaknesses of sets) {
    for (const rating of [600, 1400, 2200]) {
      const plan = TrainingPlan.make({ weaknesses, rating, ownMistakes })
      expect(TrainingPlan.localized(plan)).toEqual(plan)
    }
  }
  const newPlayer = TrainingPlan.make({ weaknesses: [], rating: 800, ownMistakes: 0, preferredTrack: 'openings' })
  expect(TrainingPlan.localized(newPlayer)).toEqual(newPlayer)
})
