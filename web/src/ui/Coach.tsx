// Port of App/DesignSystem/Components/CoachBubble.swift: the coach character (cream knight with
// round glasses and an orange scarf) in four poses, the speech bubble, and chip-aware text:
// `[e4]` / `[Nf3+]` become board-coloured chips, `**bold**` is bold.
import { Fragment, type ReactNode } from 'react'
import type { MoveClass } from '../core/analysis/MoveClass'
import s from './Coach.module.css'

export type CoachPose = 'neutral' | 'pleased' | 'thinking' | 'concerned'

/** The coach's face for a graded move: pleased at the good ones, concerned at mistakes. */
export function poseFor(c: MoveClass): CoachPose {
  switch (c) {
    case 'brilliant':
    case 'great':
    case 'best':
    case 'excellent':
      return 'pleased'
    case 'mistake':
    case 'miss':
    case 'blunder':
      return 'concerned'
    case 'inaccuracy':
      return 'thinking'
    default:
      return 'neutral'
  }
}

export function CoachAvatar({ pose = 'neutral', size = 72, className }: { pose?: CoachPose; size?: number; className?: string }) {
  return <img className={`${s.avatar} ${className ?? ''}`} src={`/assets/coach/${pose}.webp`} alt="" width={size} height={size} draggable={false} />
}

// MARK: Text

export type Segment = { kind: 'words'; text: string } | { kind: 'square'; text: string }

const CHIP = /\[((?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?)\]/g

/** Splits coach text into words and chips (`[e4]`, `[Nf5+]`, `[exd5]`, `[O-O]`). */
export function segments(text: string): Segment[] {
  const out: Segment[] = []
  let last = 0
  for (const m of text.matchAll(CHIP)) {
    const at = m.index ?? 0
    if (at > last) out.push({ kind: 'words', text: text.slice(last, at) })
    out.push({ kind: 'square', text: m[1] })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ kind: 'words', text: text.slice(last) })
  return out
}

function escapeRegExp(x: string): string {
  return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Marks up engine-written prose for `CoachText` (`CoachText.marked`): bare square names
 * ("on g5") become chips, and `san` (the move being talked about) is set in bold. Square names
 * inside a move ("Nf3") and text already marked are left alone.
 */
export function marked(plain: string, san?: string): string {
  let text = plain
  if (san && !text.includes('**')) text = text.replace(new RegExp(escapeRegExp(san), 'g'), `**${san}**`)
  return text.replace(/(?<![A-Za-z0-9[*])([a-h][1-8])(?![A-Za-z0-9\]*])/g, '[$1]')
}

/** The text without chip brackets or bold marks (accessibility). */
export function plain(text: string): string {
  return segments(text)
    .map((seg) => (seg.kind === 'words' ? seg.text.replaceAll('**', '') : seg.text))
    .join('')
}

/** A move's destination square colour, a square's own colour. */
function chipIsLight(token: string): boolean {
  const squares = token.match(/[a-h][1-8]/g)
  const sq = squares?.[squares.length - 1]
  if (!sq) return true
  return (sq.charCodeAt(0) - 97 + Number(sq[1])) % 2 === 0
}

function bold(text: string, key: string): ReactNode[] {
  return text.split('**').map((part, i) => (i % 2 === 1 ? <b key={`${key}-${i}`}>{part}</b> : <Fragment key={`${key}-${i}`}>{part}</Fragment>))
}

/** Text with inline square chips and **bold**. */
export function CoachText({ text, className }: { text: string; className?: string }) {
  // Bold can span chips ("**Nf3** on [f3]" never does, but be safe): track the state across segments.
  let inBold = false
  const nodes: ReactNode[] = []
  const segs = segments(text)
  segs.forEach((seg, i) => {
    if (seg.kind === 'square') {
      const chip = (
        <span key={i} className={`${s.chip} ${chipIsLight(seg.text) ? s.chipLight : s.chipDark}`}>
          {seg.text}
        </span>
      )
      // Punctuation right after a chip stays on its line ("[e6]." never wraps before the dot).
      const next = segs[i + 1]
      const tail = next?.kind === 'words' ? (next.text.match(/^[.,;:!?)»”]+/)?.[0] ?? '') : ''
      if (tail && next) {
        next.text = next.text.slice(tail.length)
        nodes.push(
          <span key={`${i}-nb`} style={{ whiteSpace: 'nowrap' }}>
            {chip}
            {tail}
          </span>,
        )
      } else {
        nodes.push(chip)
      }
      return
    }
    const words = (inBold ? '**' : '') + seg.text
    const parts = bold(words, String(i))
    nodes.push(...parts)
    const marks = (seg.text.match(/\*\*/g) ?? []).length
    if (marks % 2 === 1) inBold = !inBold
  })
  return <span className={`${s.text} ${className ?? ''}`}>{nodes}</span>
}

/** The coach speaking: figure on the left, a flat `surface` bubble whose tail points at its head. */
export function CoachBubble({
  pose = 'neutral',
  text,
  avatarSize = 72,
  fill = 'var(--color-surface)',
}: {
  pose?: CoachPose
  text: string
  avatarSize?: number
  fill?: string
}) {
  return (
    <div className={s.bubbleRow} style={{ gap: 0 }}>
      <CoachAvatar pose={pose} size={avatarSize} />
      <div className={s.bubble} key={text} style={{ background: fill, marginLeft: -avatarSize * 0.2, marginBottom: avatarSize * 0.5, ['--fill' as string]: fill }}>
        <CoachText text={text} />
      </div>
    </div>
  )
}
