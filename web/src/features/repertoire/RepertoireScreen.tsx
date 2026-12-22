// Your openings (/you/openings), a Coach Pro page: for White or Black, what the games say (a few
// insights), the lines to fix (weak spots, each a drill), the repertoire tree (the moves you and
// your opponents played, games and score per move, explorer style: tap a move to go down), and
// the openings you play. Free users see their main line and the first opening; the rest is locked.
//
// Desktop: the tree (board beside the moves) and the openings in the main column; insights and
// the lines to fix in the rail. Phone: one column, the lines to fix first.
import { useState } from 'react'
import { familyOf, nodeAt, type Repertoire, type RepNode } from '../../core/repertoire/Repertoire'
import type { Color } from '../../core/rules/Rules'
import { useIsPro } from '../../data/player'
import { repertoireFor, useRepertoire, type RepertoireData } from '../../data/repertoire'
import { t } from '../../i18n'
import { MiniBoard, Segmented } from '../../ui/components'
import { DeskCard, DeskPage, useWidth } from '../../ui/desk/Desk'
import { NavHeader } from '../../ui/NavHeader'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import { DeskBackTitle } from '../pro/ProParts'
import { hasRepertoire, InsightLine, moveLabel, OpeningRow, OpeningsOverview, ScoreMeter, useDrill, WeakLineCard } from './RepertoireParts'
import p from '../../ui/page.module.css'
import s from './Repertoire.module.css'

export function RepertoireScreen() {
  useLanguage()
  const data = useRepertoire()
  const desktop = useIsDesktop()
  const isPro = useIsPro()
  const [picked, setPicked] = useState<Color>()
  // undefined = where the player's games first branch (a lone 1.e4 is no choice to look at).
  const [chosen, setPath] = useState<string[]>()

  const title = t('Your openings')
  const color: Color = picked ?? (data && data.black.tally.games > data.white.tally.games ? 'b' : 'w')
  const side = (
    <Segmented
      label={t('Side')}
      value={color}
      options={[
        { value: 'w', title: t('White') },
        { value: 'b', title: t('Black') },
      ]}
      onChange={(c) => {
        setPicked(c)
        setPath(undefined)
      }}
    />
  )

  let body: React.ReactNode
  let rail: React.ReactNode
  if (!data) body = <div className={p.loading} />
  else if (!hasRepertoire(data)) body = <p className={p.secondary}>{t('Play or import a few games and your openings show up here.')}</p>
  else if (!isPro && desktop) {
    // Free on desktop: the overview in the main column, one line to fix in the rail (its drill asks for Pro).
    const weak = [...data.white.weakSpots, ...data.black.weakSpots].sort((a, b) => b.games - a.games)[0]
    body = (
      <DeskCard>
        <OpeningsOverview data={data} desk={false} />
      </DeskCard>
    )
    rail = weak && (
      <DeskCard title={t('Lines to fix')}>
        <WeakLineCard spot={weak} />
      </DeskCard>
    )
  } else if (!isPro) body = <OpeningsOverview data={data} desk={false} />
  else {
    const rep = repertoireFor(data, color)
    const parts = sections(data, rep, chosen ?? firstBranch(rep), setPath, desktop)
    if (desktop) {
      body = (
        <>
          <DeskCard testId="rep-tree">{parts.tree}</DeskCard>
          {parts.openings && <DeskCard title={t('Openings')}>{parts.openings}</DeskCard>}
        </>
      )
      rail = (
        <>
          {parts.insights && <DeskCard title={t('In short')}>{parts.insights}</DeskCard>}
          {parts.weak && <DeskCard title={t('Lines to fix')} testId="rep-weak">{parts.weak}</DeskCard>}
        </>
      )
    } else {
      body = (
        <>
          {parts.insights && <div className={s.phoneInsights}>{parts.insights}</div>}
          {parts.weak && (
            <>
              <h2 className={s.section}>{t('Lines to fix')}</h2>
              {parts.weak}
            </>
          )}
          <h2 className={s.section}>{t('Your tree')}</h2>
          {parts.tree}
          {parts.openings && (
            <>
              <h2 className={s.section}>{t('Openings')}</h2>
              {parts.openings}
            </>
          )}
        </>
      )
    }
  }

  const showSide = data !== undefined && hasRepertoire(data) && isPro
  if (desktop)
    return (
      <DeskPage header={<DeskBackTitle title={title} />} trailing={showSide ? <div className={s.deskSide}>{side}</div> : undefined} rail={rail} testId="repertoire">
        {body}
      </DeskPage>
    )
  return (
    <div className={s.phone} data-testid="repertoire">
      <NavHeader title={title} />
      <div className={`${p.page} ${s.phoneBody}`}>
        {showSide && side}
        {body}
      </div>
    </div>
  )
}

function sections(data: RepertoireData, rep: Repertoire, path: string[], setPath: (p: string[]) => void, desktop: boolean) {
  const insights = data.insights.filter((i) => i.color === rep.color)
  const weak = rep.weakSpots.slice(0, desktop ? 3 : 4)
  return {
    insights:
      insights.length > 0 ? (
        <div className={s.insights}>
          {insights.map((i, n) => (
            <InsightLine key={n} insight={i} big={n === 0} />
          ))}
        </div>
      ) : undefined,
    weak:
      weak.length > 0 ? (
        <div className={s.weakList}>
          {weak.map((w) => (
            <WeakLineCard key={w.id} spot={w} size={desktop ? 104 : 112} />
          ))}
        </div>
      ) : undefined,
    tree: <TreeExplorer rep={rep} path={path} onPath={setPath} />,
    openings:
      rep.openings.length > 0 ? (
        <div className={s.rows}>
          {rep.openings.map((o) => (
            <OpeningRow key={o.name} line={o} />
          ))}
        </div>
      ) : undefined,
  }
}

/** The repertoire tree, one position at a time: the board, the line so far, the moves from here. */
function TreeExplorer({ rep, path, onPath }: { rep: Repertoire; path: string[]; onPath: (p: string[]) => void }) {
  const desktop = useIsDesktop()
  const [ref, width] = useWidth<HTMLDivElement>()
  const node = nodeAt(rep.root, path) ?? rep.root
  const trail: RepNode[] = []
  for (let i = 1; i <= node.path.length; i++) {
    const n = nodeAt(rep.root, node.path.slice(0, i))
    if (n) trail.push(n)
  }
  const ply = node.path.length
  const mover: Color = ply % 2 === 0 ? 'w' : 'b'
  const yours = mover === rep.color
  const spot = rep.weakSpots.find((w) => w.path.join(' ') === node.path.join(' '))
  const side = desktop ? Math.min(340, Math.max(220, Math.floor(width * 0.42))) : Math.min(width, 420)
  const drill = useDrill()

  return (
    <div ref={ref} className={`${s.tree} ${desktop ? s.treeDesk : ''}`} data-testid="rep-explorer">
      {width > 0 && (
        <div className={s.treeBoard} style={{ width: side }}>
          <MiniBoard fen={node.fen} size={side} orientation={rep.color} highlight={node.uci ? node.uci.slice(2, 4) : undefined} tint="var(--color-accent)" />
        </div>
      )}
      <div className={s.treeSide}>
        <div className={s.trail} aria-label={t('Line')}>
          <button type="button" className={`${s.crumb} ${ply === 0 ? s.crumbOn : ''}`} onClick={() => onPath([])} data-testid="rep-crumb-start">
            {t('Start')}
          </button>
          {trail.map((n, i) => (
            <button key={i} type="button" className={`${s.crumb} ${i === trail.length - 1 ? s.crumbOn : ''}`} onClick={() => onPath(n.path)}>
              {i % 2 === 0 ? `${i / 2 + 1}.${n.san}` : n.san}
            </button>
          ))}
        </div>
        <div className={s.treeHead}>
          <span className={s.treeName}>{node.opening ? node.opening.name : t('Start position')}</span>
          <span className={s.treeMeta}>
            {node.games === 1 ? t('1 game') : t('%lld games', node.games)}
            {ply > 0 && <ScoreMeter tally={node} />}
          </span>
        </div>
        {spot && (
          <div className={s.spot} data-testid="rep-spot">
            <span>
              {spot.kind === 'mistake'
                ? t('%@ went wrong here', moveLabel(spot.moveNumber, spot.color, spot.played.san))
                : t('%@ left the book here', moveLabel(spot.moveNumber, spot.color, spot.played.san))}
            </span>
            <button type="button" className={s.spotDrill} onClick={() => drill(spot)}>
              {t('Drill it')}
            </button>
          </div>
        )}
        <span className={s.moverLabel}>{node.children.length === 0 ? '' : yours ? t('Your moves') : t('Their replies')}</span>
        {node.children.length === 0 ? (
          <p className={p.secondary}>{t('No games past this move.')}</p>
        ) : (
          <div className={s.moves}>
            {node.children.map((c) => (
              <button key={c.uci} type="button" className={s.moveRow} onClick={() => onPath(c.path)} data-testid="rep-move">
                <span className={s.moveSan}>{moveLabel(Math.floor(ply / 2) + 1, mover, c.san)}</span>
                <span className={s.moveOpening}>{c.opening && c.opening.name !== node.opening?.name ? variationOf(c.opening.name, node.opening?.name) : ''}</span>
                <span className={s.rowGames}>{c.games}</span>
                <ScoreMeter tally={c} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** A child's name beside its move: only the variation when the family is the same. */
function variationOf(name: string, parent: string | undefined): string {
  if (!parent || familyOf(name) !== familyOf(parent)) return name
  return name.slice(name.indexOf(':') + 1).trim() || name
}

/** The path down the only move played until the games split (at most six plies). */
function firstBranch(rep: Repertoire): string[] {
  let node = rep.root
  while (node.children.length === 1 && node.path.length < 6) node = node.children[0]
  return node.path
}
