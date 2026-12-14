// Port of FindStep.swift: "where do you play" and "what's your name there" as one short
// conversation. The coach greets and asks; the user's answer is their reply bubble, typed in
// place at the bottom; both platforms are searched as they type and the coach answers with what
// he found, right in his bubble. The column is anchored to the bottom like a chat.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { ALL_IMPORT_PLATFORMS, currentRating, importPlatformTitle, ratingPreference, type ImportPlatform, type PlatformProfile } from '../../core/import/ImportTypes'
import { getLanguage, t } from '../../i18n'
import { CoachAvatar, CoachText, type CoachPose } from '../../ui/Coach'
import { useIsDesktop, useObserved } from '../../ui/observable'
import type { OnboardingModel } from './OnboardingModel'
import { BarButton, BoardEdge, ChatBubble, Chunky, PlayerAvatar, QuickReply } from './OnboardingParts'
import s from './Onboarding.module.css'

type ChatState = 'empty' | 'searching' | 'found' | 'notFound' | 'failed'

export function chatState(model: OnboardingModel): ChatState {
  const all = ALL_IMPORT_PLATFORMS.map((p) => model.lookup(p).kind)
  if (all.every((k) => k === 'idle')) return 'empty'
  if (model.foundProfiles.length > 0) return 'found'
  if (all.includes('checking')) return 'searching'
  if (all.every((k) => k === 'notFound')) return 'notFound'
  return 'failed'
}

export const FIND_POSE: Record<ChatState, CoachPose> = { empty: 'neutral', searching: 'thinking', found: 'pleased', notFound: 'concerned', failed: 'concerned' }

export function FindStep({ model, onClose }: { model: OnboardingModel; onClose?: () => void }) {
  useObserved(model)
  const state = chatState(model)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const typed = model.username.trim()
  const desktop = useIsDesktop()

  useEffect(() => {
    input.current?.focus({ preventScroll: true })
  }, [])

  // Bottom-anchored like a chat: keep the latest turn in view.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [state, model.foundProfiles.length])

  const failedPlatforms = ALL_IMPORT_PLATFORMS.filter((p) => model.lookup(p).kind === 'failed')

  const foundLine = () => {
    const found = model.foundProfiles
    if (found.length === 2) return t('Found you on both. **Which one do you play on most?**')
    return t('Found you on %@. **Tap to pick it.**', found[0] ? importPlatformTitle(found[0].platform) : '')
  }

  const failureLine = () => {
    const names = failedPlatforms.map(importPlatformTitle)
    if (names.length === 2) return t("%@ and %@ isn't answering right now.", names[0], names[1])
    return t("%@ isn't answering right now.", names.join(', '))
  }

  /** Return picks the only account found. */
  const submit = () => {
    const found = model.foundProfiles
    if (found.length === 1) model.pick(found[0])
  }

  return (
    <div className={s.screen} data-testid="onb-find">
      <div className={s.topBar}>
        {onClose ? (
          <BarButton icon="close" label={t('Close')} onClick={onClose} testId="onb-close" />
        ) : (
          model.canGoBack && <BarButton icon="back" label={t('Back')} onClick={model.back} testId="onb-back" />
        )}
      </div>

      <div className={s.scroll} ref={scroller}>
        <div className={s.chat}>
          {desktop ? (
            <div className={s.caption}>{t('Reads your games on this device · Powered by Stockfish')}</div>
          ) : (
            <div className={`${s.coachHeader} ${state === 'found' ? s.folded : ''}`}>
              <CoachAvatar pose="pleased" size={150} />
              <BoardEdge ranks={2} height={70} />
              <div className={s.coachName}>{t('Coach')}</div>
              <div className={s.caption}>{t('Reads your games on this device · Powered by Stockfish')}</div>
            </div>
          )}

          <CoachTurn pose={FIND_POSE[state]}>
            <ChatBubble text={t("Hi, I'm your coach.")} />
            <ChatBubble text={t("What's your username? I'll find you on **chess.com** or **Lichess**.")} />
            {state === 'empty' && (
              <div style={{ paddingTop: 4 }}>
                <QuickReply title={t("I'm new to chess")} onClick={model.startQuestions} testId="onb-new-player" />
              </div>
            )}
          </CoachTurn>

          {state === 'searching' && (
            <CoachTurn showsAvatar={false}>
              <div className={s.chatBubble} aria-label={t('Looking you up')} data-testid="onb-typing">
                <div className={s.dots}>
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            </CoachTurn>
          )}

          {state === 'found' && (
            <CoachTurn showsAvatar={false}>
              <ChatBubble>
                <div className={s.foundStack}>
                  <CoachText text={foundLine()} />
                  {model.foundProfiles.map((profile) => (
                    <ProfileRow key={profile.platform} profile={profile} onPick={() => model.pick(profile)} />
                  ))}
                  {model.isSearching && (
                    <div className={s.stillChecking}>
                      <span className={s.spinner} />
                      {t('Still checking the other site')}
                    </div>
                  )}
                </div>
              </ChatBubble>
            </CoachTurn>
          )}

          {state === 'notFound' && (
            <CoachTurn showsAvatar={false}>
              <div data-testid="onb-not-found">
                <ChatBubble text={t("I couldn't find **%@** on either site. Check the spelling?", typed)} />
              </div>
            </CoachTurn>
          )}

          {state === 'failed' && (
            <CoachTurn showsAvatar={false}>
              <ChatBubble>
                <span data-testid="onb-lookup-failed">{failureLine()}</span>
                <div className={s.retryRow}>
                  {failedPlatforms.map((p: ImportPlatform) => (
                    <QuickReply key={p} title={t('Try %@ again', importPlatformTitle(p))} onClick={() => model.retryLookup(p)} />
                  ))}
                </div>
              </ChatBubble>
            </CoachTurn>
          )}
        </div>
      </div>

      <form
        className={s.replyRow}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <input
          ref={input}
          className={s.replyField}
          value={model.username}
          onChange={(e) => model.setUsername(e.target.value)}
          placeholder={t('your username')}
          aria-label={t('Your chess.com or Lichess username')}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="username"
          spellCheck={false}
          enterKeyHint="go"
          size={Math.max(model.username.length, t('your username').length) + 1}
          data-testid="onb-username"
        />
      </form>
    </div>
  )
}

/** The coach's turn: his bubbles stacked, his avatar at the bottom left of the group. */
function CoachTurn({ pose = 'neutral', showsAvatar = true, children }: { pose?: CoachPose; showsAvatar?: boolean; children: React.ReactNode }) {
  return (
    <div className={s.turn}>
      <div className={s.turnAvatar}>{showsAvatar && <CoachAvatar key={pose} pose={pose} size={56} />}</div>
      <div className={s.bubbles}>{children}</div>
    </div>
  )
}

/** The time control's display name ("rapid" → "Rapid"). */
function timeControlName(key: string): string {
  switch (key) {
    case 'rapid': return t('Rapid')
    case 'blitz': return t('Blitz')
    case 'classical': return t('Classical')
    case 'bullet': return t('Bullet')
    case 'daily': return t('Daily')
    default: return key.charAt(0).toUpperCase() + key.slice(1)
  }
}

/** One account the coach found: avatar, platform and name, a chip per time control, games played. Tapping it picks it. */
function ProfileRow({ profile, onPick }: { profile: PlatformProfile; onPick: () => void }) {
  const ratings = ratingPreference.flatMap((k) => (profile.ratings[k] !== undefined ? [[timeControlName(k), profile.ratings[k]] as const] : [])).slice(0, 4)
  const games = profile.gameCount
  return (
    <Chunky
      className={s.profileRow}
      onClick={onPick}
      face="var(--color-surface2)"
      edge="#1f2225"
      ariaLabel={`${importPlatformTitle(profile.platform)}, ${profile.title ? profile.title + ' ' : ''}${profile.username}. ${t('Reads your last 20 games on %@', importPlatformTitle(profile.platform))}`}
      testId={`onb-pick-${profile.platform}`}
    >
      <span className={s.profileHead}>
        <PlayerAvatar url={profile.avatarURL} rating={currentRating(profile) ?? 800} size={44} />
        <span className={s.profileName}>
          <span className={s.profileSite}>{importPlatformTitle(profile.platform)}</span>
          <span className={s.profileUser}>
            {profile.title && <span className={s.title}>{profile.title}</span>}
            <span>{profile.username}</span>
          </span>
        </span>
      </span>
      {ratings.length === 0 ? (
        <span className={s.caption}>{t('No rated games yet')}</span>
      ) : (
        <span className={s.ratingChips}>
          {ratings.map(([name, value]) => (
            <span key={name} className={s.ratingChip}>
              {name}
              <b>{value}</b>
            </span>
          ))}
        </span>
      )}
      {games !== undefined && games > 0 && (
        <span className={s.caption} style={{ fontVariantNumeric: 'tabular-nums' }}>
          {t('%@ games played', new Intl.NumberFormat(getLanguage()).format(games))}
        </span>
      )}
    </Chunky>
  )
}
