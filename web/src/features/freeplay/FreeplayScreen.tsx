// Port of App/Features/Freeplay/FreeplayView.swift: the analysis board on the shared scaffold:
// move strip with live grades, both colours' bars, the eval bar, the shown move's grade in the
// status line. Action bar: Edit · Best · Take back · ‹ › · Flip. "Deep" searches to depth 20.
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { getGame } from '../../data/db'
import { useIsPro } from '../../data/player'
import { getEngine } from '../../engine/StockfishEngine'
import { t } from '../../i18n'
import { Board } from '../../ui/board/Board'
import { EvalBar, EVAL_BAR_WIDTH } from '../../ui/board/EvalBar'
import { NavHeader } from '../../ui/NavHeader'
import { useIsBoardWide, useObserved } from '../../ui/observable'
import { playSound, soundForSan } from '../../ui/sound'
import { GameAction } from '../shared/GameParts'
import { GameBoardScaffold } from '../shared/GameBoardScaffold'
import { InfoCard } from '../shared/InfoCard'
import { FreeplayModel } from './FreeplayModel'
import { PositionEditor } from './PositionEditor'
import s from './Freeplay.module.css'

export function FreeplayScreen() {
  const [params] = useSearchParams()
  const id = params.get('id')
  const [model, setModel] = useState<FreeplayModel>()

  useEffect(() => {
    let live = true
    let m: FreeplayModel | undefined
    void (async () => {
      const saved = id ? await getGame(id).catch(() => undefined) : undefined
      if (!live) return
      m = new FreeplayModel(getEngine(), saved)
      setModel(m)
      m.refreshEval()
    })()
    return () => {
      live = false
      if (m) {
        void m.save()
        m.cancel()
      }
    }
  }, [id])

  if (!model) return <div className={s.blank} />
  return <FreeplayView model={model} />
}

/** The engine's score for White: +0.4, -1.2, or #3 for mate in three. */
function evalLabel(whiteCp: number): string {
  const abs = Math.abs(whiteCp)
  const sign = whiteCp < 0 ? '-' : '+'
  if (abs >= 9000) return `${sign}#${Math.max(1, Math.round((10000 - abs) / 10))}`
  return `${sign}${(abs / 100).toFixed(1)}`
}

function FreeplayView({ model }: { model: FreeplayModel }) {
  useObserved(model)
  const pro = useIsPro()
  const wide = useIsBoardWide()
  const toMove = model.displayedFen.split(' ')[1] === 'w' ? t('White to move') : t('Black to move')
  const [editing, setEditing] = useState(false)
  const marks = model.marks

  const [lastCount, setLastCount] = useState(model.moves.length)
  if (lastCount !== model.moves.length) {
    if (model.moves.length > lastCount) playSound(soundForSan(model.sans[model.sans.length - 1]))
    setLastCount(model.moves.length)
  }

  return (
    <>
      <GameBoardScaffold
        header={
          <NavHeader
            title={t('Analysis board')}
            subtitle={wide ? undefined : model.subtitle}
            trailing={
              <button
                type="button"
                className={s.deep}
                style={{ color: model.deep ? 'var(--color-accent)' : undefined }}
                aria-pressed={model.deep}
                aria-label={t('Deep analysis')}
                onClick={() => {
                  if (pro) model.deep = !model.deep
                }}
              >
                {t('Deep')}
              </button>
            }
          />
        }
        moves={model.stripItems}
        startFen={model.startFen}
        currentPly={model.selectedPly > 0 ? model.selectedPly : undefined}
        onSelectPly={(ply) => model.select(ply ?? model.moves.length)}
        top={model.bar(model.orientation === 'w' ? 'b' : 'w')}
        bottom={model.bar(model.orientation)}
        info={
          <InfoCard
            label={t('Evaluation')}
            title={model.isOver ? model.statusText : evalLabel(model.whiteCp)}
            meta={model.isOver ? undefined : toMove}
            rows={[{ label: t('Opening'), value: model.subtitle }]}
            testId="analysis-info"
          />
        }
        status={model.statusText}
        statusAccessory={model.grader.hasError ? { kind: 'action', title: t('Retry'), run: () => model.grader.retry() } : undefined}
        board={(side) => (
          <div className={s.boardWrap} style={{ width: side, height: side }}>
            <EvalBar whiteCp={model.whiteCp} orientation={model.orientation} height={side} style={{ left: -(EVAL_BAR_WIDTH + 1), top: 0 }} />
            <Board
              tracker={model.displayedTracker}
              fen={model.displayedFen}
              orientation={model.orientation}
              interactive={model.interactive}
              size={side}
              lastMove={model.displayedLastMove}
              squareTint={marks}
              badges={marks}
              arrows={model.arrows}
              onMove={(uci) => model.play(uci)}
            />
          </div>
        )}
        actions={
          <>
            <GameAction title={t('Edit')} icon="edit" onClick={() => setEditing(true)} testId="action-edit" />
            <GameAction title={t('Best')} icon="hint" isOn={model.showsBest} onClick={() => model.toggleBest()} disabled={model.isOver} testId="action-best" />
            <GameAction title={t('Take back')} icon="return" onClick={() => model.takeBack()} disabled={!model.canTakeBack} testId="action-take-back" />
            <GameAction title={t('Back')} icon="back" onClick={() => model.step(-1)} disabled={!model.canStepBack} testId="action-back" />
            <GameAction title={t('Forward')} icon="forward" onClick={() => model.step(1)} disabled={!model.canStepForward} testId="action-forward" />
            <GameAction title={t('Flip')} icon="flip" onClick={() => model.flip()} testId="action-flip" />
          </>
        }
      />
      {editing && (
        <PositionEditor
          fen={model.displayedFen}
          onCancel={() => setEditing(false)}
          onAnalyse={(fen) => {
            setEditing(false)
            model.reset(fen)
          }}
        />
      )}
    </>
  )
}
