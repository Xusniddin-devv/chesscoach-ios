// Port of ChessCore/Play/Bots.swift.
import { t } from '../../i18n'

/** A named sparring partner with a fixed strength. */
export interface Bot {
  readonly id: string
  readonly name: string
  readonly elo: number
  /** Localized on read, so it follows the current language. */
  readonly blurb: string
  readonly avatarAsset: string
}

function bot(id: string, name: string, elo: number, blurbKey: string): Bot {
  return {
    id,
    name,
    elo,
    get blurb() {
      return t(blurbKey)
    },
    get avatarAsset() {
      return `Bots/${id}`
    },
  }
}

export const Bot = {
  all: [
    bot('pip', 'Pip', 600, 'Just learning - will hang pieces right alongside you.'),
    bot('ron', 'Rookie Ron', 800, 'Knows the rules but misses most tactics.'),
    bot('cadet', 'Cadet', 1000, 'Solid basics. Punishes obvious blunders.'),
    bot('blaze', 'Blaze', 1300, 'Aggressive attacker - keep your king safe.'),
    bot('wall', 'The Wall', 1600, 'Patient and defensive. Hard to break down.'),
    bot('maestro', 'Maestro', 1900, 'Strong positional understanding.'),
    bot('vera', 'Vera', 2100, 'Sharp, precise, and quick to pounce.'),
    bot('apex', 'Apex', 2300, 'Full strength. Good luck.'),
  ] as readonly Bot[],
}
