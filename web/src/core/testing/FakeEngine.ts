// Port of Tests/ChessCoreTests/Support/FakeEngine.swift: a scripted ChessEngine for tests.
import {
  cacheKey,
  EngineCancelled,
  type AnalysisRequest,
  type AnalysisResult,
  type ChessEngine,
} from '../engine/EngineTypes'

export class FakeEngineError extends Error {
  constructor() {
    super('FakeEngineError')
    this.name = 'FakeEngineError'
  }
}

export interface OpponentCall {
  startFen: string
  moves: string[]
  elo: number
}

/**
 * A suspension point that test code opens and closes. Waiters either honour cancellation
 * (reject with `EngineCancelled` when their AbortSignal fires, like the real engine) or ignore
 * it until opened.
 */
export class Gate {
  private closed = false
  private waiters = new Map<number, () => void>()
  private nextId = 0

  get waiterCount(): number {
    return this.waiters.size
  }

  close(): void {
    this.closed = true
  }

  open(): void {
    this.closed = false
    const toResume = [...this.waiters.values()]
    this.waiters.clear()
    toResume.forEach((r) => r())
  }

  async pass(honoringCancellation: boolean, signal?: AbortSignal): Promise<void> {
    const id = this.nextId++
    if (honoringCancellation && signal?.aborted) throw new EngineCancelled()
    await new Promise<void>((resolve) => {
      if (!this.closed) {
        resolve()
        return
      }
      this.waiters.set(id, resolve)
      if (honoringCancellation && signal) {
        signal.addEventListener(
          'abort',
          () => {
            if (this.waiters.delete(id)) resolve()
          },
          { once: true },
        )
      }
    })
    if (honoringCancellation && signal?.aborted) throw new EngineCancelled()
  }
}

/** Waits until `predicate` holds, yielding to the event loop between checks. */
export async function until(predicate: () => boolean, maxTurns = 10_000): Promise<void> {
  for (let i = 0; i < maxTurns; i++) {
    if (predicate()) return
    await new Promise((r) => setTimeout(r, 0))
  }
  throw new Error('until: condition never became true')
}

export class FakeEngine implements ChessEngine {
  private results = new Map<string, AnalysisResult>()
  readonly requests: AnalysisRequest[] = []
  readonly opponentCalls: OpponentCall[] = []
  private botMoves: string[]
  private throwOnNextOpponentMove = false
  private throwOnNextAnalyze = false

  readonly defaultResult: AnalysisResult
  readonly analysisGate = new Gate()
  readonly opponentGate = new Gate()
  readonly honorsCancellation: boolean

  constructor(
    opts: { botMoves?: string[]; defaultResult?: AnalysisResult; honorsCancellation?: boolean } = {},
  ) {
    this.botMoves = [...(opts.botMoves ?? [])]
    this.defaultResult = opts.defaultResult ?? {
      bestMove: '',
      lines: [{ multipv: 1, depth: 16, score: { cp: 0 }, pv: [] }],
    }
    this.honorsCancellation = opts.honorsCancellation ?? true
  }

  script(request: AnalysisRequest, result: AnalysisResult): void {
    this.results.set(cacheKey(request), result)
  }

  failNextOpponentMove(): void {
    this.throwOnNextOpponentMove = true
  }

  failNextAnalyze(): void {
    this.throwOnNextAnalyze = true
  }

  async analyze(request: AnalysisRequest, signal?: AbortSignal): Promise<AnalysisResult> {
    this.requests.push(request)
    const shouldThrow = this.throwOnNextAnalyze
    this.throwOnNextAnalyze = false
    if (shouldThrow) throw new FakeEngineError()
    await this.analysisGate.pass(this.honorsCancellation, signal)
    return this.results.get(cacheKey(request)) ?? this.defaultResult
  }

  analyzeInBackground(request: AnalysisRequest, signal?: AbortSignal): Promise<AnalysisResult> {
    return this.analyze(request, signal)
  }

  async opponentMove(startFen: string, moves: string[], elo: number, signal?: AbortSignal): Promise<string> {
    this.opponentCalls.push({ startFen, moves, elo })
    const shouldThrow = this.throwOnNextOpponentMove
    this.throwOnNextOpponentMove = false
    await this.opponentGate.pass(this.honorsCancellation, signal)
    if (shouldThrow) throw new FakeEngineError()
    return this.botMoves.length === 0 ? '' : this.botMoves.shift()!
  }
}
