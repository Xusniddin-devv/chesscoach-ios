// Port of RevealStep.swift: "You're a Knight": the rating, the piece, the ladder of pieces, and
// what the games say.
import type { Verdict } from '../../core/analysis/Classifier'
import type { Motif } from '../../core/analysis/Motifs'
import { currentRatingKey, importPlatformTitle } from '../../core/import/ImportTypes'
import { motifHabit, motifShortName, type Weakness, type WeaknessReport } from '../../core/onboarding/OnboardingAnalysis'
import { NewPlayerAnswers, TrainingPlan } from '../../core/onboarding/TrainingPlan'
import { lessonTrackTitle } from '../../core/lessons/Lesson'
import { ALL_RATING_TIERS, RatingTier } from '../../core/profile/ProfileStats'
import { roundHalfAway } from '../../core/util'
import { t } from '../../i18n'
import { CoachBubble, CoachText } from '../../ui/Coach'
import { MiniBoard } from '../../ui/components'
import { integer } from '../../ui/format'
import { useIsDesktop, useObserved } from '../../ui/observable'
import { ChunkyButton } from '../../ui/training/Chunky'
import type { OnboardingModel } from './OnboardingModel'
import { MoveMarkExtras, OnboardingScaffold, PieceArt, Tally } from './OnboardingParts'
import s from './Onboarding.module.css'

export function RevealStep({ model }: { model: OnboardingModel }) {
  useObserved(model)
  const tier = RatingTier.of(model.rating)
  const toNext = RatingTier.pointsToNext(model.rating)
  const next = RatingTier.next(tier)
  const answers = model.newPlayerAnswers
  // Desktop: the coach (or the habit's position) speaks from the left half.
  const desktop = useIsDesktop()

  return (
    <OnboardingScaffold
      model={model}
      testId="onb-reveal"
      footer={
        <ChunkyButton onClick={() => model.go('goal')} testId="onb-set-goal">
          {t('Set a goal')}
        </ChunkyButton>
      }
    >
      {!desktop && <CoachBubble pose="pleased" text={revealCoachText(model, tier)} avatarSize={80} />}

      <div className={s.heroRow}>
        <div className={s.heroText}>
          <span className={s.secondaryText}>{sourceLabel(model)}</span>
          <span className={s.bigRating} data-testid="onb-rating">
            {integer(model.rating)}
          </span>
          <span className={s.tierName}>{RatingTier.name(tier)}</span>
          {toNext !== undefined && next && (
            <span className={s.secondaryText} style={{ paddingTop: 4, fontVariantNumeric: 'tabular-nums' }}>
              {t('%lld points to %@', toNext, RatingTier.name(next))}
            </span>
          )}
        </div>
        <PieceArt kind={RatingTier.pieceKind(tier)} size={168} className={s.heroPiece} />
      </div>

      <TierLadder current={tier} />

      {model.report && model.platform !== undefined ? <Findings model={model} report={model.report} /> : answers ? <StartingPoints answers={answers} /> : null}
    </OnboardingScaffold>
  )
}

/** Whole sentences per tier: the piece names take different forms in other languages. */
export function revealCoachText(model: OnboardingModel, tier: RatingTier): string {
  if (model.platform === undefined) {
    switch (tier) {
      case 'pawn': return t("Every king started as a pawn. Let's get you moving.")
      case 'knight': return t("You're a Knight. A good place to start.")
      case 'bishop': return t("You're a Bishop. A good place to start.")
      case 'rook': return t("You're a Rook. A good place to start.")
      case 'queen': return t("You're a Queen. A good place to start.")
      case 'king': return t("You're a King. A good place to start.")
    }
  }
  switch (tier) {
    case 'pawn': return t("You're a Pawn. Pawns become queens. Let's walk you up the board.")
    case 'knight': return t("You're a Knight. Solid. Let's make you a Bishop.")
    case 'bishop': return t("You're a Bishop. Solid. Let's make you a Rook.")
    case 'rook': return t("You're a Rook. Solid. Let's make you a Queen.")
    case 'queen': return t("You're a Queen. Solid. Let's make you a King.")
    case 'king': return t("You're a King. I'll keep up. Let's find what still costs you points.")
  }
}

function sourceLabel(model: OnboardingModel): string {
  const platform = model.platform
  const key = model.foundProfile ? currentRatingKey(model.foundProfile) : undefined
  if (!platform || !key) return platform === undefined ? t('Your starting rating') : t('Your rating')
  const site = importPlatformTitle(platform)
  switch (key) {
    case 'rapid': return t('%@ rapid', site)
    case 'blitz': return t('%@ blitz', site)
    case 'classical': return t('%@ classical', site)
    case 'bullet': return t('%@ bullet', site)
    case 'daily': return t('%@ daily', site)
    default: return `${site} ${key}`
  }
}

/** The six tiers as six pieces on a rank; the user's piece stands up, the rest are shadows. */
function TierLadder({ current }: { current: RatingTier }) {
  const at = RatingTier.index(current)
  return (
    <div className={s.ladder} role="img" aria-label={t('Tier %@, of Pawn, Knight, Bishop, Rook, Queen, King', RatingTier.name(current))}>
      {ALL_RATING_TIERS.map((tier, i) => {
        const here = tier === current
        return (
          <div key={tier} className={s.rung}>
            <div className={s.rungPiece}>
              <PieceArt kind={RatingTier.pieceKind(tier)} size={here ? 44 : 32} style={{ opacity: here ? 1 : i < at ? 0.55 : 0.22 }} />
            </div>
            <div className={s.rungBar} style={{ background: here ? 'var(--color-accent)' : i < at ? 'var(--color-text-secondary)' : 'var(--color-surface2)' }} />
            <span className={s.rungValue} style={{ color: here ? 'var(--color-text)' : 'var(--color-text-secondary)' }}>
              {RatingTier.lowerBound(tier)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function Findings({ model, report }: { model: OnboardingModel; report: WeaknessReport }) {
  const top = report.weaknesses[0]
  const orientation = top ? (model.games.find((g) => g.id === top.exampleGameId)?.userColor ?? 'w') : 'w'
  return (
    <div className={s.section} data-testid="onb-findings">
      <h2 className={s.sectionTitle}>{t('What keeps costing you')}</h2>
      {top ? (
        <>
          <WeaknessHero weakness={top} games={report.gamesAnalysed} orientation={orientation} />
          {report.weaknesses.slice(1, 3).map((w) => (
            <div key={w.motif} className={s.weaknessRow}>
              <span>{motifHabit(w.motif)}</span>
              <Tally count={w.count} games={report.gamesAnalysed} compact />
            </div>
          ))}
        </>
      ) : (
        <p className={s.body}>{t("No habit repeats across your games. We'll train broad tactics and see what shows up.")}</p>
      )}
      {report.averageAccuracy !== undefined && (
        <div className={s.accuracyLine}>
          {t('Average accuracy')} <b>{Math.trunc(roundHalfAway(report.averageAccuracy))}</b> {t('across %lld games', report.gamesAnalysed)}
        </div>
      )}
    </div>
  )
}

export function example(motif: Motif, v: Verdict): string {
  const n = v.facts.moveNumber
  const to = v.uci.slice(2, 4)
  const best = v.bestMove.slice(2, 4)
  switch (motif) {
    case 'hanging-piece': return t('Move %lld: nothing guarded the piece you put on [%@].', n, to)
    case 'allowed-fork': return t('Move %lld: after [%@], one reply hit two of your pieces.', n, to)
    case 'missed-capture':
      return best.length === 2 ? t('Move %lld: you went to [%@] while [%@] was free.', n, to, best) : t('Move %lld: a free piece went untaken.', n)
    case 'allowed-mate': return t('Move %lld: [%@] opened the door to mate.', n, to)
    case 'missed-mate':
      return best.length === 2 ? t('Move %lld: you went to [%@]; mate started on [%@].', n, to, best) : t('Move %lld: mate was on the board.', n)
    case 'opening-principle': return t('Move %lld: the queen came out before the pieces.', n)
  }
}

/** The top habit with the position where it cost the most, the bad move marked. */
function WeaknessHero({ weakness, games, orientation }: { weakness: Weakness; games: number; orientation: 'w' | 'b' }) {
  const ex = weakness.example
  const desktop = useIsDesktop()
  return (
    <div className={s.weaknessHero}>
      {ex && !desktop && (
        <div className={s.boardWrap} style={{ width: 120, height: 120, flex: 'none' }}>
          <MiniBoard fen={ex.facts.fenBefore} size={120} orientation={orientation} highlight={ex.uci.slice(2, 4)} badge="blunder" />
          <MoveMarkExtras uci={ex.uci} bestUci={ex.bestMove} orientation={orientation} size={120} />
        </div>
      )}
      <div className={s.weaknessText}>
        <span className={s.habit}>{motifHabit(weakness.motif)}</span>
        {ex && (
          <span className={s.example}>
            <CoachText text={example(weakness.motif, ex)} />
          </span>
        )}
        <Tally count={weakness.count} games={games} />
      </div>
    </div>
  )
}

function StartingPoints({ answers }: { answers: NewPlayerAnswers }) {
  return (
    <div className={s.section} data-testid="onb-starting-points">
      <h2 className={s.sectionTitle}>{t("Where we'll start")}</h2>
      {NewPlayerAnswers.weaknesses(answers).map((motif) => (
        <div key={motif} className={s.startRow}>
          <span className={s.habit}>{motifShortName(motif)}</span>
          <span className={s.secondaryText}>{lessonTrackTitle(TrainingPlan.lessonTrack(motif))}</span>
        </div>
      ))}
    </div>
  )
}
