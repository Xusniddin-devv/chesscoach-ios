// Port of App/Board/BoardLook.swift: the board's look chosen in Settings › Look - square colours
// (or a texture), the piece set, and whether pieces are drawn as characters.
import { useMemo } from 'react'
import { usePref } from '../../data/prefsStore'
import type { Prefs } from '../../data/db'
import { t } from '../../i18n'
import type { Color, PieceKind } from '../../core/rules/Rules'

export type BoardTheme = Prefs['pref.boardTheme']
export type PieceSet = Prefs['pref.pieceSet']
export type PieceCharacters = Prefs['pref.characterSet']

export const BOARD_THEMES: readonly BoardTheme[] = ['stone', 'walnut', 'marble', 'ice']
export const PIECE_SETS: readonly PieceSet[] = ['classic', 'wood', 'marble', 'glass', 'metal']
export const CHARACTER_SETS: readonly PieceCharacters[] = ['family', 'heroes']

export interface ThemeColors {
  light: string
  dark: string
  /** Whole-board image drawn edge to edge in place of flat squares; undefined for flat. */
  texture?: string
}

/** Flat colours; for a textured board, their average (coordinates, promotion picker). */
export function themeColors(theme: BoardTheme): ThemeColors {
  switch (theme) {
    case 'stone':
      return { light: '#d6d9d8', dark: '#7d8483' }
    case 'walnut':
      return { light: '#e4d0b9', dark: '#694a37', texture: '/assets/boards/walnut.webp' }
    case 'marble':
      return { light: '#dddddd', dark: '#75776a', texture: '/assets/boards/marble.webp' }
    case 'ice':
      return { light: '#cdd9e3', dark: '#4f7999', texture: '/assets/boards/ice.webp' }
  }
}

export function themeTitle(theme: BoardTheme): string {
  switch (theme) {
    case 'stone': return t('Stone')
    case 'walnut': return t('Walnut')
    case 'marble': return t('Marble')
    case 'ice': return t('Ice')
  }
}

export function pieceSetTitle(set: PieceSet): string {
  switch (set) {
    case 'classic': return t('Classic')
    case 'wood': return t('Wood')
    case 'marble': return t('Marble')
    case 'glass': return t('Glass')
    case 'metal': return t('Brass')
  }
}

export function characterSetTitle(set: PieceCharacters): string {
  return set === 'family' ? t("Coach's family") : t('Heroes')
}

/** "wk", "bp": colour and kind as the asset files name them. */
export function pieceCode(color: Color, kind: PieceKind): string {
  return `${color}${kind}`
}

/** The image for a piece code in a look: the character style while character pieces are on. */
export function pieceAsset(code: string, set: PieceSet, characters: PieceCharacters | undefined): string {
  return characters ? `/assets/characters/${characters}/${code}.webp` : `/assets/pieces/${set}/${code}.webp`
}

/** The brand (classic) art, for pieces shown as identity (rating tiers), never a board piece. */
export function classicPieceAsset(code: string): string {
  return `/assets/pieces/classic/${code}.webp`
}

export interface BoardLook {
  theme: BoardTheme
  colors: ThemeColors
  coordinates: boolean
  /** The image for "wk", "bp", … in the chosen look. */
  piece: (code: string) => string
}

/** The player's current look; re-renders when Settings changes it. */
export function useBoardLook(): BoardLook {
  const theme = usePref('pref.boardTheme')
  const set = usePref('pref.pieceSet')
  const charactersOn = usePref('pref.characterPieces')
  const characterSet = usePref('pref.characterSet')
  const coordinates = usePref('pref.boardCoordinates')
  return useMemo(() => {
    const characters = charactersOn ? characterSet : undefined
    return {
      theme,
      colors: themeColors(theme),
      coordinates,
      piece: (code: string) => pieceAsset(code, set, characters),
    }
  }, [theme, set, charactersOn, characterSet, coordinates])
}
