import { expect, test } from 'vitest'
import { classifyPlayed, type Verdict } from '../analysis/Classifier'
import { GAME_ANALYSIS_CURRENT_VERSION, makeGameAnalysis } from '../analysis/GameAnalysis'
import type { PVLine, Score } from '../engine/EngineTypes'
import { PlayerProfile } from '../play/PlayerProfile'
import {
  GameResult, SnapshotSource, decodeSnapshot, encodeSnapshot, isFreeplay, isImported, makeSnapshot, type GameSnapshot,
} from './GameSnapshot'

const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const knightFen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'
const line = (score: Score, pv: string[] = []): PVLine => ({ multipv: 1, depth: 14, score, pv })

function hangingKnightVerdict(): Verdict {
  return classifyPlayed({
    fenBefore: knightFen, fenAfter: 'r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 3 3',
    playedUci: 'f3g5', playedSan: 'Ng5', mover: 'w', ply: 5,
    before: { bestMove: 'd2d4', lines: [line({ cp: 20 }, ['d2d4'])] },
    after: { bestMove: 'd8g5', lines: [line({ cp: 300 }, ['d8g5'])] },
  })
}

function matingVerdict(): Verdict {
  return classifyPlayed({
    fenBefore: startFen, fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    playedUci: 'e2e4', playedSan: 'e4', mover: 'w', ply: 1,
    before: { bestMove: 'e2e4', lines: [line({ mate: 3 }, ['e2e4'])] },
    after: { bestMove: 'e7e5', lines: [line({ mate: -3 }, ['e7e5'])] },
  })
}

function sampleSnapshot(): GameSnapshot {
  return makeSnapshot({
    id: '6F1C2B3A-4D5E-4F60-8172-93A4B5C6D7E8', date: new Date(1_790_000_000 * 1000), botId: 'bot-800', userColor: 'w',
    mode: 'training', startFen, moves: ['e2e4', 'g1f3', 'f3g5'], sans: ['e4', 'Nf3', 'Ng5'], result: GameResult.ongoing,
    verdicts: [matingVerdict(), hangingKnightVerdict()], analysisVersion: 1, playerRatingUsed: 800,
  })
}

/** Through a JSON string, like a stored blob. */
const roundTrip = (s: GameSnapshot) => decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(s))))
const sampleJSON = (): Record<string, unknown> => JSON.parse(JSON.stringify(encodeSnapshot(sampleSnapshot())))

test('roundTripsThroughJSON', () => {
  const snapshot = sampleSnapshot()
  const decoded = roundTrip(snapshot)
  expect(decoded).toEqual(snapshot)
  expect(decoded.analysisVersion).toBe(1)
  expect(decoded.verdicts.length).toBe(2)
  expect(decoded.verdicts[1].motifs).toEqual(['hanging-piece'])
  expect(decoded.verdicts[0].mateBefore).toBe(3)
})

test('encodingIsDeterministic', () => {
  const s = sampleSnapshot()
  expect(JSON.stringify(encodeSnapshot(s))).toBe(JSON.stringify(encodeSnapshot(s)))
})

test('roundTripsFractionalDate', () => {
  const s = sampleSnapshot()
  s.date = new Date(978_307_200_000 + 780_000_000_123)
  expect(roundTrip(s)).toEqual(s)
  s.date = new Date()
  expect(roundTrip(s)).toEqual(s)
})

test('newSnapshotsCarrySchemaVersion1', () => {
  expect(sampleSnapshot().schemaVersion).toBe(1)
  expect(sampleJSON().schemaVersion).toBe(1)
})

test('decodesBlobMissingOptionalAndNewerFields', () => {
  const json = sampleJSON()
  for (const k of ['schemaVersion', 'sans', 'verdicts', 'analysisVersion', 'playerRatingUsed', 'analysis', 'openingName']) delete json[k]
  const decoded = decodeSnapshot(json)
  const sample = sampleSnapshot()
  expect(decoded.id).toBe(sample.id)
  expect(decoded.date).toEqual(sample.date)
  expect(decoded.botId).toBe(sample.botId)
  expect(decoded.userColor).toBe(sample.userColor)
  expect(decoded.moves).toEqual(sample.moves)
  expect(decoded.schemaVersion).toBe(1)
  expect(decoded.startFen).toBe(sample.startFen)
  expect(decoded.sans).toEqual([])
  expect(decoded.verdicts).toEqual([])
  expect(decoded.analysisVersion).toBe(1)
  expect(decoded.playerRatingUsed).toBe(PlayerProfile.defaultRating)
  expect(decoded.mode).toBe(sample.mode)
  expect(decoded.result).toBe(sample.result)
  expect(decoded.analysis).toBeUndefined()
  expect(decoded.openingName).toBeUndefined()
})

test('decodesVerdictMissingOptionalFields', () => {
  const json = sampleJSON()
  const verdicts = json.verdicts as Record<string, unknown>[]
  for (const k of ['motifs', 'bestLineSan', 'bestSan', 'mateBefore', 'mateAfter']) delete verdicts[1][k]
  const facts = verdicts[1].facts as Record<string, unknown>
  for (const k of ['bestPv', 'bestReplyUci', 'mateForMoverBefore', 'mateAgainstMoverAfter']) delete facts[k]
  const v = decodeSnapshot(json).verdicts[1]
  expect(v.classification).toBe(hangingKnightVerdict().classification)
  expect(v.motifs).toEqual([])
  expect(v.bestLineSan).toEqual([])
  expect(v.bestSan).toBe(v.bestMove)
  expect(v.facts.bestPv).toEqual([])
  expect(v.facts.bestReplyUci).toBe('')
})

test('unknownFieldsAreIgnored', () => {
  const json = sampleJSON()
  json.schemaVersion = 2
  json.somethingAddedLater = { a: 1 }
  ;(json.verdicts as Record<string, unknown>[])[0].somethingAddedLater = true
  const decoded = decodeSnapshot(json)
  expect(decoded.schemaVersion).toBe(2)
  expect(decoded.verdicts.length).toBe(2)
})

test('corruptVerdictIsDroppedNotTheGame', () => {
  const json = sampleJSON()
  const verdicts = json.verdicts as Record<string, unknown>[]
  verdicts[0].classification = 'not-a-class'
  json.verdicts = [...verdicts, { ply: 'garbage' }]
  const decoded = decodeSnapshot(json)
  expect(decoded.moves).toEqual(sampleSnapshot().moves)
  expect(decoded.verdicts).toEqual([hangingKnightVerdict()])
})

test('unknownMotifIsDroppedNotTheVerdict', () => {
  const json = sampleJSON()
  ;(json.verdicts as Record<string, unknown>[])[1].motifs = ['hanging-piece', 'added-later']
  expect(decodeSnapshot(json).verdicts[1].motifs).toEqual(['hanging-piece'])
})

test('missingCoreFieldStillFails', () => {
  const json = sampleJSON()
  delete json.moves
  expect(() => decodeSnapshot(json)).toThrow()
})

test('storedRawValuesArePinned', () => {
  expect(GameResult).toEqual({ whiteWins: '1-0', blackWins: '0-1', draw: '1/2-1/2', ongoing: '*' })
  for (const raw of ['1-0', '0-1', '1/2-1/2', '*']) {
    const json = sampleJSON()
    json.result = raw
    expect(decodeSnapshot(json).result).toBe(raw)
  }
  for (const raw of ['training', 'silent']) {
    const json = sampleJSON()
    json.mode = raw
    expect(decodeSnapshot(json).mode).toBe(raw)
  }
})

test('missingResultFailsToDecode', () => {
  const json = sampleJSON()
  delete json.result
  expect(() => decodeSnapshot(json)).toThrow()
})

test('missingStartFenFailsToDecode', () => {
  const json = sampleJSON()
  delete json.startFen
  expect(() => decodeSnapshot(json)).toThrow()
})

test('missingModeFailsToDecode', () => {
  const json = sampleJSON()
  delete json.mode
  expect(() => decodeSnapshot(json)).toThrow()
})

test('analysisRoundTrips', () => {
  const s = sampleSnapshot()
  s.openingName = "King's Pawn Game"
  s.analysis = makeGameAnalysis({
    depth: 14, verdicts: [matingVerdict(), hangingKnightVerdict()], whiteWin: [50, 55.5, 60, 20], accuracyWhite: 87.5, accuracyBlack: 92.25,
  })
  const decoded = roundTrip(s)
  expect(decoded).toEqual(s)
  expect(decoded.analysis?.version).toBe(GAME_ANALYSIS_CURRENT_VERSION)
  expect(decoded.analysis?.whiteWin.length).toBe(4)
  expect(decoded.openingName).toBe("King's Pawn Game")
  expect(GAME_ANALYSIS_CURRENT_VERSION).toBe(1)
})

test('oldBlobWithoutAnalysisDecodes', () => {
  const json = sampleJSON()
  delete json.analysis
  delete json.openingName
  const decoded = decodeSnapshot(json)
  expect(decoded.analysis).toBeUndefined()
  expect(decoded.openingName).toBeUndefined()
  expect(decoded.verdicts.length).toBe(2)
})

test('corruptAnalysisIsDroppedNotTheGame', () => {
  const json = sampleJSON()
  json.analysis = { depth: 'garbage' }
  const decoded = decodeSnapshot(json)
  expect(decoded.analysis).toBeUndefined()
  expect(decoded.moves).toEqual(sampleSnapshot().moves)
})

test('snapshotSourceIsOptionalAndRoundTrips', () => {
  const s = sampleSnapshot()
  expect(s.source).toBeUndefined()
  expect(isFreeplay(s)).toBe(false)
  s.source = SnapshotSource.freeplay
  const decoded = roundTrip(s)
  expect(isFreeplay(decoded)).toBe(true)
  expect(decoded).toEqual(s)
})

test('freeplayIsNotAnImportAndImportsAreNotFreeplay', () => {
  const s = sampleSnapshot()
  s.source = SnapshotSource.freeplay
  expect(isFreeplay(s) && !isImported(s)).toBe(true)
  for (const platform of [SnapshotSource.chesscom, SnapshotSource.lichess]) {
    s.source = platform
    expect(isImported(s) && !isFreeplay(s)).toBe(true)
  }
  s.source = undefined
  expect(!isImported(s) && !isFreeplay(s)).toBe(true)
})
