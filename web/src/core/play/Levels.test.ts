import { describe, expect, test } from 'vitest'
import type { PVLine } from '../engine/EngineTypes'
import { Bot } from './Bots'
import { BotTuning, botStyle, compareSeverity, pickHumanlikeMove, sanitizedTuning, thinkTimeMs, trainingSeverity, type HumanlikeStyle } from './Levels'

/** SplitMix64 like the Swift test's SeededRNG, mapped to [0, 1) from the top 53 bits. */
function seeded(seed: number): () => number {
  let state = BigInt(seed)
  const mask = (1n << 64n) - 1n
  return () => {
    state = (state + 0x9e3779b97f4a7c15n) & mask
    let z = state
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & mask
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & mask
    z = z ^ (z >> 31n)
    return Number(z >> 11n) / 2 ** 53
  }
}

const pickLines: PVLine[] = [
  { multipv: 1, depth: 8, score: { cp: 50 }, pv: ['e2e4'] },
  { multipv: 2, depth: 8, score: { cp: 20 }, pv: ['d2d4'] },
  { multipv: 3, depth: 8, score: { cp: -400 }, pv: ['f2f3'] },
]
const pickLegal = ['e2e4', 'd2d4', 'f2f3', 'g2g4', 'a2a3']

function pickCounts(style: HumanlikeStyle, runs = 4000): Record<string, number> {
  const rng = seeded(7)
  const counts: Record<string, number> = {}
  for (let i = 0; i < runs; i++) {
    const m = pickHumanlikeMove(pickLines, pickLegal, style, rng)
    counts[m] = (counts[m] ?? 0) + 1
  }
  return counts
}

describe('Levels', () => {
  test('botStylesAcrossTheLadder', () => {
    const t = BotTuning.builtIn
    const first = t.sight[0]
    expect(botStyle(first.elo, t)).toEqual({
      kind: 'humanlike',
      style: { depth: first.depth, multiPV: t.sightMultiPV, temperatureCp: first.temperatureCp, blunderChance: first.blunderChance },
    })
    const mid: BotTuning = {
      ...t,
      sight: [
        { elo: 800, depth: 1, temperatureCp: 120, blunderChance: 0.2 },
        { elo: 1000, depth: 2, temperatureCp: 80, blunderChance: 0.1 },
      ],
    }
    const s = botStyle(900, mid) // halfway: depth 1.5 rounds up
    if (s.kind !== 'humanlike') throw new Error('900 should be humanlike')
    expect(s.style.depth).toBe(2)
    expect(s.style.temperatureCp).toBe(100)
    expect(Math.abs(s.style.blunderChance - 0.15)).toBeLessThan(1e-9)
    expect(botStyle(1600, t)).toEqual({ kind: 'limited', uciElo: 1400, movetimeMs: 800 })
    expect(botStyle(1500, t)).toEqual({ kind: 'limited', uciElo: 1320, movetimeMs: 800 })
    expect(botStyle(2300, t)).toEqual({ kind: 'limited', uciElo: 2100, movetimeMs: 800 })
    expect(botStyle(3000, t)).toEqual({ kind: 'full', depth: 15 })
  })

  test('everyLadderBotIsWeakerThanTheOneAbove', () => {
    // Humanlike bots: a higher rating never looks shallower, nor raises temperature or blunder chance.
    let last = { depth: 0, temperature: Infinity, blunder: Infinity }
    for (const bot of Bot.all) {
      const style = botStyle(bot.elo, BotTuning.builtIn)
      if (style.kind === 'humanlike') {
        const s = style.style
        expect(s.depth >= last.depth && s.temperatureCp <= last.temperature && s.blunderChance <= last.blunder).toBe(true)
        last = { depth: s.depth, temperature: s.temperatureCp, blunder: s.blunderChance }
      } else if (style.kind === 'limited') {
        expect(style.uciElo >= 1320 && style.uciElo <= 3190).toBe(true)
      } else {
        throw new Error(`${bot.name} should not play at full strength`)
      }
    }
  })

  test('tuningIsSanitized', () => {
    const t: BotTuning = { ...BotTuning.builtIn, sight: [...BotTuning.builtIn.sight] }
    t.sightMultiPV = 500
    t.limitedMovetimeMs = 0
    t.sight = [{ elo: 1000, depth: 2, temperatureCp: NaN, blunderChance: 0.1 }]
    const clean = sanitizedTuning(t)
    expect(clean.sightMultiPV === 20 && clean.limitedMovetimeMs === 100).toBe(true)
    expect(clean.sight).toEqual(BotTuning.builtIn.sight)
    const swapped = sanitizedTuning({
      humanlikeBelow: 1500, uciEloOffset: 0, limitedMovetimeMs: 800, fullFrom: 2500, fullDepth: 15, sightMultiPV: 8,
      sight: [
        { elo: 1200, depth: 99, temperatureCp: 50, blunderChance: 0.9 },
        { elo: 600, depth: 0, temperatureCp: 150, blunderChance: 0.1 },
      ],
    })
    expect(swapped.sight.map((a) => a.elo)).toEqual([600, 1200])
    expect(swapped.sight.map((a) => a.depth)).toEqual([1, 12])
    expect(swapped.sight[1].blunderChance).toBe(0.5)
  })

  test('tuningDecodesFromJSON', () => {
    expect(JSON.parse(JSON.stringify(BotTuning.builtIn))).toEqual(BotTuning.builtIn)
  })

  test('coldPickerPlaysTheBestLine', () => {
    expect(pickCounts({ depth: 8, multiPV: 8, temperatureCp: 1, blunderChance: 0 })).toEqual({ e2e4: 4000 })
  })

  test('warmPickerSpreadsOverCloseLinesAndRarelyHangs', () => {
    const counts = pickCounts({ depth: 8, multiPV: 8, temperatureCp: 120, blunderChance: 0 })
    expect(counts.e2e4).toBeGreaterThanOrEqual(2000)
    expect(counts.e2e4).toBeLessThanOrEqual(2500)
    expect(counts.d2d4).toBeGreaterThanOrEqual(1500)
    expect(counts.d2d4).toBeLessThanOrEqual(2000)
    expect(counts.f2f3).toBeGreaterThanOrEqual(20)
    expect(counts.f2f3).toBeLessThanOrEqual(150)
    expect(counts.g2g4 === undefined && counts.a2a3 === undefined).toBe(true)
  })

  test('blunderChancePlaysAnotherLineNeverAnOffListMove', () => {
    const counts = pickCounts({ depth: 2, multiPV: 8, temperatureCp: 1, blunderChance: 0.2 })
    // 0.2 × 4000 careless picks, split over the two lines that are not the best one
    const careless = (counts.d2d4 ?? 0) + (counts.f2f3 ?? 0)
    expect(careless).toBeGreaterThanOrEqual(650)
    expect(careless).toBeLessThanOrEqual(950)
    expect(counts.g2g4 === undefined && counts.a2a3 === undefined).toBe(true)
  })

  test('anObviousWinIsNeverSkippedCarelessly', () => {
    // A free queen: 600 cp ahead of the next line, so the careless branch never fires.
    const lines: PVLine[] = [
      { multipv: 1, depth: 2, score: { cp: 650 }, pv: ['e4d5'] },
      { multipv: 2, depth: 2, score: { cp: 50 }, pv: ['g1f3'] },
      { multipv: 3, depth: 2, score: { cp: 40 }, pv: ['b1c3'] },
    ]
    const rng = seeded(3)
    for (let i = 0; i < 500; i++) {
      expect(pickHumanlikeMove(lines, ['e4d5', 'g1f3', 'b1c3'], { depth: 2, multiPV: 8, temperatureCp: 60, blunderChance: 0.5 }, rng)).toBe('e4d5')
    }
  })

  test('pickerFallsBackToALegalMove', () => {
    const rng = seeded(1)
    const style: HumanlikeStyle = { depth: 8, multiPV: 8, temperatureCp: 50, blunderChance: 0 }
    expect(pickLegal).toContain(pickHumanlikeMove([], pickLegal, style, rng))
    expect(pickHumanlikeMove([], [], style, rng)).toBe('')
    const mateLines: PVLine[] = [
      { multipv: 1, depth: 8, score: { mate: 1 }, pv: ['d1h5'] },
      { multipv: 2, depth: 8, score: { cp: 300 }, pv: ['e2e4'] },
    ]
    for (let i = 0; i < 200; i++) expect(pickHumanlikeMove(mateLines, ['d1h5', 'e2e4'], style, rng)).toBe('d1h5')
  })

  test('thinkTime', () => {
    expect(thinkTimeMs(600, 0)).toBe(315)
    expect(thinkTimeMs(2300, 0.5)).toBe(1700)
  })

  test('severityScalesWithLevel', () => {
    expect(trainingSeverity(130, 800)).toBe('inaccuracy')
    expect(trainingSeverity(130, 1700)).toBe('mistake')
    expect(trainingSeverity(460, 900)).toBe('blunder')
  })

  test('severityBoundariesAndGood', () => {
    expect(trainingSeverity(0, 800)).toBe('good')
    expect(trainingSeverity(119, 800)).toBe('good')
    expect(trainingSeverity(120, 800)).toBe('inaccuracy')
    expect(trainingSeverity(250, 800)).toBe('mistake')
    expect(trainingSeverity(450, 800)).toBe('blunder')
    expect(trainingSeverity(49, 2000)).toBe('good')
    expect(trainingSeverity(50, 2000)).toBe('inaccuracy')
    expect(trainingSeverity(250, 2000)).toBe('blunder')
    expect(compareSeverity('good', 'blunder')).toBeLessThan(0)
  })
})
