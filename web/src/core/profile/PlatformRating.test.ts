// Port of Tests/ChessCoreTests/PlatformRatingTests.swift.
// An imported player (chess.com "hikaru", rapid 2838) after onboarding, plus a few bot games.
// The platform rating is what the app shows; its own estimate is for players without one.
import { expect, test } from 'vitest'
import { GoalModel } from '../onboarding/GoalModel'
import { BotLadder } from '../play/BotLadder'
import { Bot } from '../play/Bots'
import { estimateRating, playerRating, type RatedGame, type RatedOutcome } from './ProfileStats'

const hikaruRapid = 2838

function bot(id: string, outcome: RatedOutcome, accuracy?: number): RatedGame {
  return { botElo: Bot.all.find((b) => b.id === id)!.elo, outcome, accuracy }
}

/** Hikaru's imported games: ~3050-rated opponents, mostly won, chess.com accuracies. */
const hikaruImports: RatedGame[] = [
  ...Array.from({ length: 18 }, (): RatedGame => ({ botElo: 3050, outcome: 'win', accuracy: 86 })),
  { botElo: 3060, outcome: 'loss', accuracy: 75 },
  { botElo: 3064, outcome: 'draw', accuracy: 87 },
]

const contains = (w: { lowerBound: number; upperBound: number }, x: number) => x >= w.lowerBound && x <= w.upperBound

test('theAppEstimateCannotStandForAStrongImport', () => {
  // The bug: the app's own estimate caps any performance at 2400 ...
  expect(estimateRating(hikaruImports)).toBe(2400)
  // ... and a bot game is worth at most the bot's Elo + 180, so the ladder's first bots
  // (Pip, Ron, Cadet) pull any player towards ~900-1000 once they fill the window.
  const ladder = [bot('pip', 'win'), bot('ron', 'win'), bot('cadet', 'win')]
  expect(estimateRating(Array.from({ length: 5 }, () => ladder).flat())!).toBeLessThan(1000)
})

test('importedPlayerRatingIsThePlatformRating', () => {
  const twoBotGames = [bot('pip', 'win'), bot('apex', 'loss')]
  expect(playerRating(hikaruRapid, [...twoBotGames, ...hikaruImports])).toBe(2838)
  expect(playerRating(hikaruRapid, [])).toBe(2838)
  // Never clamped to the estimate's range.
  expect(playerRating(3442, hikaruImports)).toBe(3442)
})

test('newPlayerRatingIsStillTheAppEstimate', () => {
  const games = [bot('ron', 'win'), bot('ron', 'win'), bot('ron', 'loss')]
  expect(playerRating(undefined, games)).toBe(estimateRating(games))
  expect(playerRating(undefined, games.slice(0, 2))).toBeUndefined()
})

// MARK: Ladder for a strong player

test('strongPlayerIsNotSentToPip', () => {
  const ladder = new BotLadder({}, hikaruRapid)
  expect(Bot.all.every((b) => ladder.isOpen(b))).toBe(true)
  expect(ladder.next?.id).toBe('apex')
  expect(ladder.rung(Bot.all[0])).toEqual({ kind: 'open' })
})

test('strongPlayerWhoBeatApexKeepsApexAsNext', () => {
  expect(new BotLadder({ apex: 1 }, hikaruRapid).next?.id).toBe('apex')
  expect(new BotLadder({ pip: 1 }, hikaruRapid).next?.id).toBe('apex')
})

test('ladderNextSkipsOnlyFarEasierBots', () => {
  expect(new BotLadder({}, 1000).next?.id).toBe('pip')
  expect(new BotLadder({}, undefined).next?.id).toBe('pip')
  // 1550: Pip (600), Ron (800) and Cadet (1000) are far below; Blaze (1300) is the first useful one.
  expect(new BotLadder({}, 1550).next?.id).toBe('blaze')
  // 1800 who already beat everything up to The Wall: Maestro.
  expect(new BotLadder({ blaze: 1, wall: 1 }, 1800).next?.id).toBe('maestro')
})

// MARK: Goal picker

test('goalWindowAlwaysHasRoomAboveTheRating', () => {
  for (const current of [300, 940, 1500, 2838, 2990, 3442]) {
    const window = GoalModel.pickerWindow(current)
    expect(window.upperBound - window.lowerBound).toBe(GoalModel.pickerSpan)
    expect(contains(window, current)).toBe(true)
    expect(GoalModel.minimumTarget(current)).toBeGreaterThan(current)
    expect(GoalModel.minimumTarget(current)).toBeLessThanOrEqual(window.upperBound)
    expect(contains(window, GoalModel.suggestedTarget(current))).toBe(true)
    expect(GoalModel.suggestedTarget(current)).toBeGreaterThan(current)
  }
  // Unchanged where it already worked.
  expect(GoalModel.pickerWindow(940)).toEqual({ lowerBound: 600, upperBound: 2100 })
  expect(GoalModel.pickerWindow(2838)).toEqual({ lowerBound: 1500, upperBound: 3000 })
})

test('clampedGoalStaysAboveTheRating', () => {
  // Dragging to the far left never sets a goal at or below today's rating.
  expect(GoalModel.clampTarget(100, 3442)).toBe(3450)
  expect(GoalModel.clampTarget(5000, 3442)).toBe(GoalModel.pickerWindow(3442).upperBound)
  expect(GoalModel.clampTarget(1500, 2838)).toBe(2850)
  expect(GoalModel.clampTarget(1500, 960)).toBe(1500)
})
