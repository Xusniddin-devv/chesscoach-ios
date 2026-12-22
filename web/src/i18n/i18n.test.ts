import { afterEach, describe, expect, test } from 'vitest'
import { _setTableForTests, format, t } from '.'

afterEach(() => _setTableForTests('en', {}))

describe('i18n', () => {
  test('englishFallbackFillsPlaceholders', () => {
    expect(t('%@ goes after the bishop on [%@].', 'Nf3', 'c4')).toBe('Nf3 goes after the bishop on [c4].')
    expect(t('%@ - in %lld of your last %lld games.', 'Hanging pieces', 3, 10)).toBe('Hanging pieces - in 3 of your last 10 games.')
  })

  test('positionalArgumentsReorder', () => {
    _setTableForTests('uz', { '%@ - in %lld of your last %lld games.': '%1$@ - oxirgi %3$lld ta oʻyiningdan %2$lld tasida.' })
    expect(t('%@ - in %lld of your last %lld games.', 'X', 3, 10)).toBe('X - oxirgi 10 ta oʻyiningdan 3 tasida.')
  })

  test('pluralFormsFollowTheLanguage', () => {
    _setTableForTests('ru', {
      '%lld day streak': { one: '%lld день подряд', few: '%lld дня подряд', many: '%lld дней подряд', other: '%lld дня подряд' },
    })
    expect(t('%lld day streak', 1)).toBe('1 день подряд')
    expect(t('%lld day streak', 3)).toBe('3 дня подряд')
    expect(t('%lld day streak', 5)).toBe('5 дней подряд')
    _setTableForTests('en', { '%lld days free': { one: '%lld day free', other: '%lld days free' } })
    expect(t('%lld days free', 1)).toBe('1 day free')
    expect(t('%lld days free', 3)).toBe('3 days free')
  })

  test('formatHandlesPercentAndMissingArgs', () => {
    expect(format('100%% sure, %@', ['yes'])).toBe('100% sure, yes')
    expect(format('%@ and %@', ['a'])).toBe('a and ')
  })
})
