import { describe, expect, test } from 'vitest'
import { Bot } from './Bots'
import { PlayerProfile } from './PlayerProfile'

describe('Bots', () => {
  test('botsHaveNoTrademarkName', () => {
    expect(Bot.all.some((b) => b.name.toLowerCase().includes('stockfish'))).toBe(false)
    expect(Bot.all.map((b) => b.elo)).toEqual([600, 800, 1000, 1300, 1600, 1900, 2100, 2300])
  })
  test('botPersonasAreOrderedAndNamed', () => {
    expect(Bot.all.map((b) => b.id)).toEqual(['pip', 'ron', 'cadet', 'blaze', 'wall', 'maestro', 'vera', 'apex'])
    expect(Bot.all[Bot.all.length - 1].name).toBe('Apex')
    expect(Bot.all[Bot.all.length - 1].blurb).toBe('Full strength. Good luck.')
    expect(Bot.all[0].avatarAsset).toBe('Bots/pip')
  })
  test('playerProfileDefaultRating', () => {
    expect(PlayerProfile.defaultRating).toBe(800)
  })
})
