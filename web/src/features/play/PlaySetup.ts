// What the bot picker hands to the Play screen (router state). `color` may be random; it is
// resolved each time a game starts.
import { Bot } from '../../core/play/Bots'
import type { PlayMode } from '../../core/persistence/GameSnapshot'
import type { Color } from '../../core/rules/Rules'

export type ColorChoice = 'white' | 'black' | 'random'

export interface PlaySetup {
  botId: string
  mode: PlayMode
  color: ColorChoice
}

export function resolveColor(c: ColorChoice): Color {
  if (c === 'white') return 'w'
  if (c === 'black') return 'b'
  return Math.random() < 0.5 ? 'w' : 'b'
}

export function isPlaySetup(x: unknown): x is PlaySetup {
  if (!x || typeof x !== 'object') return false
  const o = x as Record<string, unknown>
  return typeof o.botId === 'string' && Bot.all.some((b) => b.id === o.botId) && (o.mode === 'training' || o.mode === 'silent') && (o.color === 'white' || o.color === 'black' || o.color === 'random')
}
