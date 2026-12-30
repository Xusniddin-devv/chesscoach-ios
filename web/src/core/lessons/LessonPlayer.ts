// Port of ChessCore/Lessons/LessonPlayer.swift.
import { t } from '../../i18n'
import { Rules, type AppliedMove, type Color } from '../rules/Rules'
import type { Lesson } from './Lesson'

export type LessonStatus =
  | { kind: 'userTurn' }
  /** A scripted move of the other side is due: call `playAuto()`. */
  | { kind: 'autoTurn' }
  /** Free play: the engine's reply is due; pass it to `applyOpponent()`. */
  | { kind: 'opponentTurn' }
  | { kind: 'completed' }
  /** Free play ended without reaching the goal. */
  | { kind: 'failed'; reason: string }

export type LessonOutcome = 'illegal' | 'wrong' | 'accepted'

/**
 * State machine for playing one lesson.
 *
 * Scripted lessons (`line`, `mate`) check each user move against the script: a wrong move is
 * not played, it raises the hint level instead (1: the piece to move, 2: the whole move).
 * Free-play endgames (`win`, `draw`) accept any legal move and ask the caller for the engine's
 * reply via `opponentTurn`.
 */
export class LessonPlayer {
  readonly lesson: Lesson
  fen!: string
  status!: LessonStatus
  stepIndex = 0
  played: string[] = []
  lastMove: string | undefined
  /** 0 none, 1 show the piece to move, 2 show the move. Resets after every correct move. */
  hintLevel = 0
  /** The text for the explanation card: the summary first, then each move's note. */
  explanation!: string

  constructor(lesson: Lesson) {
    this.lesson = lesson
    this.reset()
  }

  private reset(): void {
    this.fen = this.lesson.startFen
    this.explanation = this.lesson.summary
    this.status = { kind: 'userTurn' }
    this.stepIndex = 0
    this.played = []
    this.lastMove = undefined
    this.hintLevel = 0
    this.settleTurn()
  }

  get isScripted(): boolean {
    return this.lesson.goal === 'line' || this.lesson.goal === 'mate'
  }

  /** The user's next scripted move, if any. */
  get expectedMove(): string | undefined {
    if (!this.isScripted || this.status.kind !== 'userTurn') return undefined
    return this.lesson.steps[this.stepIndex]?.uci
  }

  /** User moves made so far and in total (scripted lessons), for a progress readout. */
  get userMovesDone(): number {
    return this.lesson.steps.slice(0, this.stepIndex).filter((s) => s.side === 'user').length
  }

  get userMovesTotal(): number {
    return this.lesson.steps.filter((s) => s.side === 'user').length
  }

  submit(uci: string): LessonOutcome {
    if (this.status.kind !== 'userTurn') return 'illegal'
    const applied = Rules.apply(uci, this.fen)
    if (!applied) return 'illegal'
    if (this.isScripted) {
      const step = this.lesson.steps[this.stepIndex]
      if (!step) return 'illegal'
      const mates = this.lesson.goal === 'mate' && Rules.isCheckmate(applied.fenAfter)
      if (!(uci === step.uci || mates)) {
        this.hintLevel = Math.min(this.hintLevel + 1, 2)
        return 'wrong'
      }
      this.play(uci, applied)
      this.stepIndex += 1
      this.hintLevel = 0
      if (step.explanation.length > 0) this.explanation = step.explanation
      if (mates) this.stepIndex = this.lesson.steps.length
      this.settleTurn()
    } else {
      this.play(uci, applied)
      this.settleFreePlay(true)
    }
    return 'accepted'
  }

  /** Plays the scripted reply; returns it. */
  playAuto(): string | undefined {
    if (this.status.kind !== 'autoTurn') return undefined
    const step = this.lesson.steps[this.stepIndex]
    if (!step) return undefined
    const applied = Rules.apply(step.uci, this.fen)
    if (!applied) return undefined
    this.play(step.uci, applied)
    this.stepIndex += 1
    this.settleTurn()
    return step.uci
  }

  /** Applies the engine's reply in free play. Returns false if it is not legal here. */
  applyOpponent(uci: string): boolean {
    if (this.status.kind !== 'opponentTurn') return false
    const applied = Rules.apply(uci, this.fen)
    if (!applied) return false
    this.play(uci, applied)
    this.settleFreePlay(false)
    return true
  }

  /** Raises the hint by one level (toolbar hint in scripted lessons). */
  hint(): void {
    if (!this.isScripted || this.status.kind !== 'userTurn') return
    this.hintLevel = Math.min(this.hintLevel + 1, 2)
  }

  restart(): void {
    this.reset()
  }

  private play(uci: string, applied: AppliedMove): void {
    this.fen = applied.fenAfter
    this.played.push(uci)
    this.lastMove = uci
  }

  private settleTurn(): void {
    if (!this.isScripted) {
      this.status = this.sideToMove === this.lesson.userColor ? { kind: 'userTurn' } : { kind: 'opponentTurn' }
      return
    }
    const step = this.lesson.steps[this.stepIndex]
    if (!step) {
      this.status = { kind: 'completed' }
      return
    }
    this.status = step.side === 'user' ? { kind: 'userTurn' } : { kind: 'autoTurn' }
  }

  private settleFreePlay(userJustMoved: boolean): void {
    const state = Rules.state(this.fen, this.played, this.lesson.startFen)
    switch (state.kind) {
      case 'checkmate':
        this.status =
          state.winner === this.lesson.userColor && this.lesson.goal === 'win'
            ? { kind: 'completed' }
            : {
                kind: 'failed',
                reason: state.winner === this.lesson.userColor ? t('Checkmate, but this one is a draw to hold.') : t('Checkmated.'),
              }
        break
      case 'stalemate':
      case 'insufficientMaterial':
      case 'threefold':
      case 'fiftyMove':
        this.status = this.lesson.goal === 'draw' ? { kind: 'completed' } : { kind: 'failed', reason: this.drawReason }
        break
      case 'active':
      case 'check':
        this.status = userJustMoved ? { kind: 'opponentTurn' } : { kind: 'userTurn' }
        break
    }
  }

  private get drawReason(): string {
    switch (Rules.state(this.fen, this.played, this.lesson.startFen).kind) {
      case 'stalemate':
        return t('Stalemate: the game is drawn.')
      case 'insufficientMaterial':
        return t('Not enough material left to mate.')
      case 'threefold':
        return t('Draw by repetition.')
      case 'fiftyMove':
        return t('Draw by the fifty-move rule.')
      default:
        return t('The game is drawn.')
    }
  }

  private get sideToMove(): Color {
    return this.fen.split(' ')[1] === 'b' ? 'b' : 'w'
  }
}
