// Port of App/Features/Learn/LearnView.swift: a dark winding path told as a chess story. Each
// track is a unit: a banner with its progress, then its lessons as chunky round tokens with a
// piece glyph snaking left and right (done in accent, the next one pulsing with the coach beside
// it, later ones dimmed, Pro ones locked) and a boss at the end: the sparring bot to beat to
// clear the unit. Tapping a token opens a popover anchored to it with the title and Start.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { ALL_LESSON_TRACKS, LessonLibrary, lessonTrackTitle, type Lesson, type LessonTrack } from '../../core/lessons/Lesson'
import { isFreeplay, isImported } from '../../core/persistence/GameSnapshot'
import { Bot } from '../../core/play/Bots'
import { completedLessonIds, listGames } from '../../data/db'
import { outcomeOf, useIsPro } from '../../data/player'
import { LessonAllowance, useDataVersion } from '../../data/training'
import { t } from '../../i18n'
import { CoachAvatar, CoachText, marked } from '../../ui/Coach'
import { botAvatar, Icon } from '../../ui/components'
import { DeskCard, DeskPage } from '../../ui/desk/Desk'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import { useUpgrade } from '../../ui/ProGate'
import { ChunkyButton } from '../../ui/training/Chunky'
import type { PlaySetup } from '../play/PlaySetup'
import p from '../../ui/page.module.css'
import s from './Learn.module.css'

/** The boss at the end of each unit, in track order. */
const BOSSES: Record<LessonTrack, string> = { openings: 'ron', endgames: 'blaze', checkmates: 'cadet' }

type TokenState = 'done' | 'current' | 'open' | 'later' | 'locked'

/** The snake: tokens swing left and right around the centre line. */
function offset(i: number, swing = 84): number {
  const pattern = [0, 0.55, 0.9, 0.55, 0, -0.55, -0.9, -0.55]
  return pattern[i % pattern.length] * swing
}

/** Lessons whose subject is one piece show it (keyed by id: titles are translated). */
const PIECE_GLYPHS: Record<string, string> = {
  'opening-queens-gambit': 'piece-queen',
  'opening-qgd': 'piece-queen',
  'endgame-kq-vs-k': 'piece-queen',
  'endgame-kr-vs-k': 'piece-rook',
  'endgame-kp-vs-k-opposition': 'piece-pawn',
  'endgame-two-rooks-mate': 'piece-rook',
  'endgame-two-bishops-mate': 'piece-bishop',
  'endgame-connected-passers': 'piece-pawn',
  'endgame-wrong-bishop-draw': 'piece-rook',
  'endgame-rook-pawn-draw': 'piece-rook',
  'mate-two-rook-ladder': 'piece-rook',
  'mate-queen-king-box': 'piece-queen',
  'mate-corner-queen': 'piece-queen',
  'mate-pillsbury': 'piece-rook',
}

export function lessonGlyph(lesson: Lesson): string {
  const g = PIECE_GLYPHS[lesson.id]
  if (g) return g
  switch (lesson.track) {
    case 'openings': return lesson.userColor === 'w' ? 'piece-knight' : 'piece-pawn'
    case 'endgames': return 'piece-king'
    case 'checkmates': return 'piece-queen'
  }
}

export function LearnScreen() {
  useLanguage()
  const navigate = useNavigate()
  const isPro = useIsPro()
  const version = useDataVersion()
  const upgrade = useUpgrade('allLessons')
  const [done, setDone] = useState<Set<string>>()
  const [beatenBots, setBeatenBots] = useState<Set<string>>(new Set())
  const desktop = useIsDesktop()
  const [popover, setPopover] = useState<string>()
  const currentRef = useRef<HTMLDivElement>(null)
  const scrolled = useRef(false)

  useEffect(() => {
    let live = true
    void Promise.all([completedLessonIds(), listGames({ excludeFreeplay: true })]).then(([ids, games]) => {
      if (!live) return
      setDone(ids)
      setBeatenBots(new Set(games.filter((g) => !isFreeplay(g) && !isImported(g) && outcomeOf(g) === 'win').map((g) => g.botId)))
    })
    return () => {
      live = false
    }
  }, [version])

  useEffect(() => {
    if (!done || scrolled.current) return
    scrolled.current = true
    currentRef.current?.scrollIntoView({ block: 'center' })
  }, [done])

  if (!done) return <div className={`${p.page} ${p.loading}`} />

  // The next lesson: the first not done that the player can open, in path order.
  const pathOrder: Lesson[] = ALL_LESSON_TRACKS.flatMap((tr) => LessonLibrary.lessons(tr))
  let current: Lesson | undefined
  outer: for (const tr of ALL_LESSON_TRACKS) {
    for (const [i, l] of LessonLibrary.lessons(tr).entries()) {
      if (!done.has(l.id) && !LessonAllowance.isLockedAt(i, isPro)) {
        current = l
        break outer
      }
    }
  }
  const currentOrder = current ? pathOrder.findIndex((l) => l.id === current.id) : Infinity
  const stateOf = (lesson: Lesson, index: number): TokenState => {
    if (done.has(lesson.id)) return 'done'
    if (LessonAllowance.isLockedAt(index, isPro)) return 'locked'
    const o = pathOrder.findIndex((l) => l.id === lesson.id)
    if (o === currentOrder) return 'current'
    return o > currentOrder ? 'later' : 'open'
  }

  const openLesson = (lesson: Lesson, state: TokenState) => {
    setPopover(undefined)
    if (state === 'locked') upgrade()
    else navigate(`/learn/lesson/${lesson.id}`)
  }

  const path = ALL_LESSON_TRACKS.map((track, unitIndex) => {
        const lessons = LessonLibrary.lessons(track)
        const doneCount = lessons.filter((l) => done.has(l.id)).length
        const bot = Bot.all.find((b) => b.id === BOSSES[track])
        const unlocked = doneCount === lessons.length
        const cleared = unlocked && !!bot && beatenBots.has(bot.id)
        return (
          <section key={track}>
            <UnitBanner number={unitIndex + 1} track={track} done={doneCount} total={lessons.length} highlighted={current?.track === track} first={unitIndex === 0} />
            {lessons.map((lesson, i) => {
              const state = stateOf(lesson, i)
              const x = offset(i, desktop ? 130 : 84)
              return (
                <div key={lesson.id} className={s.row} ref={state === 'current' ? currentRef : undefined}>
                  <div className={s.anchor} style={{ transform: `translateX(${x}px)` }}>
                    <LessonToken glyph={lessonGlyph(lesson)} state={state} onClick={() => setPopover(popover === lesson.id ? undefined : lesson.id)} />
                  </div>
                  {state === 'current' && (
                    <div className={s.coach} style={{ transform: `translateX(${x > 0 ? x - 118 : x + 118}px)` }} aria-hidden>
                      <CoachAvatar pose="neutral" size={92} />
                    </div>
                  )}
                  {popover === lesson.id && (
                    <Popover x={x}>
                      <LessonPopover lesson={lesson} number={i + 1} state={state} onStart={() => openLesson(lesson, state)} />
                    </Popover>
                  )}
                </div>
              )
            })}
            {bot && (
              <div className={`${s.row} ${s.bossRow}`}>
                <div className={s.anchor}>
                  <BossToken bot={bot} unlocked={unlocked} cleared={cleared} onClick={() => setPopover(popover === `boss-${track}` ? undefined : `boss-${track}`)} />
                </div>
                {popover === `boss-${track}` && (
                  <Popover x={0} below={120}>
                    <BossPopover
                      bot={bot}
                      track={track}
                      unlocked={unlocked}
                      cleared={cleared}
                      onPlay={() => {
                        setPopover(undefined)
                        const setup: PlaySetup = { botId: bot.id, mode: 'training', color: 'white' }
                        navigate('/play/game', { state: setup })
                      }}
                    />
                  </Popover>
                )}
              </div>
            )}
          </section>
        )
      })

  if (desktop) {
    const track = current?.track ?? ALL_LESSON_TRACKS.find((tr) => LessonLibrary.lessons(tr).some((l) => !done.has(l.id))) ?? ALL_LESSON_TRACKS[0]
    const unit = ALL_LESSON_TRACKS.indexOf(track) + 1
    const lessons = LessonLibrary.lessons(track)
    const doneCount = lessons.filter((l) => done.has(l.id)).length
    const anyLocked = !isPro && ALL_LESSON_TRACKS.some((tr) => LessonLibrary.lessons(tr).some((l, i) => !done.has(l.id) && LessonAllowance.isLockedAt(i, isPro)))
    return (
      <DeskPage
        title={t('Learn')}
        testId="learn-tab"
        rail={
          <>
            <DeskCard title={t('Unit %lld · %@', unit, lessonTrackTitle(track))} trailing={`${doneCount}/${lessons.length}`} testId="unit-card">
              <span className={s.deskBar}>
                <span style={{ width: `${(doneCount / Math.max(lessons.length, 1)) * 100}%`, minWidth: doneCount > 0 ? 8 : 0, opacity: doneCount > 0 ? 1 : 0 }} />
              </span>
              {current ? (
                <div className={s.deskNext}>
                  <span className={s.deskNextToken}>
                    <Icon name={lessonGlyph(current)} size={26} />
                  </span>
                  <span className={s.deskNextText}>
                    <span className={p.secondary}>{t('Next lesson')}</span>
                    <span className={s.popTitle}>{current.title}</span>
                  </span>
                </div>
              ) : (
                <span className={p.secondary}>{t('Every lesson in every track.')}</span>
              )}
              {current && (
                <ChunkyButton height={48} onClick={() => navigate(`/learn/lesson/${current.id}`)} testId="learn-next">
                  {t('Start')}
                </ChunkyButton>
              )}
            </DeskCard>
            {anyLocked && (
              <DeskCard>
                <div className={s.deskPro}>
                  <CoachAvatar pose="pleased" size={72} />
                  <span className={s.deskProText}>
                    <span className={s.popTitle}>{t('Coach Pro')}</span>
                    <span className={p.secondary}>{t('Every lesson in every track.')}</span>
                  </span>
                </div>
                <ChunkyButton height={46} onClick={upgrade} testId="learn-pro">
                  {t('Unlock with Pro')}
                </ChunkyButton>
              </DeskCard>
            )}
          </>
        }
      >
        <div className={s.deskPath}>
          {popover && <div className={s.dismiss} onClick={() => setPopover(undefined)} />}
          {path}
        </div>
      </DeskPage>
    )
  }

  return (
    <div className={p.page} data-testid="learn-tab">
      <h1 className={s.title}>{t('Learn')}</h1>
      {popover && <div className={s.dismiss} onClick={() => setPopover(undefined)} />}
      {path}
    </div>
  )
}

function UnitBanner({ number, track, done, total, highlighted, first }: { number: number; track: LessonTrack; done: number; total: number; highlighted: boolean; first: boolean }) {
  const subtitle = track === 'openings' ? t('Start games the way strong players do') : track === 'endgames' ? t('Turn an extra piece into a win') : t('The patterns that finish games')
  return (
    <div className={`${s.banner} ${highlighted ? s.bannerOn : ''}`} style={{ marginTop: first ? 8 : 40 }} data-testid="unit-banner">
      <div className={s.bannerText}>
        <span className={s.bannerUnit}>{t('Unit %lld · %@', number, lessonTrackTitle(track))}</span>
        <span className={s.bannerTitle}>{subtitle}</span>
        <span className={s.bannerBar}>
          <span style={{ width: `${(done / Math.max(total, 1)) * 100}%`, minWidth: done > 0 ? 8 : 0, opacity: done > 0 ? 1 : 0 }} />
        </span>
      </div>
      <span className={s.bannerCount}>
        {done}/{total}
      </span>
    </div>
  )
}

function LessonToken({ glyph, state, onClick }: { glyph: string; state: TokenState; onClick: () => void }) {
  const lit = state === 'done' || state === 'current'
  const color = lit ? 'var(--color-on-accent)' : state === 'open' ? 'var(--color-text)' : 'rgb(236 238 238 / 0.38)'
  const label = state === 'done' ? t('Done') : state === 'current' ? t('Next lesson') : state === 'locked' ? t('Pro lesson') : t('Lesson')
  return (
    <span className={s.tokenWrap}>
      {state === 'current' && <span className={s.pulse} />}
      <button
        type="button"
        className={s.token}
        onClick={onClick}
        aria-label={label}
        data-testid={`lesson-${state}`}
        style={{ ['--face' as string]: lit ? 'var(--color-accent)' : 'var(--color-surface2)', ['--edge' as string]: lit ? 'var(--color-accent-pressed)' : '#0e1011' }}
      >
        <span className={s.face}>
          <Icon name={glyph} size={36} style={{ color }} />
        </span>
      </button>
      {(state === 'done' || state === 'locked') && (
        <span className={s.badge} style={{ color: state === 'done' ? 'var(--color-accent)' : 'var(--color-text-secondary)', borderColor: state === 'done' ? 'var(--color-accent)' : 'var(--color-surface2)' }}>
          <Icon name={state === 'done' ? 'check' : 'lock'} size={12} />
        </span>
      )}
    </span>
  )
}

function BossToken({ bot, unlocked, cleared, onClick }: { bot: Bot; unlocked: boolean; cleared: boolean; onClick: () => void }) {
  return (
    <span className={s.boss}>
      <span className={s.tokenWrap}>
        <button
          type="button"
          className={s.bossButton}
          onClick={onClick}
          aria-label={unlocked ? t('Boss %@', bot.name) : t('Locked boss')}
          data-testid="boss-token"
          style={{
            ['--face' as string]: unlocked ? 'var(--color-board-dark)' : 'var(--color-surface)',
            ['--ring' as string]: cleared ? 'var(--color-accent)' : unlocked ? 'rgb(236 238 238 / 0.7)' : 'var(--color-surface2)',
          }}
        >
          <span className={s.bossFace}>
            <img src={botAvatar(bot)} alt="" width={70} height={70} style={{ filter: unlocked ? undefined : 'grayscale(1) brightness(0.38)' }} />
          </span>
        </button>
        {(cleared || !unlocked) && (
          <span className={`${s.badge} ${s.bossBadge}`} style={{ color: cleared ? 'var(--color-accent)' : 'var(--color-text-secondary)', borderColor: cleared ? 'var(--color-accent)' : 'var(--color-surface2)' }}>
            <Icon name={cleared ? 'check' : 'lock'} size={13} />
          </span>
        )}
      </span>
      <span className={s.bossName} style={{ color: unlocked ? undefined : 'var(--color-text-secondary)' }}>
        {unlocked ? t('Boss · %@', bot.name) : t('Boss · ???')}
      </span>
    </span>
  )
}

/** The popover card under a token, 280 wide, kept inside the column, with an arrow at the token. */
function Popover({ x, below = 96, children }: { x: number; below?: number; children: ReactNode }) {
  return (
    <>
      <span className={s.popArrow} style={{ top: below - 8, left: `calc(50% + ${x}px - 9px)` }} />
      <div className={s.popover} style={{ top: below, left: `clamp(0px, calc(50% + ${x}px - 140px), calc(100% - 280px))` }} role="dialog">
        {children}
      </div>
    </>
  )
}

function LessonPopover({ lesson, number, state, onStart }: { lesson: Lesson; number: number; state: TokenState; onStart: () => void }) {
  const white = lesson.userColor === 'w'
  let meta: string
  switch (lesson.goal) {
    case 'line': {
      const moves = lesson.steps.filter((st) => st.side === 'user').length
      meta = white ? t('Lesson %lld · play as White · %lld moves', number, moves) : t('Lesson %lld · play as Black · %lld moves', number, moves)
      break
    }
    case 'mate':
      meta = t('Lesson %lld · mate in one', number)
      break
    case 'win':
      meta = white ? t('Lesson %lld · checkmate as White', number) : t('Lesson %lld · checkmate as Black', number)
      break
    default:
      meta = t('Lesson %lld · hold the draw', number)
  }
  return (
    <div className={s.popBody} data-testid="lesson-popover">
      <span className={s.popTitle}>{lesson.title}</span>
      <span className={p.secondary}>{meta}</span>
      <CoachText text={marked(lesson.summary)} className={s.popSummary} />
      <ChunkyButton height={46} onClick={onStart} testId="lesson-start" style={{ marginTop: 4 }}>
        {state === 'locked' ? t('Unlock with Pro') : state === 'done' ? t('Practise again') : t('Start')}
      </ChunkyButton>
    </div>
  )
}

function BossPopover({ bot, track, unlocked, cleared, onPlay }: { bot: Bot; track: LessonTrack; unlocked: boolean; cleared: boolean; onPlay: () => void }) {
  const lockedLine =
    track === 'openings'
      ? t('Finish every openings lesson to see who it is.')
      : track === 'endgames'
        ? t('Finish every endgames lesson to see who it is.')
        : t('Finish every checkmate patterns lesson to see who it is.')
  return (
    <div className={s.popBody} data-testid="boss-popover">
      <span className={s.popTitle}>{unlocked ? t('Boss: %@', bot.name) : t('A boss waits here')}</span>
      <span className={p.secondary}>{unlocked ? (cleared ? t('Beaten. The unit is clear. Play again any time.') : t('Beat %@ (%lld) with what this unit taught you to clear it.', bot.name, bot.elo)) : lockedLine}</span>
      {unlocked && (
        <ChunkyButton height={46} onClick={onPlay} style={{ marginTop: 4 }}>
          {t('Play %@', bot.name)}
        </ChunkyButton>
      )}
    </div>
  )
}
