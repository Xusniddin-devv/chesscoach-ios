// Port of QuestionStep.swift: a new player's three questions. The coach asks; the answers are
// three positions side by side, each a board that shows what the answer means, picked with one tap.
import { START_FEN } from '../../core/rules/Rules'
import { t } from '../../i18n'
import { CoachBubble, plain } from '../../ui/Coach'
import { MiniBoard } from '../../ui/components'
import { useIsDesktop, useObserved } from '../../ui/observable'
import type { OnboardingModel } from './OnboardingModel'
import { BarButton, useMeasured } from './OnboardingParts'
import s from './Onboarding.module.css'

interface Option {
  title: string
  detail: string
  fen: string
}

export function question(index: number): { ask: string; options: Option[] } {
  switch (index) {
    case 0:
      return {
        ask: t('First: how well do you know the rules?'),
        options: [
          { title: t('Still learning the moves'), detail: t('The board looks busy'), fen: '8/8/8/3N4/8/8/8/8 w - - 0 1' },
          { title: t('I know the rules'), detail: t('Castling, en passant, the lot'), fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3' },
          { title: t('I know some tactics'), detail: t('Forks, pins, back ranks'), fen: 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1' },
        ],
      }
    case 1:
      return {
        ask: t('Have you played full games?'),
        options: [
          { title: t('Not yet'), detail: t('This will be my first'), fen: START_FEN },
          { title: t('A few'), detail: t('With friends or an app'), fen: 'r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1 w - - 0 6' },
          { title: t('Lots, casually'), detail: t("No rating I'd show"), fen: '8/5pk1/6p1/8/3R4/6P1/5PK1/3r4 w - - 0 40' },
        ],
      }
    default:
      return {
        ask: t('Last one. What do you want first?'),
        options: [
          { title: t('Win more games'), detail: t('Stop giving pieces away'), fen: '4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1' },
          { title: t('Better openings'), detail: t('Moves that make sense'), fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3' },
          { title: t('Finish games'), detail: t('Checkmate patterns'), fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1' },
        ],
      }
  }
}

export function QuestionStep({ model, index }: { model: OnboardingModel; index: number }) {
  useObserved(model)
  const q = question(index)
  const desktop = useIsDesktop()
  const [ref, width] = useMeasured<HTMLDivElement>()
  const board = Math.floor((width - 32 - 2 * 12) / 3)
  return (
    <div className={`${s.screen} ${s.questionScreen}`} data-testid={`onb-question-${index}`} ref={ref}>
      <div className={s.topBar}>
        {model.canGoBack && <BarButton icon="back" label={t('Back')} onClick={model.back} testId="onb-back" />}
        <span className={s.counter}>{t('%lld of 3', index + 1)}</span>
      </div>
      <div className={s.spacer} />
      {desktop ? (
        <h1 className={s.deskAsk}>{plain(q.ask)}</h1>
      ) : (
        <div className={s.ask}>
          <CoachBubble pose={index === 2 ? 'pleased' : 'neutral'} text={q.ask} avatarSize={96} />
        </div>
      )}
      <div className={s.answers}>
        {q.options.map((o, i) => (
          <button key={i} type="button" className={s.answer} onClick={() => model.answer(index, i)} aria-pressed={model.answers[index] === i} data-testid={`onb-answer-${i}`}>
            <span className={`${s.answerBoard} ${model.answers[index] === i ? s.answerOn : ''}`} style={{ width: board, height: board }}>
              <MiniBoard fen={o.fen} size={board} />
            </span>
            <span className={s.answerTitle}>{o.title}</span>
            <span className={s.answerDetail}>{o.detail}</span>
          </button>
        ))}
      </div>
      <div className={s.spacer} />
      <div className={s.spacer} />
    </div>
  )
}
