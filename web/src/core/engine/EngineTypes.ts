// Port of ChessCore/Engine/EngineTypes.swift.

/** UCI score from the side to move's view. */
export interface Score {
  cp?: number
  mate?: number
}

export interface PVLine {
  multipv: number
  depth: number
  score: Score
  pv: string[]
}

export interface AnalysisResult {
  /** UCI best move; empty string when there is none. */
  bestMove: string
  lines: PVLine[]
}

export interface AnalysisRequest {
  startFen: string
  moves: string[]
  depth: number
  multiPV: number
  /** Node-limited search (`go nodes N`) instead of `go depth`: the quick onboarding pass. */
  nodes?: number
}

export function cacheKey(request: AnalysisRequest): string {
  const limit = request.nodes !== undefined ? `n${request.nodes}` : `${request.depth}`
  return `${limit}|${request.startFen}|${request.moves.join(' ')}`
}

/** Thrown by `analyzeInBackground` when a foreground request took the engine over mid-search. */
export class EngineYielded extends Error {
  constructor() {
    super('EngineYielded')
    this.name = 'EngineYielded'
  }
}

/** Thrown when a request is cancelled (AbortSignal) before or during its search. */
export class EngineCancelled extends Error {
  constructor() {
    super('EngineCancelled')
    this.name = 'EngineCancelled'
  }
}

export interface ChessEngine {
  analyze(request: AnalysisRequest, signal?: AbortSignal): Promise<AnalysisResult>
  /** Returns a UCI move, or "" when there is none. */
  opponentMove(startFen: string, moves: string[], elo: number, signal?: AbortSignal): Promise<string>
  /**
   * Low-priority analysis for the background queue. An engine that can preempt stops this
   * search as soon as a foreground request arrives and throws `EngineYielded`; engines without
   * preemption may simply call `analyze`.
   */
  analyzeInBackground(request: AnalysisRequest, signal?: AbortSignal): Promise<AnalysisResult>
}
