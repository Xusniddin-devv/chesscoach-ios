// "Your mistakes vs the GMs": at the player's first big mistake of their own game (first 20
// moves), one line under the coach's card, "GMs here played Nf3 (62%) · you played h4", from the
// Lichess masters explorer. Tap: the masters' moves in that position with counts and results, and
// a master game that opens in Review as a pro game. No data, offline or slow: no line at all.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Verdict } from '../../core/analysis/Classifier'
import type { Color } from '../../core/rules/Rules'
import { getGame } from '../../data/db'
import { t } from '../../i18n'
import { gameTitle, mastersAt, plyAfter, sampleGame, shareOf, storeMasterGame, type MastersPosition } from '../../pro/masters'
import { Icon, SectionLabel } from '../../ui/components'
import { Sheet } from '../../ui/Sheet'
import s from './Review.module.css'

/** The masters' moves at `fen` (undefined while loading, with no data, or offline). */
export function useMastersAt(fen: string | undefined): MastersPosition | undefined {
  const [state, setState] = useState<{ fen: string; position?: MastersPosition }>()
  useEffect(() => {
    if (!fen) return
    let live = true
    void mastersAt(fen).then((position) => live && setState({ fen, position }))
    return () => {
      live = false
    }
  }, [fen])
  return state && state.fen === fen ? state.position : undefined
}

const grouped = (n: number) => new Intl.NumberFormat(undefined, { notation: n >= 10000 ? 'compact' : 'standard' }).format(n)

/** The one line under the coach's card. */
export function MastersLine({ position, verdict, onOpen }: { position: MastersPosition; verdict: Verdict; onOpen: () => void }) {
  const top = position.moves[0]
  const share = shareOf(position, top.uci)
  const same = top.uci === verdict.uci
  return (
    <button type="button" className={s.gmLine} onClick={onOpen} data-testid="gm-line">
      <Icon name="piece-king" size={18} className={s.gmIcon} />
      <span className={s.gmText}>
        {same ? (
          t('GMs here played %@ too (%lld%%)', top.san, share)
        ) : (
          <>
            {t('GMs here played %@ (%lld%%)', top.san, share)}
            <span className={s.gmYou}>
              <span className={s.srOnly}> · </span>
              {t('you played %@', verdict.san)}
            </span>
          </>
        )}
      </span>
      <Icon name="forward" size={14} className={s.gmChevron} />
    </button>
  )
}

/** Every master move in the position, and one master game to open. */
export function MastersSheet({ position, verdict, fen, side, onClose }: { position: MastersPosition; verdict: Verdict; fen: string; side: Color; onClose: () => void }) {
  const navigate = useNavigate()
  const sample = sampleGame(position)
  const [opening, setOpening] = useState<'idle' | 'busy' | 'failed'>('idle')
  const played = position.moves.some((m) => m.uci === verdict.uci)
  const best = verdict.bestMove

  const open = async () => {
    if (!sample || opening === 'busy') return
    setOpening('busy')
    const id = await storeMasterGame(sample, side)
    const game = id ? await getGame(id).catch(() => undefined) : undefined
    if (!game) return setOpening('failed')
    const at = plyAfter(game.startFen, game.moves, fen)
    onClose()
    navigate(`/review/${game.id}${at > 0 ? `?at=${at}` : ''}`)
  }

  return (
    <Sheet onClose={onClose} background="var(--color-background)" maxHeight="85dvh" label={t('Masters here')} testId="masters-sheet" desktopWidth={520} closeButton>
      <div className={s.list}>
        <div className={s.grabber} />
        <div className={s.gmHead}>
          <h2>{t('Masters here')}</h2>
          <p>{position.total === 1 ? t('1 master game') : t('%@ master games', grouped(position.total))}</p>
        </div>
        <div className={s.gmRows} data-testid="masters-moves">
          {position.moves.map((m) => {
            const mine = m.uci === verdict.uci
            return (
              <div key={m.uci} className={`${s.gmRow} ${mine ? s.gmRowMine : ''}`} data-testid="masters-move">
                <span className={s.gmSan}>{m.san}</span>
                <span className={s.gmTags}>
                  {mine && <span className={s.gmTagYou}>{t('you')}</span>}
                  {m.uci === best && !mine && <span className={s.gmTag}>{t('engine')}</span>}
                </span>
                <ResultBar white={m.white} draws={m.draws} black={m.black} />
                <span className={s.gmCount}>{grouped(m.games)}</span>
                <span className={s.gmShare}>{shareOf(position, m.uci)}%</span>
              </div>
            )
          })}
        </div>
        {!played && <p className={s.gmNote}>{t('No master played %@ here.', verdict.san)}</p>}
        {sample && (
          <>
            <SectionLabel>{t('A master game')}</SectionLabel>
            <button type="button" className={s.gmGame} onClick={() => void open()} disabled={opening === 'busy'} data-testid="masters-game">
              <span className={s.gmGameText}>
                <span className={s.gmGameTitle}>{gameTitle(sample)}</span>
                <span className={s.gmGameMeta}>{opening === 'failed' ? t("This game can't be read.") : opening === 'busy' ? t('Opening…') : resultText(sample.winner)}</span>
              </span>
              <Icon name="forward" size={14} className={s.gmChevron} />
            </button>
          </>
        )}
      </div>
    </Sheet>
  )
}

function resultText(winner: Color | undefined): string {
  return winner === 'w' ? t('White won') : winner === 'b' ? t('Black won') : t('Drawn')
}

/** White wins, draws, Black wins as one bar (board colours, like an opening explorer). */
function ResultBar({ white, draws, black }: { white: number; draws: number; black: number }) {
  const total = Math.max(1, white + draws + black)
  const pct = (n: number) => `${(n / total) * 100}%`
  return (
    <span className={s.gmBar} aria-label={t('White %lld · draws %lld · Black %lld', white, draws, black)}>
      <span style={{ width: pct(white), background: 'var(--color-board-light)' }} />
      <span style={{ width: pct(draws), background: 'var(--color-board-dark)' }} />
      <span style={{ width: pct(black), background: 'var(--color-ink)' }} />
    </span>
  )
}
