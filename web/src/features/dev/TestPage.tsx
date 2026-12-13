// Pipeline check only (scaffold step): the board with the exported art at the start position,
// and one Stockfish search in the Web Worker. The real screens replace this page.
import { useState } from 'react'
import { Position, Rules, squareAt } from '../../core/rules/Rules'
import { getEngine } from '../../engine/StockfishEngine'
import styles from './TestPage.module.css'

const position = Position.parse(Rules.startFen)!

function Board() {
  const squares = []
  for (let rank = 8; rank >= 1; rank--) {
    for (let file = 1; file <= 8; file++) {
      const sq = squareAt(file, rank)!
      const piece = position.piece(sq)
      const light = (file + rank) % 2 === 1
      squares.push(
        <div key={sq} className={light ? styles.light : styles.dark} data-square={sq}>
          {piece && <img src={`/assets/pieces/default/${piece.color}${piece.kind}.webp`} alt={`${piece.color}${piece.kind}`} draggable={false} />}
        </div>,
      )
    }
  }
  return <div className={styles.board}>{squares}</div>
}

interface Outcome {
  bestMove: string
  eval: string
  depth: number
  ms: number
}

export default function TestPage() {
  const [running, setRunning] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>()
  const [error, setError] = useState<string>()

  async function run() {
    setRunning(true)
    setError(undefined)
    const started = performance.now()
    try {
      const r = await getEngine().analyze({ startFen: Rules.startFen, moves: [], depth: 16, multiPV: 1 })
      const line = r.lines[0]
      const score = line?.score
      const evalText = score?.mate !== undefined ? `#${score.mate}` : `${((score?.cp ?? 0) / 100).toFixed(2)}`
      setOutcome({ bestMove: r.bestMove, eval: evalText, depth: line?.depth ?? 0, ms: Math.round(performance.now() - started) })
    } catch (e) {
      setError(String(e))
    } finally {
      setRunning(false)
    }
  }

  return (
    <main className={styles.page}>
      <Board />
      <button className={styles.button} onClick={run} disabled={running}>
        {running ? 'Thinking…' : 'Run Stockfish'}
      </button>
      {outcome && (
        <p className={styles.result} data-testid="engine-result">
          bestmove <b>{outcome.bestMove}</b> · eval <b>{outcome.eval}</b> · depth <b>{outcome.depth}</b> · {outcome.ms} ms
        </p>
      )}
      {error && <p className={styles.error}>{error}</p>}
    </main>
  )
}
