// Temporary Home until the real one (today's plan, streak, continue strip) is ported: the entries
// to Play and the analysis board, and the recent games for Review.
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Bot } from '../../core/play/Bots'
import type { GameSnapshot } from '../../core/persistence/GameSnapshot'
import { listGames } from '../../data/db'
import { outcomeOf } from '../../data/player'
import { getLanguage, t } from '../../i18n'
import { AvatarImage, PrimaryButton, SecondaryButton, ScreenSectionTitle, tierAvatar } from '../../ui/components'
import { useLanguage } from '../../ui/observable'
import s from './Home.module.css'

export function HomePlaceholder() {
  useLanguage()
  const navigate = useNavigate()
  const [games, setGames] = useState<GameSnapshot[]>()
  useEffect(() => {
    void listGames({ excludeFreeplay: true, limit: 8 })
      .then(setGames)
      .catch(() => setGames([]))
  }, [])

  return (
    <div className={s.page}>
      <h1 className={s.title}>{t('Home')}</h1>
      <div className={s.actions}>
        <PrimaryButton title={t('Play')} onClick={() => navigate('/play')} testId="home-play" />
        <SecondaryButton title={t('Analysis board')} onClick={() => navigate('/analysis')} testId="home-analysis" />
      </div>
      {games && games.length > 0 && (
        <section className={s.section}>
          <ScreenSectionTitle text={t('Your games')} />
          <div className={s.list}>
            {games.map((g) => {
              const bot = Bot.all.find((b) => b.id === g.botId)
              const outcome = outcomeOf(g)
              return (
                <Link key={g.id} to={`/review/${g.id}`} className={s.row} data-testid="recent-game">
                  <AvatarImage src={bot ? `/assets/bots/${bot.id}.webp` : tierAvatar('pawn')} size={40} />
                  <span className={s.rowText}>
                    <span className={s.rowTitle}>{t('vs %@', bot?.name ?? g.opponentName ?? t('Opponent'))}</span>
                    <span className={s.rowDetail}>{g.date.toLocaleDateString(getLanguage(), { dateStyle: 'medium' })}</span>
                  </span>
                  <span className={s.result}>{outcome === 'win' ? t('Won') : outcome === 'loss' ? t('Lost') : outcome === 'draw' ? t('Draw') : t('Unfinished')}</span>
                </Link>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}

/** The tabs still to be ported. */
export function TabPlaceholder({ title }: { title: string }) {
  useLanguage()
  return (
    <div className={s.page}>
      <h1 className={s.title}>{t(title)}</h1>
    </div>
  )
}
