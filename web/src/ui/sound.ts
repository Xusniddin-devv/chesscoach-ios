// Port of App/Services/Sound.swift: game sounds synthesised on first use (no audio files,
// nothing to license) with Web Audio: a soft wooden "thock" for a move, a double knock for a
// capture, two quick thocks for castling, a two-tone ping for check, a rising major triad for a
// win and a falling minor third for a loss. Honours `pref.sound`.
import { readPref } from '../data/prefsStore'

export type SoundEffect = 'move' | 'capture' | 'castle' | 'check' | 'win' | 'lose'

const SAMPLE_RATE = 44_100

interface Partial {
  at: number
  freq: number
  amp: number
  /** Seconds to 1/e. */
  decay: number
}
interface Knock {
  at: number
  amp: number
}

function thock(at: number, pitch = 1, amp = 1): [Partial[], Knock[]] {
  return [
    [
      { at, freq: 170 * pitch, amp: 0.55 * amp, decay: 0.03 },
      { at, freq: 410 * pitch, amp: 0.22 * amp, decay: 0.018 },
      { at, freq: 980 * pitch, amp: 0.06 * amp, decay: 0.008 },
    ],
    [{ at, amp: 0.35 * amp }],
  ]
}

function note(freq: number, at: number, amp = 0.28, decay = 0.22): Partial[] {
  return [
    { at, freq, amp, decay },
    { at, freq: freq * 2, amp: amp * 0.18, decay: decay * 0.6 },
  ]
}

function recipe(effect: SoundEffect): { length: number; partials: Partial[]; knocks: Knock[] } {
  switch (effect) {
    case 'move': {
      const a = thock(0)
      return { length: 0.16, partials: a[0], knocks: a[1] }
    }
    case 'capture': {
      const a = thock(0, 0.92)
      const b = thock(0.045, 1.25, 0.8)
      return { length: 0.22, partials: [...a[0], ...b[0]], knocks: [...a[1], ...b[1]] }
    }
    case 'castle': {
      const a = thock(0)
      const b = thock(0.09, 1.06, 0.85)
      return { length: 0.26, partials: [...a[0], ...b[0]], knocks: [...a[1], ...b[1]] }
    }
    case 'check': {
      const a = thock(0)
      return { length: 0.42, partials: [...a[0], ...note(1046.5, 0.03, 0.12, 0.12), ...note(1318.5, 0.11, 0.1, 0.14)], knocks: a[1] }
    }
    case 'win':
      return { length: 0.9, partials: [...note(523.25, 0), ...note(659.25, 0.11), ...note(783.99, 0.22, 0.28, 0.32)], knocks: [] }
    case 'lose':
      return { length: 0.9, partials: [...note(392.0, 0, 0.22, 0.25), ...note(311.13, 0.18, 0.22, 0.35)], knocks: [] }
  }
}

function render(effect: SoundEffect): Float32Array {
  const r = recipe(effect)
  const frames = Math.floor(r.length * SAMPLE_RATE)
  const out = new Float32Array(frames)
  let low = 0
  const attack = 0.003
  const release = 0.02
  for (let i = 0; i < frames; i++) {
    const t = i / SAMPLE_RATE
    let s = 0
    for (const p of r.partials) {
      if (t < p.at) continue
      const dt = t - p.at
      const env = Math.min(1, dt / attack) * Math.exp(-dt / p.decay)
      s += p.amp * env * Math.sin(2 * Math.PI * p.freq * dt)
    }
    const noise = Math.random() * 2 - 1
    low += 0.18 * (noise - low) // one-pole low-pass
    for (const k of r.knocks) {
      if (t < k.at) continue
      s += k.amp * low * Math.exp(-(t - k.at) / 0.006)
    }
    const tail = Math.min(1, (r.length - t) / release)
    out[i] = Math.max(-1, Math.min(1, s * tail))
  }
  return out
}

let context: AudioContext | undefined
const buffers = new Map<SoundEffect, AudioBuffer>()

function audio(): AudioContext | undefined {
  if (context) return context
  const Ctor = globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return undefined
  try {
    context = new Ctor()
  } catch {
    return undefined
  }
  return context
}

export function playSound(effect: SoundEffect): void {
  if (!readPref('pref.sound')) return
  const ctx = audio()
  if (!ctx) return
  if (ctx.state === 'suspended') void ctx.resume()
  let buffer = buffers.get(effect)
  if (!buffer) {
    const data = render(effect)
    buffer = ctx.createBuffer(1, data.length, SAMPLE_RATE)
    buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0)
    buffers.set(effect, buffer)
  }
  const source = ctx.createBufferSource()
  const gain = ctx.createGain()
  gain.gain.value = 0.8
  source.buffer = buffer
  source.connect(gain).connect(ctx.destination)
  source.start()
}

/** The sound for a move given its SAN ("Nxe5+", "O-O"). */
export function soundForSan(san: string): SoundEffect {
  if (san.includes('+') || san.includes('#')) return 'check'
  if (san.startsWith('O-O')) return 'castle'
  if (san.includes('x')) return 'capture'
  return 'move'
}
