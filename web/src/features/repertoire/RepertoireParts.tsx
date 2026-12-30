// Pieces of the repertoire shared by You (a section) and the Openings page: insight lines, an
// opening row with its score, the most played line, and a weak line with its drill.
import { Link, useNavigate } from 'react-router'
import { drillHref } from '../../core/repertoire/Drill'
import { familyOf, mainLine, scoreOf, type Insight, type OpeningLine, type Repertoire, type Tally, type WeakSpot } from '../../core/repertoire/Repertoire'
import { Rules, type Color } from '../../core/rules/Rules'
import { useIsPro } from '../../data/player'
import type { RepertoireData } from '../../data/repertoire'
import { t } from '../../i18n'
import { Icon, MiniBoard } from '../../ui/components'
import { UpgradeButton, useUpgrade } from '../../ui/ProGate'
import s from './Repertoire.module.css'

// MARK: Words

export function sideName(color: Color): string {
  return color === 'w' ? t('White') : t('Black')
}

/** One insight as a sentence and a short detail. */
export function insightWords(i: Insight): { text: string; detail?: string } {
  switch (i.kind) {
    case 'losesMost':
      return {
        text: i.color === 'w' ? t('You lose most in the %@ as White', i.opening.name) : t('You lose most in the %@ as Black', i.opening.name),
        detail: t('%lld of %lld lost', i.opening.losses, i.opening.games),
      }
    case 'bestIn':
      return {
        text: i.color === 'w' ? t('Your best: the %@ as White', i.opening.name) : t('Your best: the %@ as Black', i.opening.name),
        detail: `${scoreOf(i.opening)}%`,
      }
    case 'costsMost':
      return {
        text: i.spot.opening
          ? t('Move %lld of the %@ costs you most', i.spot.moveNumber, familyOf(i.spot.opening.name))
          : t('Move %lld costs you most', i.spot.moveNumber),
        detail: t('%@ in %lld games', moveLabel(i.spot.moveNumber, i.spot.color, i.spot.played.san), i.spot.games),
      }
    case 'leavesBook':
      return { text: i.color === 'w' ? t('You leave the book at move %lld as White', i.moveNumber) : t('You leave the book at move %lld as Black', i.moveNumber) }
  }
}

/** "6.d4" / "6…Nf6". */
export function moveLabel(moveNumber: number, color: Color, san: string): string {
  return `${moveNumber}${color === 'w' ? '.' : '…'}${san}`
}

/** "1.e4 e5 2.Nf3 Nc6" for SAN moves from the start. */
export function lineText(sans: readonly string[]): string {
  return sans.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}.${san}` : san)).join(' ')
}

// MARK: Small parts

/** A square in the side's colour: which side an opening row is about. */
export function SideMark({ color }: { color: Color }) {
  return <span className={`${s.side} ${color === 'w' ? s.sideWhite : s.sideBlack}`} aria-label={sideName(color)} role="img" />
}

/** Score as a mono percentage over a thin bar. */
export function ScoreMeter({ tally }: { tally: Tally }) {
  const score = scoreOf(tally)
  return (
    <span className={s.meter} aria-label={t('Score %lld%%', score)}>
      <span className={s.meterValue}>{score}%</span>
      <span className={s.meterTrack} aria-hidden>
        <span style={{ width: `${score}%` }} />
      </span>
    </span>
  )
}

export function OpeningRow({ line, locked = false }: { line: OpeningLine; locked?: boolean }) {
  return (
    <span className={s.row} data-testid="opening-row">
      <SideMark color={line.color} />
      <span className={`${s.rowName} ${locked ? s.redacted : ''}`}>{line.name}</span>
      <span className={s.rowGames}>{line.games === 1 ? t('1 game') : t('%lld games', line.games)}</span>
      {locked ? <span className={s.meterLocked} aria-hidden /> : <ScoreMeter tally={line} />}
    </span>
  )
}

/** The most played line from the start, its opening, games and score. */
export function TopLine({ rep, compact }: { rep: Repertoire; compact?: boolean }) {
  const line = mainLine(rep.root, compact ? 6 : 8)
  const last = line.at(-1)
  if (!last) return null
  return (
    <div className={s.topLine} data-testid="top-line">
      <span className={s.topLabel}>
        <SideMark color={rep.color} />
        {rep.color === 'w' ? t('Your main line as White') : t('Your main line as Black')}
      </span>
      <span className={s.topMoves}>{lineText(line.map((n) => n.san))}</span>
      <span className={s.topMeta}>
        {last.opening && <span className={s.topOpening}>{last.opening.name}</span>}
        <span>{last.games === 1 ? t('1 game') : t('%lld games', last.games)}</span>
        <ScoreMeter tally={last} />
      </span>
    </div>
  )
}

/** Opens the drill for a weak spot, or the paywall for free users. */
export function useDrill(): (spot: WeakSpot) => void {
  const navigate = useNavigate()
  const isPro = useIsPro()
  const upgrade = useUpgrade('repertoire')
  return (spot) => {
    if (!isPro) return upgrade()
    navigate(drillHref({ color: spot.color, path: spot.path, fix: spot.fix?.line ?? [], played: spot.played.uci }))
  }
}

/** A weak line: the position after the player's move, what they played, and the drill. */
export function WeakLineCard({ spot, size = 112 }: { spot: WeakSpot; size?: number }) {
  const drill = useDrill()
  const after = Rules.apply(spot.played.uci, spot.fen)?.fenAfter ?? spot.fen
  const mistake = spot.kind === 'mistake'
  const label = moveLabel(spot.moveNumber, spot.color, spot.played.san)
  return (
    <div className={s.weak} data-testid="weak-line">
      <MiniBoard fen={after} size={size} orientation={spot.color} highlight={mistake ? spot.played.uci.slice(2, 4) : undefined} badge={mistake ? 'mistake' : undefined} />
      <div className={s.weakText}>
        <span className={s.weakTitle}>{spot.opening ? familyOf(spot.opening.name) : t('Your line')}</span>
        <span className={s.weakContext}>
          {mistake
            ? spot.games === 1
              ? t('%@ went wrong · 1 game', label)
              : t('%@ went wrong · %lld games', label, spot.games)
            : spot.losses === 1
              ? t('%@ left the book · 1 loss', label)
              : t('%@ left the book · %lld losses', label, spot.losses)}
        </span>
        <button type="button" className={s.drill} onClick={() => drill(spot)} data-testid="drill-open">
          <span>{t('Drill it')}</span>
        </button>
      </div>
    </div>
  )
}

// MARK: You

/** Openings rows for You: the most played of both colours. */
function topOpenings(data: RepertoireData, n: number): OpeningLine[] {
  return [...data.white.openings, ...data.black.openings].sort((a, b) => b.games - a.games || scoreOf(a) - scoreOf(b)).slice(0, n)
}

export function hasRepertoire(data: RepertoireData | undefined): data is RepertoireData {
  return data !== undefined && data.white.tally.games + data.black.tally.games > 0
}

/**
 * You's openings block: the main insight, the top openings and the first weak line. Free users
 * see their main line and the first opening; the rest stays locked.
 */
export function OpeningsOverview({ data, desk = false }: { data: RepertoireData; desk?: boolean }) {
  const isPro = useIsPro()
  const rows = topOpenings(data, desk ? 4 : 3)
  const insight = data.insights[0]
  const weak = [...data.white.weakSpots, ...data.black.weakSpots].sort((a, b) => b.games - a.games)[0]
  const main = data.white.tally.games >= data.black.tally.games ? data.white : data.black
  if (!isPro) {
    return (
      <div className={s.overview} data-testid="openings-overview-locked">
        <TopLine rep={main} compact={!desk} />
        <UpgradeButton feature="repertoire">
          <span className={s.rows}>
            {rows.map((r, i) => (
              <OpeningRow key={`${r.color}${r.name}`} line={r} locked={i > 0} />
            ))}
          </span>
          <span className={s.unlock}>
            <Icon name="lock" size={14} />
            {t('Your whole repertoire and drills with Pro')}
          </span>
        </UpgradeButton>
      </div>
    )
  }
  return (
    <div className={`${s.overview} ${desk ? s.overviewDesk : ''}`} data-testid="openings-overview">
      <div className={s.overviewMain}>
        {insight && <InsightLine insight={insight} />}
        <span className={s.rows}>
          {rows.map((r) => (
            <OpeningRow key={`${r.color}${r.name}`} line={r} />
          ))}
        </span>
      </div>
      {weak && (
        <div className={s.overviewWeak}>
          <WeakLineCard spot={weak} size={desk ? 132 : 112} />
        </div>
      )}
    </div>
  )
}

export function InsightLine({ insight, big }: { insight: Insight; big?: boolean }) {
  const w = insightWords(insight)
  return (
    <span className={`${s.insight} ${big ? s.insightBig : ''}`} data-testid="insight">
      <span className={s.insightText}>{w.text}</span>
      {w.detail && <span className={s.insightDetail}>{w.detail}</span>}
    </span>
  )
}

/** "See all" link to the Openings page. */
export function SeeAll() {
  return (
    <Link to="/you/openings" className={s.seeAll} data-testid="openings-see-all">
      {t('See all')}
    </Link>
  )
}

