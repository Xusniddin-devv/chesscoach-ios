// Opening a pro game: the broadcast's PGN for that board becomes a stored game (source "pro") that
// Review shows like any other, and a live one is brought up to date from the broadcast.
import type { GameSnapshot, ProSide } from '../core/persistence/GameSnapshot'
import type { Color } from '../core/rules/Rules'
import { getGame, saveGame } from '../data/db'
import { ProApi } from './api'
import type { ProGameRow } from './broadcast'
import { proGameId, proSnapshot, type ProPgnGame } from './pgn'

const sameLine = (a: GameSnapshot, b: GameSnapshot) => a.result === b.result && a.moves.join(' ') === b.moves.join(' ')

/** Both players' photos from the event's page (by FIDE id); empty when it can't be read. */
export async function tourPhotos(tourId: string | undefined, white: ProSide, black: ProSide): Promise<Partial<Record<Color, string>>> {
  if (!tourId || (white.fideId === undefined && black.fideId === undefined)) return {}
  const answer = await ProApi.tour(tourId).catch(() => undefined)
  const photos = answer?.data.photos ?? {}
  const of = (side: ProSide) => (side.fideId !== undefined ? photos[String(side.fideId)] : undefined)
  const out: Partial<Record<Color, string>> = {}
  const w = white.photo ?? of(white)
  const b = black.photo ?? of(black)
  if (w) out.w = w
  if (b) out.b = b
  return out
}

/**
 * Stores `game` unless the same game with the same moves is already stored (its analysis stays);
 * a stored copy without the players' photos gets them.
 */
export async function storeProGame(game: ProPgnGame, extra: Parameters<typeof proSnapshot>[1] = {}): Promise<string | undefined> {
  const snapshot = proSnapshot(game, extra)
  if (!snapshot) return undefined
  const existing = await getGame(snapshot.id).catch(() => undefined)
  if (existing && sameLine(existing, snapshot)) {
    const pro = existing.pro
    const photos = snapshot.pro
    if (pro && photos && ((!pro.white.photo && photos.white.photo) || (!pro.black.photo && photos.black.photo))) {
      await saveGame({ ...existing, pro: { ...pro, white: { ...pro.white, photo: pro.white.photo ?? photos.white.photo }, black: { ...pro.black, photo: pro.black.photo ?? photos.black.photo } } })
    }
    return existing.id
  }
  await saveGame(snapshot)
  return snapshot.id
}

/** A stored pro game with its players' photos filled in from the event when they were missing. */
export async function withProPhotos(snapshot: GameSnapshot): Promise<GameSnapshot> {
  const pro = snapshot.pro
  if (!pro || (pro.white.photo && pro.black.photo)) return snapshot
  const photos = await tourPhotos(pro.tourId, pro.white, pro.black)
  if (!photos.w && !photos.b) return snapshot
  const next: GameSnapshot = { ...snapshot, pro: { ...pro, white: { ...pro.white, photo: photos.w }, black: { ...pro.black, photo: photos.b } } }
  await saveGame(next).catch(() => undefined)
  return next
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
