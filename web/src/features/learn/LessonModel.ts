// Port of App/Features/Learn/LessonModel.swift (+ LessonQuestion from TrainingFrame.swift): wraps
// `LessonPlayer`, plays scripted replies with a short delay, asks the engine for replies in
// free-play endgames, and records completion.
import type { Hold } from '../../core/analysis/AnalysisQueue'
import { PieceTracker } from '../../core/display/PieceTracker'
import type { Lesson } from '../../core/lessons/Lesson'
import { LessonPlayer } from '../../core/lessons/LessonPlayer'
import { Rules, type PieceKind, type Square } from '../../core/rules/Rules'
import { backgroundAnalysis } from '../../data/backgroundAnalysis'
import { completeLesson, recordActivity } from '../../data/training'
import { getEngine } from '../../engine/StockfishEngine'
import { t } from '../../i18n'
import type { BoardArrow } from '../../ui/board/Board'
import { marked } from '../../ui/Coach'
import { Observable } from '../../ui/observable'
import type { Answer } from '../../ui/training/TrainingFrame'

const ENGINE_ELO = 3000
const AUTO_DELAY = 450

const sq = (uci: string, at: number): Square => uci.slice(at, at + 2)

export class LessonModel extends Observable {
  player: LessonPlayer
  tracker: PieceTracker
  engineFailed = false
  engineHint: string | undefined
  thinking = false
  /** Set by a wrong scripted move; cleared by the next accepted move. */
  wrongMove = false
  private generation = 0
  private hold: Hold | undefined
  private readonly onComplete: () => void

  /** `onComplete` replaces recording the lesson as done (repertoire drills aren't Learn lessons). */
  constructor(lesson: Lesson, options: { onComplete?: () => void } = {}) {
    super()
    this.onComplete = options.onComplete ?? (() => void completeLesson(lesson.id).then(() => recordActivity()))
    this.player = new LessonPlayer(lesson)
    this.tracker = PieceTracker.fromFen(lesson.startFen)
  }

  get lesson(): Lesson {
    return this.player.lesson
  }
  get interactive(): boolean {
    return this.player.status.kind === 'userTurn'
  }
  get lastMove(): { from: Square; to: Square } | undefined {
    const m = this.player.lastMove
    return m ? { from: sq(m, 0), to: sq(m, 2) } : undefined
  }
  get squareTint(): Record<Square, `var(${string})`> {
    const move = this.player.expectedMove
    if (this.player.hintLevel < 1 || !move) return {}
    return { [sq(move, 0)]: 'var(--color-accent)' }
  }
  get arrows(): BoardArrow[] {
    const move = this.player.expectedMove
    if (this.player.hintLevel >= 2 && move) return [{ from: sq(move, 0), to: sq(move, 2), color: 'var(--color-accent)' }]
    if (this.engineHint && this.player.status.kind === 'userTurn') return [{ from: sq(this.engineHint, 0), to: sq(this.engineHint, 2), color: 'var(--color-accent)' }]
    return []
  }

  /** A correct move is on the board and its reply waits for Continue. */
  held = false

  start(): void {
    this.hold ??= backgroundAnalysis.hold()
    this.advance()
  }

  dispose(): void {
    this.generation += 1
    if (this.hold) backgroundAnalysis.release(this.hold)
    this.hold = undefined
  }

  /**
   * Plays the user's move. With `hold`, a scripted reply waits for `resume()`: in a line lesson the
   * "Correct" band and the move's note stay on the board until the user taps Continue, so they
   * see why the move was right before the line goes on.
   */
  move = (uci: string, options: { hold?: boolean } = {}): boolean => {
    const before = this.player.fen
    const outcome = this.player.submit(uci)
    if (outcome === 'illegal') return false
    if (outcome === 'wrong') {
      this.wrongMove = true
      this.changed()
      return false
    }
    this.wrongMove = false
    this.engineHint = undefined
    this.tracker = this.tracker.apply(uci, before)
    this.changed()
    if (options.hold && this.player.status.kind !== 'completed') this.held = true
    else this.advance()
    return true
  }

  /** Lets a held line go on (the reply plays). */
  resume(): void {
    if (!this.held) return
    this.held = false
    this.advance()
  }

  hint(): void {
    if (this.player.isScripted) {
      this.player.hint()
      this.changed()
    } else {
      void this.engineHintMove()
    }
  }

  restart(): void {
    this.generation += 1
    this.held = false
    this.player.restart()
    this.tracker = PieceTracker.fromFen(this.lesson.startFen)
    this.wrongMove = false
    this.engineHint = undefined
    this.engineFailed = false
    this.thinking = false
    this.changed()
    this.advance()
  }

  /** Plays whatever is due after the user's move (scripted reply or engine reply) and records completion. */
  private advance(): void {
    const gen = this.generation
    switch (this.player.status.kind) {
      case 'autoTurn':
        setTimeout(() => {
          if (gen !== this.generation) return
          const before = this.player.fen
          const move = this.player.playAuto()
          if (move) this.tracker = this.tracker.apply(move, before)
          this.changed()
          this.advance()
        }, AUTO_DELAY)
        break
      case 'opponentTurn':
        this.thinking = true
        this.changed()
        void (async () => {
          try {
            const uci = await getEngine().opponentMove(this.lesson.startFen, this.player.played, ENGINE_ELO)
            if (gen !== this.generation) return
            const before = this.player.fen
            if (this.player.applyOpponent(uci)) {
              this.tracker = this.tracker.apply(uci, before)
              this.thinking = false
              this.changed()
              this.advance()
            } else {
              this.engineFailed = true
            }
          } catch (e) {
            if (gen !== this.generation) return
            console.error('Engine reply failed', e)
            this.engineFailed = true
          } finally {
            if (gen === this.generation) {
              this.thinking = false
              this.changed()
            }
          }
        })()
        break
      case 'completed':
        this.onComplete()
        break
      default:
        break
    }
  }

  private async engineHintMove(): Promise<void> {
    if (this.player.status.kind !== 'userTurn' || this.thinking) return
    const gen = this.generation
    try {
      const result = await getEngine().analyze({ startFen: this.lesson.startFen, moves: this.player.played, depth: 16, multiPV: 1 })
      if (gen === this.generation && this.player.status.kind === 'userTurn' && result.bestMove) {
        this.engineHint = result.bestMove
        this.changed()
      }
    } catch {
      // no hint
    }
  }
}

// MARK: Lesson questions

export interface LessonQuestion {
  correct: Answer
  answers: Answer[]
  prompt: string
  /** The step's note, said once the move is played. */
  note: string
}

const GLYPH: Record<PieceKind, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' }

function answerFor(uci: string, fen: string): Answer | undefined {
  const applied = Rules.apply(uci, fen)
  const piece = Rules.piece(uci.slice(0, 2), fen)
  if (!applied || !piece) return undefined
  return { uci, san: applied.san, piece: GLYPH[piece.kind] }
}

/** The lesson's next scripted user move as a question: the right move and one or two plausible wrong ones. */
export function nextQuestion(player: LessonPlayer): LessonQuestion | undefined {
  const uci = player.expectedMove
  if (player.lesson.goal !== 'line' || player.status.kind !== 'userTurn' || !uci) return undefined
  const correct = answerFor(uci, player.fen)
  if (!correct) return undefined
  const userSteps = player.lesson.steps.filter((st) => st.side === 'user')
  const note = userSteps[player.userMovesDone]?.explanation ?? ''
  const kind = Rules.piece(uci.slice(0, 2), player.fen)?.kind
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  const others = Rules.legalMoves(player.fen)
    .filter((m) => m !== uci)
    .map((m) => answerFor(m, player.fen))
    .filter((a): a is Answer => a !== undefined)
    .sort((a, b) => cmp(a.san, b.san))
  const rank = (a: Answer): number => {
    const k = Rules.piece(a.uci.slice(0, 2), player.fen)?.kind
    if (k === kind) return 0
    switch (k) {
      case 'n':
      case 'b':
        return 1
      case 'p':
        return 2
      case 'r':
      case 'q':
        return 3
      default:
        return 9
    }
  }
  const candidates = others.filter((a) => !a.san.includes('x') && rank(a) < 9).sort((a, b) => rank(a) - rank(b) || cmp(a.san, b.san))
  const wrong: Answer[] = []
  for (const c of candidates) {
    if (wrong.length >= 2) break
    if (wrong.some((w) => w.piece === c.piece && rank(c) > 0)) continue
    wrong.push(c)
  }
  let all = [correct, ...wrong]
  const turn = [...uci].reduce((n, ch) => n + ch.charCodeAt(0), 0) % all.length
  all = [...all.slice(turn), ...all.slice(0, turn)]
  const prompt = note === '' ? t('**Which move?** Continue the line.') : t('**Which move?** %@', note)
  return { correct, answers: all, prompt: marked(prompt), note: marked(note) }
}
