// Port of App/Features/Profile/ProfileView.swift: the You tab. Your piece (rating tier) with the
// way to the next one, your last games as a filmstrip of final positions (→ Review), how you move
// (accuracy and the quality of your moves per game), and what keeps costing you (habits, shown on
// a real position, with "Fix it" puzzles). The gear opens Settings.
import { Link } from 'react-router'
import { motifHeadline, motifTitle, RatingTier } from '../../core/profile/ProfileStats'
import { useIsPro } from '../../data/player'
import { ProfileModel, useProfileData, type MoveQuality, type Weakness } from '../../data/profileModel'
import { useRepertoire } from '../../data/repertoire'
import { hasRepertoire, OpeningsOverview, SeeAll } from '../repertoire/RepertoireParts'
import { WeaknessAllowance } from '../../data/training'
import { getLanguage, t } from '../../i18n'
import { classicPieceAsset } from '../../ui/board/BoardLook'
import { Icon, MiniBoard } from '../../ui/components'
import { DeskCard, DeskPage, DeskSectionTitle, tileGrid, useWidth } from '../../ui/desk/Desk'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import { UpgradeButton } from '../../ui/ProGate'
import { GameThumb } from '../home/HomeScreen'
import { FIX_COUNT, useFixIt } from './fixIt'
import { RatingChart } from './RatingChart'
import p from '../../ui/page.module.css'
import s from './Profile.module.css'

export function ProfileScreen() {
  useLanguage()
  const isPro = useIsPro()
  const desktop = useIsDesktop()
  const data = useProfileData()
  const repertoire = useRepertoire()
  const fix = useFixIt(data)

  if (!data) return <div className={`${p.page} ${p.loading}`} />
  const { model, profileRow } = data

  const goal =
    profileRow?.goalRating !== undefined ? { target: profileRow.goalRating, by: profileRow.goalDate, current: model.rating ?? profileRow.currentRating } : undefined

  const accuracy = model.recentAccuracy
  const weaknesses = model.weaknesses
  const split = WeaknessAllowance.split(weaknesses, isPro)
  const graded = model.gradedGames

  const habits = weaknesses.length > 0 && (
    <>
      {split.open[0] && <WeaknessCard weakness={split.open[0]} gradedGames={graded} onFix={() => void fix(split.open[0].motif)} />}
      <div className={s.rows}>
        {split.open.slice(1).map((w) => (
          <WeaknessRow key={w.motif} weakness={w} gradedGames={graded} locked={false} />
        ))}
        {split.locked.length > 0 && (
          <UpgradeButton feature="allWeaknesses">
            {split.locked.map((w) => (
              <WeaknessRow key={w.motif} weakness={w} gradedGames={graded} locked />
            ))}
            <span className={s.unlock}>
              <Icon name="lock" size={14} />
              {t('See all your habits with Pro')}
            </span>
          </UpgradeButton>
        )}
      </div>
    </>
  )

  if (desktop) {
    return (
      <DeskPage
        title={t('You')}
        trailing={
          <Link to="/you/settings" className={s.gear} aria-label={t('Settings')} data-testid="open-settings">
            <Icon name="settings" size={24} />
          </Link>
        }
        testId="you-tab"
        rail={
          <>
            <DeskCard title={t('Your rating')} testId="rating-card">
              <RatingChart points={data.history} compact />
            </DeskCard>
            {accuracy && (
              <DeskCard title={t('How you move')}>
                <div className={s.accuracyRow} style={{ paddingBottom: 0 }}>
                  <span className={s.accuracy}>{Math.round(accuracy.value)}</span>
                  <span className={p.secondary}>{accuracy.games === 1 ? t('accuracy, last 1 game') : t('accuracy, last %lld games', accuracy.games)}</span>
                </div>
                {model.moveQuality.length > 0 && <MoveQualityRibbon columns={model.moveQuality} />}
              </DeskCard>
            )}
            {habits && (
              <DeskCard title={t('What keeps costing you')} className={s.deskHabits}>
                {habits}
              </DeskCard>
            )}
          </>
        }
      >
        <div className={s.deskHero}>
          <PieceHero model={model} goal={goal} />
        </div>
        <DeskSectionTitle text={t('Your last games')} />
        {model.games.length === 0 ? <p className={`${p.secondary} ${s.para}`}>{t('Play a bot and your games show up here.')}</p> : <GamesGrid games={model.games.slice(0, 12)} />}
        {hasRepertoire(repertoire) && (
          <section data-testid="you-openings" className={s.deskSection}>
            <DeskSectionTitle text={t('Your openings')} trailing={<SeeAll />} />
            <OpeningsOverview data={repertoire} desk />
          </section>
        )}
      </DeskPage>
    )
  }

  return (
    <div className={p.page} data-testid="you-tab">
      <div className={s.titleRow}>
        <h1 className={p.largeTitle}>{t('You')}</h1>
        <Link to="/you/settings" className={s.gear} aria-label={t('Settings')} data-testid="open-settings">
          <Icon name="settings" size={24} />
        </Link>
      </div>
      <PieceHero model={model} goal={goal} />

      <h2 className={s.section}>{t('Your rating')}</h2>
      <RatingChart points={data.history} />

      <h2 className={s.section}>{t('Your last games')}</h2>
      {model.games.length === 0 ? (
        <p className={`${p.secondary} ${s.para}`}>{t('Play a bot and your games show up here.')}</p>
      ) : (
        <div className={s.strip}>
          {model.games.slice(0, 20).map((g) => (
            <Link key={g.snapshot.id} to={`/review/${g.snapshot.id}`} className={s.thumb} data-testid="profile-game">
              <GameThumb game={g} />
            </Link>
          ))}
        </div>
      )}

      {accuracy && (
        <>
          <h2 className={s.section}>{t('How you move')}</h2>
          <div className={s.accuracyRow}>
            <span className={s.accuracy}>{Math.round(accuracy.value)}</span>
            <span className={p.secondary}>{accuracy.games === 1 ? t('accuracy, last 1 game') : t('accuracy, last %lld games', accuracy.games)}</span>
            {model.accuracyDelta !== undefined && Math.round(model.accuracyDelta) !== 0 && (
              <span
                className={s.delta}
                style={{ color: model.accuracyDelta > 0 ? 'var(--color-accent)' : undefined }}
                aria-label={model.accuracyDelta > 0 ? t('up %lld on the games before', Math.abs(Math.round(model.accuracyDelta))) : t('down %lld on the games before', Math.abs(Math.round(model.accuracyDelta)))}
              >
                {model.accuracyDelta > 0 ? '↑' : '↓'} {Math.abs(Math.round(model.accuracyDelta))}
              </span>
            )}
          </div>
          {model.moveQuality.length > 0 && <MoveQualityRibbon columns={model.moveQuality} />}
        </>
      )}

      {hasRepertoire(repertoire) && (
        <section data-testid="you-openings">
          <div className={s.sectionRow}>
            <h2 className={s.section}>{t('Your openings')}</h2>
            <SeeAll />
          </div>
          <OpeningsOverview data={repertoire} />
        </section>
      )}

      {weaknesses.length > 0 && (
        <>
          <h2 className={s.section}>{t('What keeps costing you')}</h2>
          {split.open[0] && <WeaknessCard weakness={split.open[0]} gradedGames={graded} onFix={() => void fix(split.open[0].motif)} />}
          <div className={s.rows}>
            {split.open.slice(1).map((w) => (
              <WeaknessRow key={w.motif} weakness={w} gradedGames={graded} locked={false} />
            ))}
            {split.locked.length > 0 && (
              <UpgradeButton feature="allWeaknesses">
                {split.locked.map((w) => (
                  <WeaknessRow key={w.motif} weakness={w} gradedGames={graded} locked />
                ))}
                <span className={s.unlock}>
                  <Icon name="lock" size={14} />
                  {t('See all your habits with Pro')}
                </span>
              </UpgradeButton>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function PieceHero({ model, goal }: { model: ProfileModel; goal?: { target: number; by?: Date; current: number } }) {
  const tier = model.tier
  const rating = model.rating
  const next = RatingTier.next(tier)
  const points = rating !== undefined ? RatingTier.pointsToNext(rating) : undefined
  return (
    <div className={s.hero} data-testid="piece-hero">
      <img className={s.heroPiece} src={classicPieceAsset(`w${RatingTier.pieceKind(tier)}`)} alt="" />
      <div className={s.heroText}>
        <span className={p.secondary} style={{ paddingTop: 8 }}>
          {t('Your piece')}
        </span>
        {rating !== undefined ? (
          <>
            <span className={s.rating} aria-label={t('Rating %lld', rating)}>
              {rating}
            </span>
            <span className={s.tierName}>{RatingTier.name(tier)}</span>
            {goal && <GoalLine goal={goal} />}
            {next && points !== undefined ? (
              <>
                <TierTrack filled={Math.floor(RatingTier.progress(tier, rating) * 8)} cells={8} next={next} />
                <span className={s.small} style={{ marginTop: 8 }}>
                  {t('%lld points to %@', points, RatingTier.name(next))}
                </span>
              </>
            ) : (
              <span className={s.small} style={{ marginTop: 22 }}>
                {t('The top piece')}
              </span>
            )}
          </>
        ) : (
          <>
            <span className={s.tierBig}>{RatingTier.name(tier)}</span>
            <TierTrack filled={model.finishedCount} cells={ProfileModel.gamesForRating} />
            <span className={s.small} style={{ marginTop: 8 }}>
              {t('Play %lld games to find your piece', ProfileModel.gamesForRating)}
            </span>
            <span className={s.small} style={{ marginTop: 2 }}>
              {t('%lld of %lld played', model.finishedCount, ProfileModel.gamesForRating)}
            </span>
          </>
        )}
      </div>
    </div>
  )
}

/** "Goal 1200 by March · 260 to go"; "reached" once the rating is there. */
function GoalLine({ goal }: { goal: { target: number; by?: Date; current: number } }) {
  const toGo = goal.target - goal.current
  const mark = '\u0001'
  let text: string
  if (goal.by) {
    const month = new Intl.DateTimeFormat(getLanguage(), { month: 'long' }).format(goal.by)
    text = toGo > 0 ? t('Goal %@ by %@ · %lld to go', mark, month, toGo) : t('Goal %@ by %@ · reached', mark, month)
  } else text = toGo > 0 ? t('Goal %@ · %lld to go', mark, toGo) : t('Goal %@ · reached', mark)
  const [before, after] = text.split(mark)
  return (
    <span className={s.small} style={{ marginTop: 4, whiteSpace: 'nowrap' }} data-testid="goal-line">
      {before}
      <b className={s.goalTarget}>{goal.target}</b>
      {after}
    </span>
  )
}

function TierTrack({ filled, cells, next }: { filled: number; cells: number; next?: RatingTier }) {
  return (
    <span className={s.track} style={{ width: cells === 8 ? 212 : 96 }} aria-hidden>
      {Array.from({ length: cells }, (_, i) => (
        <span key={i} className={s.cell} style={{ background: i < filled ? (i % 2 === 0 ? 'var(--color-board-light)' : 'var(--color-board-dark)') : undefined }} />
      ))}
      {next && <img src={classicPieceAsset(`w${RatingTier.pieceKind(next)}`)} alt="" width={26} height={26} className={s.nextPiece} />}
    </span>
  )
}

const SEGMENTS: { name: () => string; color: string; count: (q: MoveQuality) => number }[] = [
  { name: () => t('Blunder'), color: 'var(--class-blunder)', count: (q) => q.blunders },
  { name: () => t('Mistake'), color: 'var(--class-mistake)', count: (q) => q.mistakes },
  { name: () => t('Inaccuracy'), color: 'var(--class-inaccuracy)', count: (q) => q.inaccuracies },
  { name: () => t('Good+'), color: 'var(--class-best)', count: (q) => q.good },
]

function MoveQualityRibbon({ columns }: { columns: MoveQuality[] }) {
  return (
    <div className={s.ribbon} data-testid="move-quality">
      <div className={s.columns}>
        {columns.map((c) => {
          const total = c.good + c.inaccuracies + c.mistakes + c.blunders
          return (
            <span key={c.id} className={s.column} aria-label={t('%lld good, %lld inaccuracies, %lld mistakes, %lld blunders', c.good, c.inaccuracies, c.mistakes, c.blunders)}>
              {SEGMENTS.map((seg) => {
                const n = seg.count(c)
                return n > 0 ? <span key={seg.color} style={{ background: seg.color, height: `${(n / total) * 100}%` }} /> : null
              })}
            </span>
          )
        })}
      </div>
      <div className={s.legend} aria-hidden>
        {[...SEGMENTS].reverse().map((seg) => (
          <span key={seg.color}>
            <i style={{ background: seg.color }} />
            {seg.name()}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Desktop: the last games as a grid of final positions (4 or 5 a row). */
function GamesGrid({ games }: { games: ProfileModel['games'] }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const { columns, size } = tileGrid(width, 16, 150)
  return (
    <div ref={ref} className={s.grid} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {width > 0 &&
        games.slice(0, columns * 2).map((g) => (
          <Link key={g.snapshot.id} to={`/review/${g.snapshot.id}`} className={s.thumb} data-testid="profile-game">
            <GameThumb game={g} size={size} />
          </Link>
        ))}
    </div>
  )
}

export function WeaknessCard({ weakness, gradedGames, onFix }: { weakness: Weakness; gradedGames: number; onFix: () => void }) {
  const ex = weakness.example
  const context = ProfileModel.context(weakness)
  return (
    <div className={s.card} data-testid="weakness-card">
      {ex && <MiniBoard fen={ex.verdict.facts.fenAfter} size={118} highlight={ex.square} badge={ex.verdict.classification} orientation={ex.userColor} />}
      <div className={s.cardText}>
        <span className={s.headline}>{motifHeadline(weakness.motif)}</span>
        {context && <span className={s.context}>{context}</span>}
        <FrequencyPips on={weakness.games} of={gradedGames} maxPips={7} />
        <button type="button" className={s.fix} onClick={onFix} data-testid="fix-it">
          <span>{t('Fix it · %lld puzzles', FIX_COUNT)}</span>
        </button>
      </div>
    </div>
  )
}

function WeaknessRow({ weakness, gradedGames, locked }: { weakness: Weakness; gradedGames: number; locked: boolean }) {
  return (
    <span className={s.row} aria-label={locked ? t('Locked habit, in %lld of %lld games', weakness.games, gradedGames) : t('%@, in %lld of %lld games', motifTitle(weakness.motif), weakness.games, gradedGames)}>
      <span className={locked ? s.redacted : undefined}>{motifTitle(weakness.motif)}</span>
      <FrequencyPips on={weakness.games} of={gradedGames} maxPips={5} />
    </span>
  )
}

function FrequencyPips({ on, of, maxPips }: { on: number; of: number; maxPips: number }) {
  const total = Math.min(Math.max(of, 1), maxPips)
  const lit = of <= maxPips ? on : Math.max(1, Math.round((on / of) * maxPips))
  return (
    <span className={s.pips} aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} style={{ background: i < lit ? 'var(--color-danger)' : undefined }} />
      ))}
    </span>
  )
}
