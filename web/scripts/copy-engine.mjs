// Copies the Stockfish 18 lite single-threaded WASM build from the `stockfish` npm package into
// public/engine/, where the Web Worker loads it (same URL in dev and in the production build).
import { copyFileSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const bin = join(root, 'node_modules', 'stockfish', 'bin')
const out = join(root, 'public', 'engine')
mkdirSync(out, { recursive: true })
for (const f of ['stockfish-18-lite-single.js', 'stockfish-18-lite-single.wasm']) {
  const src = join(bin, f)
  const dst = join(out, f)
  try {
    if (statSync(dst).size === statSync(src).size) continue
  } catch {
    // not copied yet
  }
  copyFileSync(src, dst)
}
console.log('engine: public/engine/stockfish-18-lite-single.{js,wasm}')
