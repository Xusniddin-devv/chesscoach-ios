// Port of App/Features/Play/ConfettiBurst.swift: a quiet, one-time burst of flat paper behind the
// result header on a win. One canvas; nothing with reduced motion.
import { useEffect, useRef } from 'react'
import { prefersReducedMotion } from '../../ui/observable'

const DURATION = 1.8
const DELAY = 0.45
const COLORS = ['#ff6a1a', '#d6d9d8', '#7d8483']

export function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || prefersReducedMotion()) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    canvas.width = w * dpr
    canvas.height = h * dpr
    ctx.scale(dpr, dpr)
    const rand = (a: number, b: number) => a + Math.random() * (b - a)
    const particles = Array.from({ length: 36 }, () => ({
      angle: rand(-Math.PI * 0.92, -Math.PI * 0.08),
      speed: rand(120, 300),
      spin: rand(-6, 6),
      w: rand(5, 8),
      h: rand(2.5, 4),
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
    }))
    const start = performance.now() + DELAY * 1000
    let frame = 0
    const draw = (now: number) => {
      const t = (now - start) / 1000
      ctx.clearRect(0, 0, w, h)
      if (t >= DURATION) return
      if (t >= 0) {
        const ox = w / 2
        const oy = h * 0.45
        const fade = 1 - Math.max(0, (t - DURATION * 0.45) / (DURATION * 0.55))
        ctx.globalAlpha = 0.6 * fade
        for (const p of particles) {
          ctx.save()
          ctx.translate(ox + Math.cos(p.angle) * p.speed * t, oy + Math.sin(p.angle) * p.speed * t + 260 * t * t)
          ctx.rotate(p.spin * t)
          ctx.fillStyle = p.color
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
          ctx.restore()
        }
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [])
  return <canvas ref={ref} aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
}
