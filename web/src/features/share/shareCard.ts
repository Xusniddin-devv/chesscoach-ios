// The share card: a 1080 × 1350 PNG drawn on a canvas in the app's own look. Charcoal, the
// ChessC knight and name, the mode in small type, the number in orange mono, one line, a stone
// board with the position, the coach beside it, and the site. Flat fills only.
import { Position, isLightSquare, type Color } from '../../core/rules/Rules'
import { classicPieceAsset } from '../../ui/board/BoardLook'
import { SHARE_HOST, type ShareWords } from './shareText'

export const CARD_W = 1080
export const CARD_H = 1350

export interface ShareCardSpec extends ShareWords {
  fen?: string
  orientation?: Color
}

const C = {
  bg: '#131516',
  surface: '#1d2022',
  text: '#eceeee',
  secondary: 'rgba(236,238,238,0.6)',
  accent: '#ff6a1a',
  light: '#d6d9d8',
  dark: '#7d8483',
}
const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
const MONO = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Roboto Mono", monospace'

const images = new Map<string, Promise<HTMLImageElement | undefined>>()

function image(src: string): Promise<HTMLImageElement | undefined> {
  let p = images.get(src)
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(undefined)
      img.src = src
    })
    images.set(src, p)
  }
  return p
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** Words that fit `max` px, at most `lines` lines; the last one ends in … when cut. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const words = text.split(' ')
  const out: string[] = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (ctx.measureText(next).width <= max || !line) line = next
    else {
      out.push(line)
      line = w
    }
  }
  if (line) out.push(line)
  if (out.length <= lines) return out
  const kept = out.slice(0, lines)
  let last = kept[lines - 1]
  while (last.length > 1 && ctx.measureText(`${last}…`).width > max) last = last.slice(0, -1)
  kept[lines - 1] = `${last.trimEnd()}…`
  return kept
}

async function drawBoard(ctx: CanvasRenderingContext2D, fen: string, orientation: Color, x: number, y: number, size: number): Promise<void> {
  const cell = size / 8
  ctx.save()
  roundRect(ctx, x, y, size, size, 20)
  ctx.clip()
  for (let i = 0; i < 64; i++) {
    const file = i % 8
    const row = Math.floor(i / 8)
    const square = orientation === 'w' ? `${'abcdefgh'[file]}${8 - row}` : `${'abcdefgh'[7 - file]}${row + 1}`
    ctx.fillStyle = isLightSquare(square) ? C.light : C.dark
    ctx.fillRect(x + file * cell, y + row * cell, cell + 0.5, cell + 0.5)
  }
  const pieces = Position.parse(fen)?.pieces ?? []
  const art = await Promise.all(pieces.map((p) => image(classicPieceAsset(`${p.color}${p.kind}`))))
  pieces.forEach((p, i) => {
    const img = art[i]
    if (!img) return
    const f = p.square.charCodeAt(0) - 97
    const r = Number(p.square[1]) - 1
    const col = orientation === 'w' ? f : 7 - f
    const row = orientation === 'w' ? 7 - r : r
    ctx.drawImage(img, x + col * cell, y + row * cell, cell, cell)
  })
  ctx.restore()
}

/** Draws the card on `canvas` (sized 1080 × 1350). */
export async function drawShareCard(canvas: HTMLCanvasElement, spec: ShareCardSpec): Promise<void> {
  canvas.width = CARD_W
  canvas.height = CARD_H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  const [logo, coach] = await Promise.all([image('/assets/app/icon-192.png'), image('/assets/coach/pleased.webp')])
  await document.fonts?.ready

  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, CARD_W, CARD_H)
  const m = 80

  // Brand row: the knight on its tile, the name; the mode on the right.
  if (logo) {
    ctx.save()
    roundRect(ctx, m, m, 88, 88, 22)
    ctx.clip()
    ctx.drawImage(logo, m, m, 88, 88)
    ctx.restore()
  }
  ctx.textBaseline = 'middle'
  ctx.fillStyle = C.text
  ctx.font = `700 46px ${SANS}`
  ctx.fillText('ChessC', m + 112, m + 46)
  ctx.textAlign = 'right'
  ctx.fillStyle = C.secondary
  ctx.font = `600 34px ${SANS}`
  ctx.fillText(spec.label, CARD_W - m, m + 46, 520)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'

  // The number and its line.
  ctx.fillStyle = C.accent
  let size = 236
  ctx.font = `700 ${size}px ${MONO}`
  while (ctx.measureText(spec.headline).width > CARD_W - 2 * m && size > 120) {
    size -= 8
    ctx.font = `700 ${size}px ${MONO}`
  }
  ctx.fillText(spec.headline, m - 6, 430)
  ctx.fillStyle = C.text
  ctx.font = `600 50px ${SANS}`
  const lines = wrap(ctx, spec.line, CARD_W - 2 * m, 2)
  lines.forEach((l, i) => ctx.fillText(l, m, 510 + i * 62))

  // The board on the left, the coach standing beside it.
  const boardTop = lines.length > 1 ? 640 : 600
  const board = CARD_H - boardTop - 150
  if (spec.fen) await drawBoard(ctx, spec.fen, spec.orientation ?? 'w', m, boardTop, board)
  if (coach) {
    const h = 300
    const w = (coach.width / coach.height) * h
    const right = spec.fen ? Math.max(m + board + 10, CARD_W - m - w) : CARD_W - m - w
    ctx.drawImage(coach, right, boardTop + board - h, w, h)
  }

  // The site.
  ctx.fillStyle = C.secondary
  ctx.font = `600 36px ${SANS}`
  ctx.fillText(SHARE_HOST, m, CARD_H - 72)
}

export async function renderShareCard(spec: ShareCardSpec): Promise<Blob> {
  const canvas = document.createElement('canvas')
  await drawShareCard(canvas, spec)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'))
}

export type ShareOutcome = 'shared' | 'saved' | 'cancelled' | 'failed'

/** Saves `blob` as a file download. */
function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/**
 * The card through the system share sheet (Web Share with a file) when the browser can, else
 * downloaded with the link copied.
 */
export async function shareCard(spec: ShareCardSpec, o: { text: string; url: string; filename: string }): Promise<ShareOutcome> {
  let blob: Blob
  try {
    blob = await renderShareCard(spec)
  } catch {
    return 'failed'
  }
  const file = new File([blob], o.filename, { type: 'image/png' })
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: `${o.text} ${o.url}` })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
    }
  }
  download(blob, o.filename)
  await copy(o.url)
  return 'saved'
}

/** A link through the share sheet, else copied. */
export async function shareLink(o: { title: string; text: string; url: string }): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: o.title, text: o.text, url: o.url })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
    }
  }
  return (await copy(o.url)) ? 'copied' : 'failed'
}
