import { expect, test } from 'vitest'
import { EvalBarLayout } from './EvalBarLayout'

test('evalBarLightIsAlwaysWhite', () => {
  expect(EvalBarLayout.whiteAnchoredAtBottom('w')).toBe(true)
  expect(EvalBarLayout.whiteAnchoredAtBottom('b')).toBe(false)
  expect(Math.abs(EvalBarLayout.whiteFraction(-500) - 0.137) < 0.001).toBe(true)
})
