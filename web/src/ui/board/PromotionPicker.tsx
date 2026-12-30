// Port of App/Board/PromotionPicker.swift: the four pieces of the mover's colour on a strip of
// board squares; no default choice (never auto-queen).
import type { Color, PieceKind } from '../../core/rules/Rules'
import { t } from '../../i18n'
import { SectionLabel } from '../components'
import { Sheet } from '../Sheet'
import { useBoardLook } from './BoardLook'
import s from './PromotionPicker.module.css'

const KINDS: PieceKind[] = ['q', 'r', 'b', 'n']

export function pieceKindName(kind: PieceKind): string {
  switch (kind) {
    case 'q': return t('Queen')
    case 'r': return t('Rook')
    case 'b': return t('Bishop')
    case 'n': return t('Knight')
    case 'k': return t('King')
    case 'p': return t('Pawn')
  }
}

export function PromotionPicker({ color, onPick, onCancel }: { color: Color; onPick: (kind: PieceKind) => void; onCancel: () => void }) {
  const look = useBoardLook()
  return (
    <Sheet onClose={onCancel} label={t('PROMOTE TO')} testId="promotion">
      <div className={s.body}>
        {/* The catalog's "PROMOTE TO" in sentence case: no all-caps tracked labels. */}
        <SectionLabel className={s.label}>{t('PROMOTE TO')}</SectionLabel>
        <div className={s.strip}>
          {KINDS.map((kind, i) => (
            <button
              key={kind}
              type="button"
              aria-label={pieceKindName(kind)}
              data-testid={`promote-${kind}`}
              style={{ background: i % 2 === 0 ? look.colors.light : look.colors.dark }}
              onClick={() => onPick(kind)}
            >
              <img src={look.piece(`${color}${kind}`)} alt="" draggable={false} />
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}
