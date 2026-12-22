// Port of Tests/ChessCoreTests/BotLadderTests.swift.
import { expect, test } from 'vitest'
import { BotLadder } from './BotLadder'
import { Bot } from './Bots'

test('newPlayerHasThreeOpenBotsAndPipNext', () => {
  const ladder = new BotLadder({})
  expect(ladder.rungs[0]).toEqual({ kind: 'next' })
  expect(ladder.rungs[1]).toEqual({ kind: 'open' })
  expect(ladder.rungs[2]).toEqual({ kind: 'open' })
  expect(ladder.rungs[3]).toEqual({ kind: 'locked', requires: Bot.all[2] })
  expect(ladder.rungs[7]).toEqual({ kind: 'locked', requires: Bot.all[6] })
  expect(ladder.next?.id).toBe('pip')
  expect(ladder.isOpen(Bot.all[2])).toBe(true)
  expect(ladder.isOpen(Bot.all[3])).toBe(false)
})

test('beatingCadetOpensBlaze', () => {
  const ladder = new BotLadder({ pip: 2, ron: 1, cadet: 1 })
  expect(ladder.rungs[0]).toEqual({ kind: 'beaten', wins: 2 })
  expect(ladder.rungs[3]).toEqual({ kind: 'next' })
  expect(ladder.rungs[4]).toEqual({ kind: 'locked', requires: Bot.all[3] })
  expect(ladder.next?.id).toBe('blaze')
})

test('skippedBotsStayOpenAndNextIsFirstUnbeaten', () => {
  const ladder = new BotLadder({ cadet: 1 })
  expect(ladder.rungs[0]).toEqual({ kind: 'next' })
  expect(ladder.rungs[3]).toEqual({ kind: 'open' }) // Cadet beaten opens Blaze
  expect(ladder.rungs[4]).toEqual({ kind: 'locked', requires: Bot.all[3] })
})

test('ratingInReachOpensStrongerBots', () => {
  const ladder = new BotLadder({}, 1550)
  expect(ladder.isOpen(Bot.all[4])).toBe(true) // The Wall 1600
  expect(ladder.isOpen(Bot.all[5])).toBe(false) // Maestro 1900
})

test('allBeatenNextIsStrongest', () => {
  const wins = Object.fromEntries(Bot.all.map((b) => [b.id, 1]))
  expect(new BotLadder(wins).next?.id).toBe('apex')
})
