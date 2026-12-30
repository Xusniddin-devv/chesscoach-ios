import { beforeAll, describe, expect, test } from 'vitest'
import { PuzzleBank } from './PuzzleBank'
import { bestAfter, clockText, rushIsOver, rushQueue, rushScore, rushStrikes, rushTarget, RushAllowance, seededRandom, RUSH_MAX_MOVES, type RushResult } from './PuzzleRush'
import { challengeOutcome, challengeUrl, cleanName, decodeChallenge, encodeChallenge, CHALLENGE_LIMITS } from './Challenge'

beforeAll(async () => {
  await PuzzleBank.load()
})

const r = (solved: boolean, i = 0): RushResult => ({ id: `p${i}`, rating: 600, solved })

describe('puzzle rush', () => {
  test('targetClimbsFortyAPuzzleAndStopsAt2300', () => {
    expect(rushTarget(0)).toBe(500)
    expect(rushTarget(10)).toBe(900)
    expect(rushTarget(25)).toBe(1500)
    expect(rushTarget(200)).toBe(2300)
  })

  test('seededRandomRepeats', () => {
    const a = seededRandom(42)
    const b = seededRandom(42)
    const xs = Array.from({ length: 5 }, () => a())
    expect(Array.from({ length: 5 }, () => b())).toEqual(xs)
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true)
    expect(seededRandom(43)()).not.toBe(xs[0])
  })

  test('queueIsTheSameForTheSameSeedShortUniqueAndGetsHarder', () => {
    const q1 = rushQueue(123456, PuzzleBank.all)
    const q2 = rushQueue(123456, PuzzleBank.all)
    expect(q1.map((p) => p.id)).toEqual(q2.map((p) => p.id))
    expect(q1.length).toBe(80)
    expect(new Set(q1.map((p) => p.id)).size).toBe(q1.length)
    expect(q1.every((p) => p.moves.length <= RUSH_MAX_MOVES)).toBe(true)
    const avg = (from: number, to: number) => q1.slice(from, to).reduce((s, p) => s + p.rating, 0) / (to - from)
    expect(avg(0, 10)).toBeLessThan(avg(10, 20))
    expect(avg(10, 20)).toBeLessThan(avg(30, 40))
    q1.slice(0, 30).forEach((p, i) => expect(Math.abs(p.rating - rushTarget(i))).toBeLessThanOrEqual(120))
    expect(rushQueue(654321, PuzzleBank.all).map((p) => p.id)).not.toEqual(q1.map((p) => p.id))
  })

  test('scoreCountsSolvesStrikesCountMisses', () => {
    const results = [r(true), r(false, 1), r(true, 2), r(true, 3)]
    expect(rushScore(results)).toBe(3)
    expect(rushStrikes(results)).toBe(1)
  })

  test('runEndsOnTheClockTheThirdStrikeOrAnEmptyQueue', () => {
    const two = [r(false), r(false, 1), r(true, 2)]
    expect(rushIsOver({ results: two, queueLength: 80, remainingMs: 5000, maxStrikes: 3 })).toBe(false)
    expect(rushIsOver({ results: [...two, r(false, 3)], queueLength: 80, remainingMs: 5000, maxStrikes: 3 })).toBe(true)
    expect(rushIsOver({ results: two, queueLength: 80, remainingMs: 0, maxStrikes: 3 })).toBe(true)
    expect(rushIsOver({ results: two, queueLength: 3 })).toBe(true)
    // A puzzle set has no clock and no strike limit.
    expect(rushIsOver({ results: [r(false), r(false, 1), r(false, 2)], queueLength: 10 })).toBe(false)
  })

  test('clockRoundsUp', () => {
    expect(clockText(180_000)).toBe('3:00')
    expect(clockText(161_200)).toBe('2:42')
    expect(clockText(400)).toBe('0:01')
    expect(clockText(-5)).toBe('0:00')
  })

  test('freePlayersGetOneRunADay', () => {
    expect(RushAllowance.canStart(false, undefined, '2026-12-14')).toBe(true)
    expect(RushAllowance.canStart(false, '2026-12-13', '2026-12-14')).toBe(true)
    expect(RushAllowance.canStart(false, '2026-12-14', '2026-12-14')).toBe(false)
    expect(RushAllowance.canStart(true, '2026-12-14', '2026-12-14')).toBe(true)
  })

  test('bestScore', () => {
    expect(bestAfter(undefined, 12)).toEqual({ best: 12, isNew: true })
    expect(bestAfter(undefined, 0)).toEqual({ best: 0, isNew: false })
    expect(bestAfter(15, 12)).toEqual({ best: 15, isNew: false })
    expect(bestAfter(15, 16)).toEqual({ best: 16, isNew: true })
  })
})

describe('challenge links', () => {
  test('rushRoundTrips', () => {
    const c = { mode: 'rush' as const, seed: 987654321, score: 23, name: 'Aziz' }
    const hash = encodeChallenge(c)
    expect(hash).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeChallenge(`#${hash}`)).toEqual(c)
    expect(challengeUrl('https://chessc.kalandarov.uz/', c)).toBe(`https://chessc.kalandarov.uz/challenge#${hash}`)
  })

  test('setRoundTripsWithUnicodeNameAndWithoutName', () => {
    const c = { mode: 'set' as const, ids: ['02u0t', '06yGB', '0S92h'], score: 2, name: 'Oʻtkir Ёлка' }
    expect(decodeChallenge(encodeChallenge(c))).toEqual(c)
    const anon = { mode: 'set' as const, ids: ['02u0t'], score: 1 }
    expect(decodeChallenge(encodeChallenge(anon))).toEqual(anon)
  })

  const raw = (o: unknown) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

  test('rejectsMalformedPayloads', () => {
    expect(decodeChallenge('')).toBeUndefined()
    expect(decodeChallenge('#')).toBeUndefined()
    expect(decodeChallenge('#not base64!')).toBeUndefined()
    expect(decodeChallenge(`#${raw('just a string')}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw([1, 2])}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 2, m: 'rush', s: 5, sc: 1 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'blitz', s: 5, sc: 1 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'rush', s: 0, sc: 1 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'rush', s: 1.5, sc: 1 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'rush', s: 5, sc: -1 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'rush', s: 5, sc: 9999 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'rush', s: '5', sc: 1 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'set', ids: [], sc: 0 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'set', ids: ['02u0t', '02u0t'], sc: 0 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'set', ids: ['../x'], sc: 0 })}`)).toBeUndefined()
    expect(decodeChallenge(`#${raw({ v: 1, m: 'set', ids: ['02u0t'], sc: 2 })}`)).toBeUndefined()
    const many = Array.from({ length: CHALLENGE_LIMITS.ids + 1 }, (_, i) => `a${String(i).padStart(4, '0')}`)
    expect(decodeChallenge(`#${raw({ v: 1, m: 'set', ids: many, sc: 0 })}`)).toBeUndefined()
    expect(decodeChallenge('#' + 'A'.repeat(CHALLENGE_LIMITS.hash + 1))).toBeUndefined()
    // Bytes that aren't UTF-8.
    expect(decodeChallenge('#' + btoa('\xff\xfe{').replace(/=+$/, ''))).toBeUndefined()
  })

  test('namesAreCleanedAndCapped', () => {
    expect(cleanName('  <img src=x onerror=alert(1)>  ')).toBe('img src=x onerror=al')
    expect(cleanName('**bold** [e4]')).toBe('bold e4')
    expect(cleanName(`a${String.fromCharCode(0)}b${String.fromCharCode(0x202e)}c\nd`)).toBe('abc d')
    expect(cleanName('x'.repeat(50))).toHaveLength(CHALLENGE_LIMITS.name)
    expect(cleanName('😀'.repeat(30))).toBe('😀'.repeat(20))
    expect(cleanName('   ')).toBeUndefined()
    expect(cleanName(42)).toBeUndefined()
    const decoded = decodeChallenge(raw({ v: 1, m: 'rush', s: 7, sc: 3, n: '<script>alert(1)</script>' + 'y'.repeat(40) }))
    expect(decoded?.name).toBe('scriptalert(1)/scrip')
    // A name that cleans to nothing is dropped, the challenge stays.
    expect(decodeChallenge(raw({ v: 1, m: 'rush', s: 7, sc: 3, n: '<>' }))).toEqual({ mode: 'rush', seed: 7, score: 3 })
  })

  test('outcome', () => {
    expect(challengeOutcome(5, 3)).toBe('won')
    expect(challengeOutcome(3, 5)).toBe('lost')
    expect(challengeOutcome(4, 4)).toBe('tied')
  })
})
