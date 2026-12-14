// Opening a pro game: the broadcast's PGN for that board becomes a stored game (source "pro") that
// Review shows like any other, and a live one is brought up to date from the broadcast.
import type { GameSnapshot } from '../core/persistence/GameSnapshot'
import type { Color } from '../core/rules/Rules'
import { getGame, saveGame } from '../data/db'
import { ProApi } from './api'
import type { ProGameRow } from './broadcast'
import { proGameId, proSnapshot, type ProPgnGame } from './pgn'

const sameLine = (a: GameSnapshot, b: GameSnapshot) => a.result === b.result && a.moves.join(' ') === b.moves.join(' ')

/** Stores `game` unless the same game with the same moves is already stored (its analysis stays). */
export async function storeProGame(game: ProPgnGame, extra: Parameters<typeof proSnapshot>[1] = {}): Promise<string | undefined> {
  const snapshot = proSnapshot(game, extra)
  if (!snapshot) return undefined
  const existing = await getGame(snapshot.id).catch(() => undefined)
  if (existing && sameLine(existing, snapshot)) return existing.id
  await saveGame(snapshot)
  return snapshot.id
}

/** A board from a round list: its PGN from the round, stored. Undefined when it can't be read. */
export async function storeProRow(row: ProGameRow, o: { tourId?: string; roundName?: string; live: boolean; side?: Color }): Promise<string | undefined> {
  const kept = await getGame(proGameId(row.id)).catch(() => undefined)
  try {
    const answer = await ProApi.roundPgn(row.roundId, o.live)
    const game = answer.data.find((g) => g.gameId === row.id) ?? answer.data.find((g) => g.white.name === row.white.name && g.black.name === row.black.name)
    if (!game) return kept?.id
    return (await storeProGame(game, { side: o.side, tourId: o.tourId, roundName: o.roundName, photos: { w: row.white.photo, b: row.black.photo } })) ?? kept?.id
  } catch {
    // Offline: a game opened before still opens.
    return kept?.id
  }
}

/** A live pro game with the broadcast's newer moves or result, stored; undefined when nothing changed. */
export async function refreshProGame(snapshot: GameSnapshot): Promise<GameSnapshot | undefined> {
  const pro = snapshot.pro
  if (!pro?.roundId || !pro.gameId) return undefined
  const answer = await ProApi.roundPgn(pro.roundId, true).catch(() => undefined)
  const game = answer?.data.find((g) => g.gameId === pro.gameId)
  if (!game) return undefined
  const next = proSnapshot(game, { side: snapshot.userColor, tourId: pro.tourId, roundName: pro.round, photos: { w: pro.white.photo, b: pro.black.photo } })
  if (!next || sameLine(next, snapshot)) return undefined
  await saveGame(next)
  return next
}
