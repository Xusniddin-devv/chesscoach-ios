// Small helpers that keep Swift's numeric semantics in the TypeScript port.

/** Swift `Double.rounded()`: half away from zero (JS Math.round rounds -2.5 to -2). */
export function roundHalfAway(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x)
}

/** Swift `Int(x)` for a Double: truncation toward zero. */
export function int(x: number): number {
  return Math.trunc(x)
}

/** Swift integer division `a / b` (truncates toward zero). */
export function idiv(a: number, b: number): number {
  return Math.trunc(a / b)
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(Math.max(x, lo), hi)
}

/** Swift `x.rounded(.down)` / `floor`, `x.rounded(.up)` exist as Math.floor / Math.ceil. */

/** Rounds to `places` decimals with Swift's `(x * 10^p).rounded() / 10^p`. */
export function roundTo(x: number, places: number): number {
  const f = 10 ** places
  return roundHalfAway(x * f) / f
}

/** Swift `String(format: "%.1f", x)`: printf rounding (half to even on the binary value). */
export function fixed(x: number, places: number): string {
  return x.toFixed(places)
}

/** Deterministic string hash used where Swift used a stable hash (FNV-1a 32 bit). */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}
