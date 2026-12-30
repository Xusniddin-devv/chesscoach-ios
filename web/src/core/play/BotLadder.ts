// Port of ChessCore/Play/BotLadder.swift: the bots as a sparring ladder. Beat a bot to open the
// next one. The first three (Pip, Rookie Ron, Cadet) are always open; a stronger bot also opens
// once the player's rating is within `ratingReach` of it, so a strong player is not walled in.
import { Bot } from './Bots'

export type Rung =
  /** Beaten at least once. */
  | { kind: 'beaten'; wins: number }
  /** The first open bot not beaten yet: the one to play. */
  | { kind: 'next' }
  /** Open, not beaten, not next (a later open bot). */
  | { kind: 'open' }
  /** Closed until `requires` is beaten. */
  | { kind: 'locked'; requires: Bot }

export class BotLadder {
  static readonly alwaysOpen = 3
  static readonly ratingReach = 100
  /** A bot this far below the player's rating teaches nothing: it is never the one to play while a closer bot is open. */
  static readonly tooEasy = 400

  readonly bots: readonly Bot[]
  readonly rungs: readonly Rung[]

  /**
   * @param wins wins per bot id, from the saved games.
   * @param rating the player's rating estimate, if there is one.
   */
  constructor(wins: Readonly<Record<string, number>>, rating?: number, bots: readonly Bot[] = Bot.all) {
    this.bots = bots
    const winsOf = (id: string) => wins[id] ?? 0
    const open = bots.map((bot, index) => {
      const previousBeaten = index > 0 && winsOf(bots[index - 1].id) > 0
      const inReach = rating !== undefined && rating + BotLadder.ratingReach >= bot.elo
      const beaten = winsOf(bot.id) > 0
      return index < BotLadder.alwaysOpen || previousBeaten || inReach || beaten
    })
    const nextIndex = BotLadder.nextIndex(bots, open, winsOf, rating)
    this.rungs = bots.map((bot, index): Rung => {
      const count = winsOf(bot.id)
      if (count > 0) return { kind: 'beaten', wins: count }
      if (index === nextIndex) return { kind: 'next' }
      if (open[index]) return { kind: 'open' }
      return { kind: 'locked', requires: bots[index - 1] }
    })
  }

  /**
   * The bot to play: the first open, unbeaten one, skipping bots `tooEasy` below the rating. A
   * player above every bot's reach gets the strongest bot (undefined once it is beaten, so `next`
   * stays on it).
   */
  private static nextIndex(bots: readonly Bot[], open: boolean[], winsOf: (id: string) => number, rating?: number): number | undefined {
    const candidates = bots.map((_, i) => i).filter((i) => open[i] && winsOf(bots[i].id) === 0)
    if (rating === undefined) return candidates[0]
    const fit = candidates.find((i) => bots[i].elo + BotLadder.tooEasy >= rating)
    if (fit !== undefined) return fit
    if (bots.length === 0) return undefined
    const strongest = bots.length - 1
    if (rating > bots[strongest].elo) return candidates.includes(strongest) ? strongest : undefined
    return candidates[candidates.length - 1]
  }

  rung(bot: Bot): Rung | undefined {
    const index = this.bots.findIndex((b) => b.id === bot.id)
    return index < 0 ? undefined : this.rungs[index]
  }

  isOpen(bot: Bot): boolean {
    const rung = this.rung(bot)
    return rung !== undefined && rung.kind !== 'locked'
  }

  /** The bot to play next: the first open, unbeaten one; the strongest when all are beaten. */
  get next(): Bot | undefined {
    const index = this.rungs.findIndex((r) => r.kind === 'next')
    return index >= 0 ? this.bots[index] : this.bots[this.bots.length - 1]
  }
}
