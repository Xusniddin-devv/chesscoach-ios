// Port of App/Features/Review/ReviewMoveList.swift: the whole game as a classified list: accuracy
// and how many moves of each class both sides played, then every move with its class.
import { useEffect, useRef } from 'react'
import { moveClassGlyph, moveClassLabel, type MoveClass } from '../../core/analysis/MoveClass'
import type { Color } from '../../core/rules/Rules'
import { t } from '../../i18n'
import { SectionLabel, moveClassColor } from '../../ui/components'
import { oneDecimal } from '../../ui/format'
import { Sheet } from '../../ui/Sheet'
import { moveGroups, type MoveStripItem } from '../shared/GameParts'
import type { ReviewModel } from './ReviewModel'
import s from './Review.module.css'

const SUMMARY_ORDER: MoveClass[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder']

export function ReviewMoveList({ model, onSelect, onClose }: { model: ReviewModel; onSelect: (ply: number) => void; onClose: () => void }) {
  const user = model.snapshot.userColor
  const other: Color = user === 'w' ? 'b' : 'w'
  const verdicts = model.analysis?.verdicts ?? []
  const count = (c: MoveClass, color: Color) => verdicts.filter((v) => v.mover === color && v.classification === c).length
  const items: MoveStripItem[] = model.snapshot.sans.map((san, i) => ({ ply: i + 1, san, moveClass: model.gameVerdict(i + 1)?.classification }))
  const rows = moveGroups(items, model.snapshot.startFen)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' })
  }, [])

  const cell = (item: MoveStripItem | undefined) => {
    if (!item) return <span className={s.listCell} />
    const current = !model.isInBranch && item.ply === model.selectedPly
    return (
      <button
        type="button"
        className={`${s.listCell} ${current ? s.listCurrent : ''}`}
        aria-current={current || undefined}
        aria-label={item.moveClass ? `${item.san}, ${moveClassLabel(item.moveClass)}` : item.san}
        onClick={() => onSelect(item.ply)}
      >
        {item.san}
        {item.moveClass && (
          <span className={s.listGlyph} style={{ color: moveClassColor(item.moveClass) }}>
            {moveClassGlyph(item.moveClass)}
          </span>
        )}
      </button>
    )
  }

  return (
    <Sheet onClose={onClose} background="var(--color-background)" maxHeight="80dvh" label={t('Moves')} testId="move-list">
      <div className={s.list} ref={listRef}>
        <div className={s.grabber} />
        {model.analysis && (
          <div className={s.summary}>
            <div className={s.summaryHead}>
              <SectionLabel>{t('Accuracy')}</SectionLabel>
              <span className={s.flex} />
              <span className={s.column}>{t('You')}</span>
              <span className={s.column}>{model.botName}</span>
            </div>
            <div className={s.summaryHead}>
              <span className={s.flex} />
              <span className={`${s.column} ${s.numeral}`}>{fmt(model.accuracy(user))}</span>
              <span className={`${s.column} ${s.numeral}`}>{fmt(model.accuracy(other))}</span>
            </div>
            {SUMMARY_ORDER.filter((c) => count(c, 'w') + count(c, 'b') > 0).map((c) => (
              <div key={c} className={s.summaryRow}>
                <span className={s.summaryGlyph} style={{ color: moveClassColor(c) }}>
                  {moveClassGlyph(c)}
                </span>
                <span>{moveClassLabel(c)}</span>
                <span className={s.flex} />
                <span className={s.column}>{count(c, user)}</span>
                <span className={s.column}>{count(c, other)}</span>
              </div>
            ))}
          </div>
        )}
        <SectionLabel>{t('Moves')}</SectionLabel>
        <div className={s.rows}>
          {rows.map((row) => (
            <div key={row.number} className={s.row}>
              <span className={s.rowNumber}>{row.number}.</span>
              {cell(row.white)}
              {cell(row.black)}
            </div>
          ))}
        </div>
      </div>
    </Sheet>
  )
}

function fmt(x: number | undefined): string {
  return x === undefined ? '-' : oneDecimal(x)
}
