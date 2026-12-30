// Port of ChessCore/Analysis/MoveClass.swift.
import { t } from '../../i18n'

export const ALL_MOVE_CLASSES = [
  'book', 'brilliant', 'great', 'best', 'excellent', 'good', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder',
] as const
export type MoveClass = (typeof ALL_MOVE_CLASSES)[number]

export function isMoveClass(x: unknown): x is MoveClass {
  return typeof x === 'string' && (ALL_MOVE_CLASSES as readonly string[]).includes(x)
}

export function moveClassLabel(c: MoveClass): string {
  switch (c) {
    case 'book': return t('Book')
    case 'brilliant': return t('Brilliant')
    case 'great': return t('Great')
    case 'best': return t('Best')
    case 'excellent': return t('Excellent')
    case 'good': return t('Good')
    case 'forced': return t('Forced')
    case 'inaccuracy': return t('Inaccuracy')
    case 'mistake': return t('Mistake')
    case 'miss': return t('Miss')
    case 'blunder': return t('Blunder')
  }
}

export function moveClassGlyph(c: MoveClass): string {
  switch (c) {
    case 'book': return 'B'
    case 'brilliant': return '!!'
    case 'great': return '!'
    case 'best': return '★'
    case 'excellent':
    case 'good': return '✓'
    case 'forced': return '→'
    case 'inaccuracy': return '?!'
    case 'mistake': return '?'
    case 'miss': return '✗'
    case 'blunder': return '??'
  }
}

export function isNegativeClass(c: MoveClass): boolean {
  return c === 'inaccuracy' || c === 'mistake' || c === 'miss' || c === 'blunder'
}
