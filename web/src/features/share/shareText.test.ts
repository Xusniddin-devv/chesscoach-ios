import { afterEach, describe, expect, test } from 'vitest'
import { _setTableForTests } from '../../i18n'
import { ShareText, SHARE_HOST } from './shareText'

afterEach(() => _setTableForTests('en', {}))

describe('share card words', () => {
  test('review', () => {
    expect(ShareText.review(84.4, 'Rookie Ron')).toEqual({ headline: '84%', line: 'accuracy vs Rookie Ron', label: 'Game review' })
    expect(ShareText.review(84.5, 'Pip').headline).toBe('85%')
  })

  test('guess', () => {
    expect(ShareText.guess(7, 10, 'Gukesh')).toEqual({ headline: '7/10', line: "of Gukesh's moves guessed", label: 'Guess the move' })
  })

  test('rushSingularAndPlural', () => {
    expect(ShareText.rush(23)).toEqual({ headline: '23', line: 'puzzles in 3 minutes', label: 'Puzzle Rush' })
    expect(ShareText.rush(1).line).toBe('puzzle in 3 minutes')
  })

  test('challengeFromTheSharersSide', () => {
    expect(ShareText.challenge(25, 23, 'Aziz', true)).toEqual({ headline: '25–23', line: 'beat Aziz', label: 'Puzzle Rush' })
    expect(ShareText.challenge(3, 5, 'Aziz', false)).toMatchObject({ line: 'lost to Aziz', label: 'Puzzle challenge' })
    expect(ShareText.challenge(4, 4, undefined, true).line).toBe('tied with a friend')
  })

  test('setAndMessage', () => {
    const w = ShareText.set(7, 10, 'Fork')
    expect(w).toEqual({ headline: '7/10', line: 'solved first try', label: 'Fork' })
    expect(ShareText.message(w)).toBe('7/10 solved first try')
    expect(SHARE_HOST).toBe('chessc.kalandarov.uz')
  })

  test('translatedWithLocalDigits', () => {
    _setTableForTests('ru', { 'accuracy vs %@': 'точность против %@' })
    expect(ShareText.review(84, 'Пип')).toMatchObject({ headline: '84%', line: 'точность против Пип' })
  })
})
