// Bundled ChessCore resources. lessons.json is small and ships in the main bundle;
// puzzles.json (~870 KB) and openings.json (~670 KB) load lazily as their own chunks.
import lessonsJson from './data/lessons.json'

export const lessonsData: unknown = lessonsJson

let puzzles: Promise<unknown> | undefined
let openings: Promise<unknown> | undefined

export function loadPuzzlesData(): Promise<unknown> {
  puzzles ??= import('./data/puzzles.json').then((m) => m.default as unknown)
  return puzzles
}

export function loadOpeningsData(): Promise<unknown> {
  openings ??= import('./data/openings.json').then((m) => m.default as unknown)
  return openings
}
