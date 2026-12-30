import { expect, test } from 'vitest'
import { gameAccuracy } from './Accuracy'

test('accuracyNoLoss', () => {
  const a = gameAccuracy([50, 50], ['w'])
  expect(a.white === 100 && a.black === 100).toBe(true)
})

test('accuracyTwentyPointDrop', () => {
  expect(gameAccuracy([60, 40], ['w']).white).toBe(40.0)
})
