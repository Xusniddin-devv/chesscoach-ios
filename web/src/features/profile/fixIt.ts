// "Fix it": five puzzles for one habit, the user's own positions first, then bank puzzles on its
// themes. Shared by the You tab and the desktop Home rail.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Motif } from '../../core/analysis/Motifs'
import { isFreeplay, type GameSnapshot } from '../../core/persistence/GameSnapshot'
import { BlunderPuzzles } from '../../core/puzzles/BlunderPuzzles'
import { PuzzleBank } from '../../core/puzzles/PuzzleBank'
import { motifTitle } from '../../core/profile/ProfileStats'
import { allPuzzleProgress } from '../../data/db'
import { useIsPro } from '../../data/player'
import type { ProfileModel } from '../../data/profileModel'
import { PuzzleAllowance } from '../../data/training'
import { useUpgrade } from '../../ui/ProGate'
import { makeSessionSetup } from '../puzzles/PuzzleSessionModel'

export const FIX_COUNT = 5

export function useFixIt(data: { model: ProfileModel; snapshots: GameSnapshot[] } | undefined): (motif: Motif) => Promise<void> {
  const navigate = useNavigate()
  const isPro = useIsPro()
  const upgradePuzzles = useUpgrade('unlimitedPuzzles')
  const [bankReady, setBankReady] = useState(false)
  useEffect(() => {
    void PuzzleBank.load().then(() => setBankReady(true))
  }, [])

  return async (motif: Motif) => {
    if (!data) return
    const { model, snapshots } = data
    if (!bankReady) await PuzzleBank.load()
    const daily = PuzzleBank.daily(new Date())
    const remaining = PuzzleAllowance.remaining(await allPuzzleProgress(), daily?.id, isPro)
    if (remaining === 0) return upgradePuzzles()
    const puzzles = BlunderPuzzles.fixIt(motif, snapshots, model.trainingRating, Math.min(FIX_COUNT, remaining ?? FIX_COUNT))
    if (puzzles.length === 0) return
    const own = new Set(snapshots.filter((g) => !isFreeplay(g)).flatMap((g) => BlunderPuzzles.from(g)).map((pz) => pz.id))
    navigate('/puzzles/session', {
      state: makeSessionSetup('review', motifTitle(motif), puzzles, Object.fromEntries(puzzles.map((pz) => [pz.id, own.has(pz.id) ? ('blunder' as const) : ('bank' as const)])), PuzzleBank.themes(motif)[0]),
    })
  }
}
