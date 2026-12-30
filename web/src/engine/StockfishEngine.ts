// Port of StockfishKit/StockfishEngine.swift for the browser: Stockfish 18 lite (single-threaded
// WASM) running in a Web Worker, spoken to over UCI.
//
// One engine serves analysis and the bot opponent by switching options: `opponentMove` sets its
// strength options (see `botStyle`), and every analysis search sets UCI_LimitStrength false,
// Skill Level 20 and its MultiPV again before searching, so a bot's limit never leaks into a
// review.
//
// Requests run one at a time in arrival order (a FIFO), so no command but the search itself is
// ever in flight: `setoption`, `position` and `go` are only sent once the previous `bestmove`
// has arrived. Each search waits for `readyok` after its options.
//
// Cancelling a caller (AbortSignal) never cuts an exchange short: it sends `stop`, the engine
// output is still read up to `bestmove`, and the caller gets `EngineCancelled`. The engine keeps
// running; only engine errors (timeout, worker failure) restart it.
//
// Background lane (`analyzeInBackground`): foreground requests are served before waiting
// background ones, and a foreground request that arrives while a background search runs stops it
// at once; the background caller gets `EngineYielded` and asks again later. Background results
// bypass the one-entry cache so they never evict the position a foreground screen is looking at.
import { EngineCancelled, EngineYielded, type AnalysisRequest, type AnalysisResult, type ChessEngine } from '../core/engine/EngineTypes'
import { botStyle, pickHumanlikeMove, type RandomSource } from '../core/play/Levels'
import { Rules } from '../core/rules/Rules'
import { UCIParser, deepestLines } from './UCIParser'

/** No `bestmove` (or `readyok`) in time, or the worker died: the engine is restarted. */
export class EngineError extends Error {
  readonly reason: 'timeout' | 'notRunning' | 'failed'
  constructor(reason: 'timeout' | 'notRunning' | 'failed', detail?: string) {
    super(`EngineError.${reason}${detail ? `: ${detail}` : ''}`)
    this.name = 'EngineError'
    this.reason = reason
  }
}

/** A UCI line transport: a Web Worker in the browser, the npm engine in Node tests. */
export interface EngineChannel {
  send(command: string): void
  onLine(listener: (line: string) => void): void
  onError(listener: (message: string) => void): void
  terminate(): void
}

export type ChannelFactory = () => EngineChannel | Promise<EngineChannel>

/** The Stockfish worker script served from public/engine (copied by scripts/copy-engine.mjs). */
export const STOCKFISH_WORKER_PATH = 'engine/stockfish-18-lite-single.js'

/** A channel over the Stockfish Web Worker. The script finds its .wasm next to itself. */
export function workerChannel(url: string): EngineChannel {
  const worker = new Worker(url)
  return {
    send: (command) => worker.postMessage(command),
    onLine: (listener) => {
      worker.addEventListener('message', (e: MessageEvent) => {
        const data: unknown = e.data
        if (typeof data === 'string') {
          for (const line of data.split('\n')) if (line.length > 0) listener(line)
        }
      })
    },
    onError: (listener) => {
      worker.addEventListener('error', (e: ErrorEvent) => listener(e.message || 'worker error'))
      worker.addEventListener('messageerror', () => listener('worker messageerror'))
    },
    terminate: () => worker.terminate(),
  }
}

type Options = [string, string][]

interface Collector {
  lines: string[]
  done: (line: string) => boolean
  resolve: (lines: string[]) => void
  reject: (error: unknown) => void
}

interface Waiter {
  resume: () => void
  signal?: AbortSignal
  onAbort?: () => void
}

function analystOptions(multiPV: number): Options {
  return [
    ['UCI_LimitStrength', 'false'],
    ['Skill Level', '20'],
    ['MultiPV', `${multiPV}`],
  ]
}

function sameRequest(a: AnalysisRequest, b: AnalysisRequest): boolean {
  return (
    a.startFen === b.startFen &&
    a.depth === b.depth &&
    a.multiPV === b.multiPV &&
    a.nodes === b.nodes &&
    a.moves.length === b.moves.length &&
    a.moves.every((m, i) => m === b.moves[i])
  )
}

function isVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible'
}

export interface StockfishEngineOptions {
  threads?: number
  hashMB?: number
  /** Visible time without `bestmove` / `readyok` before the engine is restarted. */
  searchTimeoutMs?: number
  random?: RandomSource
}

export class StockfishEngine implements ChessEngine {
  private readonly factory: ChannelFactory
  private readonly searchTimeoutMs: number
  private readonly random: RandomSource

  private threads: number
  private hashMB: number
  private optionsChanged = true
  private running = false
  private channel: EngineChannel | undefined
  private collector: Collector | undefined
  /** Bumped on every start, so lines from a terminated worker are ignored. */
  private generation = 0

  private busy = false
  private waiting: Waiter[] = []
  private backgroundWaiting: Waiter[] = []
  /** The current holder came through the background lane. */
  private holderIsBackground = false
  /** A foreground request stopped the background holder's search. */
  private preempted = false

  private cache: { request: AnalysisRequest; result: AnalysisResult } | undefined

  /** Number of `go` commands sent (test hook). */
  searchCount = 0
  /** The last `position` command sent (test hook). */
  lastPositionCommand: string | undefined
  /** The last `go` command sent (test hook). */
  lastGoCommand: string | undefined
  /** Background searches stopped by a foreground request (test hook). */
  preemptions = 0
  /** The `setoption` commands sent before the last search (test hook). */
  lastSearchOptions: string[] = []
  /** Number of engine starts (test hook). */
  startCount = 0

  constructor(factory: ChannelFactory, options: StockfishEngineOptions = {}) {
    this.factory = factory
    this.threads = options.threads ?? 1
    this.hashMB = options.hashMB ?? 32
    this.searchTimeoutMs = options.searchTimeoutMs ?? 30_000
    this.random = options.random ?? Math.random
  }

  /** Threads and hash size, applied before the next search (never during one). */
  async configure(threads: number, hashMB: number): Promise<void> {
    await this.acquire(false)
    try {
      this.threads = threads
      this.hashMB = hashMB
      this.optionsChanged = true
    } finally {
      this.release()
    }
  }

  async analyze(request: AnalysisRequest, signal?: AbortSignal): Promise<AnalysisResult> {
    await this.acquire(false, signal)
    try {
      if (this.cache && sameRequest(this.cache.request, request)) return this.cache.result
      const result = await this.runAnalysis(request, signal)
      this.cache = { request: { ...request, moves: [...request.moves] }, result }
      return result
    } finally {
      this.release()
    }
  }

  /**
   * Low priority: waits behind every foreground request and is stopped by one that arrives
   * mid-search (`EngineYielded`). Not cached.
   */
  async analyzeInBackground(request: AnalysisRequest, signal?: AbortSignal): Promise<AnalysisResult> {
    await this.acquire(true, signal)
    try {
      if (this.preempted) throw new EngineYielded()
      const result = await this.runAnalysis(request, signal)
      if (this.preempted) throw new EngineYielded() // a stopped search is not an answer
      return result
    } finally {
      this.release()
    }
  }

  async opponentMove(startFen: string, moves: string[], elo: number, signal?: AbortSignal): Promise<string> {
    await this.acquire(false, signal)
    try {
      const style = botStyle(elo)
      switch (style.kind) {
        case 'full': {
          const output = await this.search(
            startFen,
            moves,
            [['UCI_LimitStrength', 'false'], ['Skill Level', '20'], ['MultiPV', '1']],
            `go depth ${style.depth} movetime 2500`,
            signal,
          )
          return UCIParser.bestMove(output[output.length - 1] ?? '') ?? ''
        }
        case 'limited': {
          const output = await this.search(
            startFen,
            moves,
            [['UCI_LimitStrength', 'true'], ['UCI_Elo', `${style.uciElo}`], ['Skill Level', '20'], ['MultiPV', '1']],
            `go movetime ${style.movetimeMs}`,
            signal,
          )
          return UCIParser.bestMove(output[output.length - 1] ?? '') ?? ''
        }
        case 'humanlike': {
          const s = style.style
          const output = await this.search(
            startFen,
            moves,
            [['UCI_LimitStrength', 'false'], ['Skill Level', '20'], ['MultiPV', `${s.multiPV}`]],
            `go depth ${s.depth} movetime 2500`,
            signal,
          )
          const engineBest = UCIParser.bestMove(output[output.length - 1] ?? '') ?? ''
          const fen = Rules.fen(startFen, moves)
          if (fen === undefined) return engineBest
          const legal = Rules.legalMoves(fen)
          if (legal.length === 0) return engineBest
          return pickHumanlikeMove(deepestLines(output), legal, s, this.random)
        }
      }
    } finally {
      this.release()
    }
  }

  /** Quits the engine and starts a fresh one. If the new start fails, the next request tries again. */
  async restart(): Promise<void> {
    await this.acquire(false)
    try {
      await this.restartNow()
    } finally {
      this.release()
    }
  }

  /** Quits the engine; the next request starts it again (e.g. to free memory when hidden). */
  async shutdown(): Promise<void> {
    await this.acquire(false)
    try {
      this.stop()
    } finally {
      this.release()
    }
  }

  /** Forgets the cached analysis so the next request really searches. */
  async clearCache(): Promise<void> {
    await this.acquire(false)
    try {
      this.cache = undefined
    } finally {
      this.release()
    }
  }

  /** `go movetime` from the position, returning the deepest depth reached (benchmark). Not cached. */
  async searchMovetime(startFen: string, moves: string[], multiPV: number, milliseconds: number, signal?: AbortSignal): Promise<number> {
    await this.acquire(false, signal)
    try {
      const lines = await this.search(startFen, moves, analystOptions(multiPV), `go movetime ${milliseconds}`, signal)
      return Math.max(0, ...lines.map((l) => UCIParser.info(l)?.depth ?? 0))
    } finally {
      this.release()
    }
  }

  private async runAnalysis(request: AnalysisRequest, signal?: AbortSignal): Promise<AnalysisResult> {
    const go = request.nodes !== undefined ? `go nodes ${request.nodes}` : `go depth ${request.depth}`
    const lines = await this.search(request.startFen, request.moves, analystOptions(request.multiPV), go, signal)
    return {
      bestMove: UCIParser.bestMove(lines[lines.length - 1] ?? '') ?? '',
      lines: deepestLines(lines),
    }
  }

  // MARK: FIFO

  private acquire(background: boolean, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(new EngineCancelled())
    if (!this.busy) {
      this.busy = true
      this.holderIsBackground = background
      this.preempted = false
      return Promise.resolve()
    }
    if (!background && this.holderIsBackground && !this.preempted) {
      // Stop the background search now; harmless if it hasn't sent `go` yet (it checks
      // `preempted` before searching).
      this.preempted = true
      this.preemptions += 1
      if (this.running) this.channel?.send('stop')
    }
    return new Promise<void>((resolve, reject) => {
      const queue = background ? this.backgroundWaiting : this.waiting
      const waiter: Waiter = { resume: resolve, signal }
      if (signal) {
        // A cancelled queued request leaves the queue at once and sends nothing.
        waiter.onAbort = () => {
          const i = queue.indexOf(waiter)
          if (i >= 0) queue.splice(i, 1)
          reject(new EngineCancelled())
        }
        signal.addEventListener('abort', waiter.onAbort, { once: true })
      }
      queue.push(waiter)
    })
  }

  /** Hands the engine to the next waiting request (foreground first), keeping `busy` set. */
  private release(): void {
    this.preempted = false
    const next = this.waiting.shift()
    if (next) {
      this.holderIsBackground = false
      this.resumeWaiter(next)
      return
    }
    const bg = this.backgroundWaiting.shift()
    if (bg) {
      this.holderIsBackground = true
      this.resumeWaiter(bg)
      return
    }
    this.busy = false
    this.holderIsBackground = false
  }

  private resumeWaiter(w: Waiter): void {
    if (w.signal && w.onAbort) w.signal.removeEventListener('abort', w.onAbort)
    w.resume()
  }

  // MARK: Engine session (call only while holding the FIFO)

  private async search(startFen: string, moves: string[], options: Options, go: string, signal?: AbortSignal): Promise<string[]> {
    if (signal?.aborted) throw new EngineCancelled()
    try {
      await this.startIfNeeded()
      const commands: string[] = []
      if (this.optionsChanged) {
        commands.push(`setoption name Threads value ${this.threads}`, `setoption name Hash value ${this.hashMB}`)
      }
      for (const [key, value] of options) commands.push(`setoption name ${key} value ${value}`)
      const position = moves.length === 0 ? `position fen ${startFen}` : `position fen ${startFen} moves ${moves.join(' ')}`
      commands.push(position, 'isready')
      await this.exchange(commands, (l) => l === 'readyok', signal)
      this.optionsChanged = false
      this.lastPositionCommand = position
      this.lastSearchOptions = commands.filter((c) => c.startsWith('setoption'))

      if (signal?.aborted) throw new EngineCancelled()
      if (this.holderIsBackground && this.preempted) throw new EngineYielded()
      this.searchCount += 1
      this.lastGoCommand = go
      const output = await this.exchange([go], (l) => UCIParser.bestMove(l) !== undefined, signal)
      if (signal?.aborted) throw new EngineCancelled() // the move of a stopped search is not an answer
      return output
    } catch (error) {
      if (error instanceof EngineError) await this.restartNow()
      throw error
    }
  }

  private async startIfNeeded(): Promise<void> {
    if (this.running) return
    const generation = ++this.generation
    let channel: EngineChannel
    try {
      channel = await this.factory()
    } catch (e) {
      throw new EngineError('failed', String(e))
    }
    channel.onLine((line) => {
      if (generation === this.generation) this.route(line)
    })
    channel.onError((message) => {
      if (generation !== this.generation) return
      const c = this.collector
      this.collector = undefined
      c?.reject(new EngineError('failed', message))
    })
    this.channel = channel
    this.running = true
    this.optionsChanged = true
    this.startCount += 1
    try {
      await this.exchange(['uci'], (l) => l === 'uciok')
      await this.exchange(['isready'], (l) => l === 'readyok')
    } catch (error) {
      this.stop() // a half-started engine is quit, so the next request starts it again
      throw error
    }
  }

  private async restartNow(): Promise<void> {
    this.stop()
    try {
      await this.startIfNeeded()
    } catch {
      // the next request tries again
    }
  }

  private stop(): void {
    if (!this.running) return
    this.generation += 1
    try {
      this.channel?.send('quit')
    } catch {
      // already gone
    }
    this.channel?.terminate()
    this.channel = undefined
    this.running = false
    this.cache = undefined
    const c = this.collector
    this.collector = undefined
    c?.reject(new EngineError('notRunning'))
  }

  private route(line: string): void {
    const c = this.collector
    if (!c) return
    c.lines.push(line)
    if (c.done(line)) {
      this.collector = undefined
      c.resolve(c.lines)
    }
  }

  /**
   * Sends `commands` and resolves with the output up to and including the line matching `done`.
   * Cancellation sends `stop` and still waits for `done`.
   */
  private exchange(commands: string[], done: (line: string) => boolean, signal?: AbortSignal): Promise<string[]> {
    const channel = this.channel
    if (!channel) return Promise.reject(new EngineError('notRunning'))
    return new Promise<string[]>((resolve, reject) => {
      let visibleMs = 0
      const tick = 250
      const timer = setInterval(() => {
        // Only visible time counts: a backgrounded tab's throttled worker is not a hung engine.
        if (isVisible()) visibleMs += tick
        if (visibleMs >= this.searchTimeoutMs) {
          finish()
          if (this.collector === collector) this.collector = undefined
          reject(new EngineError('timeout'))
        }
      }, tick)
      const onAbort = () => channel.send('stop')
      const finish = () => {
        clearInterval(timer)
        signal?.removeEventListener('abort', onAbort)
      }
      const collector: Collector = {
        lines: [],
        done,
        resolve: (lines) => {
          finish()
          resolve(lines)
        },
        reject: (error) => {
          finish()
          reject(error)
        },
      }
      this.collector = collector
      signal?.addEventListener('abort', onAbort, { once: true })
      for (const command of commands) channel.send(command)
      if (signal?.aborted) channel.send('stop') // cancelled before `go` was queued
    })
  }
}

let shared: StockfishEngine | undefined

/** The app's one engine, on a Web Worker. Created on first use. */
export function getEngine(): StockfishEngine {
  shared ??= new StockfishEngine(() => workerChannel(`${import.meta.env.BASE_URL}${STOCKFISH_WORKER_PATH}`))
  return shared
}
