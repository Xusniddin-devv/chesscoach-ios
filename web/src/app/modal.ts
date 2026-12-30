// Desktop modals over the current screen (React Router's background-location pattern): the
// paywall opened from a Pro feature keeps the screen it came from under a dimmed backdrop, so
// closing it returns to the very same state (a game in progress stays live). Phones push the
// paywall as its own screen, as before.
import type { Location } from 'react-router'

export interface ModalState {
  background: Location
}

/** The screen under a desktop modal, when the location carries one. */
export function modalBackground(state: unknown): Location | undefined {
  if (typeof state !== 'object' || state === null || !('background' in state)) return undefined
  const bg = (state as { background: unknown }).background
  return typeof bg === 'object' && bg !== null && 'pathname' in bg ? (bg as Location) : undefined
}
