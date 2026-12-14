import { useEffect, useState } from 'react'
import { CoachAvatar } from '../ui/Coach'
import { PrimaryButton, TextButton } from '../ui/components'
import { t } from '../i18n'
import { alreadyMoved, hasProgress, newAddress, receiveMove, sendMove } from './move'
import s from './MoveScreen.module.css'

type State = 'checking' | 'offer' | 'moving' | 'done' | 'failed'

/** On the old address: offers to carry this device's progress over to chessc.uz. */
export function MoveScreen() {
  const [state, setState] = useState<State>('checking')
  const [games, setGames] = useState(0)

  useEffect(() => {
    if (alreadyMoved()) {
      location.replace(newAddress())
      return
    }
    hasProgress().then(
      (has) => (has ? setState('offer') : location.replace(newAddress())),
      () => setState('offer'),
    )
  }, [])

  useEffect(() => {
    if (state !== 'done') return
    const id = setTimeout(() => location.replace(newAddress()), 1500)
    return () => clearTimeout(id)
  }, [state])

  const move = () => {
    setState('moving')
    sendMove(
      (n) => {
        setGames(n)
        setState('done')
      },
      () => setState('failed'),
    )
  }

  if (state === 'checking') return null
  return (
    <main className={s.screen}>
      <CoachAvatar size={96} pose={state === 'failed' ? 'concerned' : 'pleased'} />
      <h1 className={s.title}>{t('ChessC moved to chessc.uz')}</h1>
      {state === 'done' ? (
        <p className={s.body}>{t('Moved %d games. Opening chessc.uz…', games)}</p>
      ) : state === 'failed' ? (
        <p className={s.body}>{t("That didn't work. Allow pop-ups for this site and try again.")}</p>
      ) : (
        <p className={s.body}>{t('Your games, puzzles and settings live in this browser. Move them in one tap.')}</p>
      )}
      {state !== 'done' && (
        <div className={s.actions}>
          <PrimaryButton title={state === 'moving' ? t('Moving…') : t('Move my progress')} onClick={move} disabled={state === 'moving'} />
          <TextButton title={t('Start fresh on chessc.uz')} onClick={() => location.replace(newAddress())} />
        </div>
      )}
    </main>
  )
}

/** On chessc.uz/move: receives the progress from the old address, then closes. */
export function MoveReceiver() {
  const [failed, setFailed] = useState(false)
  useEffect(
    () =>
      receiveMove(
        () => {
          window.close()
          location.replace('/')
        },
        () => setFailed(true),
      ),
    [],
  )
  return (
    <main className={s.screen}>
      <CoachAvatar size={96} pose={failed ? 'concerned' : 'thinking'} />
      <h1 className={s.title}>{failed ? t("That didn't work. Allow pop-ups for this site and try again.") : t('Moving…')}</h1>
      {failed && <TextButton title={t('Open ChessC')} onClick={() => location.replace('/')} />}
    </main>
  )
}
