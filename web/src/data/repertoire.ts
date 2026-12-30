// The opening repertoire of the player's own saved games (bot games and imports; pro games and
// the analysis board never count), both colours, rebuilt after data changes.
import { useEffect, useState } from 'react'
import { OpeningBook } from '../core/analysis/OpeningBook'
import { buildRepertoire, insightsOf, type Insight, type Repertoire } from '../core/repertoire/Repertoire'
import type { Color } from '../core/rules/Rules'
import { listGames } from './db'
import { useDataVersion } from './training'

export interface RepertoireData {
  white: Repertoire
  black: Repertoire
  insights: Insight[]
}

export function repertoireFor(data: RepertoireData, color: Color): Repertoire {
  return color === 'w' ? data.white : data.black
}

export async function loadRepertoire(): Promise<RepertoireData> {
  const [games] = await Promise.all([listGames({ excludeFreeplay: true }), OpeningBook.load()])
  const white = buildRepertoire(games, 'w', OpeningBook)
  const black = buildRepertoire(games, 'b', OpeningBook)
  return { white, black, insights: insightsOf([white, black], 4) }
}

export function useRepertoire(): RepertoireData | undefined {
  const version = useDataVersion()
  const [data, setData] = useState<RepertoireData>()
  useEffect(() => {
    let live = true
    void loadRepertoire()
      .then((d) => live && setData(d))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [version])
  return data
}
