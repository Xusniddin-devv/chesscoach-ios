// The weekly email in every language, the strings behind it and the summary check.
import { describe, expect, test } from 'vitest'
import { renderWeeklyEmail, statRows } from './email.js'
import { EMAIL_STRINGS, tr } from './email-strings.js'
import { LANGS, validateSummary, type WeeklySummary } from './summary.js'

const week = (extra: Partial<WeeklySummary> = {}): WeeklySummary => ({
  v: 1, games: 5, wins: 3, losses: 1, draws: 1, accuracy: 78, theme: 'hanging-piece', puzzles: 12,
  rushBest: 18, rating: 1240, ratingChange: 35, streak: 4, line: 'Sicilian Defense', lang: 'en', ...extra,
})
const urls = { appUrl: 'https://chessc.kalandarov.uz/', unsubscribeUrl: 'https://chessc.kalandarov.uz/api/email/unsubscribe?t=abc' }

describe('strings', () => {
  test('every email string has all four translations', () => {
    for (const [key, entry] of Object.entries(EMAIL_STRINGS)) {
      for (const lang of ['uz', 'ru', 'es', 'hi'] as const) expect(entry[lang], `${key} [${lang}]`).toBeTruthy()
    }
  })
  test('plurals pick their form from the number', () => {
    expect(tr('en', '%lld wins', 1)).toBe('1 win')
    expect(tr('en', '%lld wins', 2)).toBe('2 wins')
    expect(tr('ru', '%lld losses', 1)).toBe('1 поражение')
    expect(tr('ru', '%lld losses', 3)).toBe('3 поражения')
    expect(tr('ru', '%lld losses', 5)).toBe('5 поражений')
    expect(tr('es', 'Your week: %lld games', 1)).toBe('Tu semana: 1 partida')
    expect(tr('xx', 'Games')).toBe('Games')
  })
})

describe('renderWeeklyEmail', () => {
  test('English: the numbers, the habit to work on, the line to fix, one link back, unsubscribe', () => {
    const mail = renderWeeklyEmail({ summary: week(), ...urls })
    expect(mail.subject).toBe('Your week: 5 games')
    expect(statRows(week(), 'en')).toEqual([
      { label: 'Games', value: '5', detail: '3\u00a0wins · 1\u00a0loss · 1\u00a0draw' },
      { label: 'Average accuracy', value: '78%' },
      { label: 'Your rating', value: '1240', detail: '+35 this week' },
      { label: 'Puzzles solved', value: '12' },
      { label: 'Puzzle Rush', value: '18', detail: 'Best' },
      { label: 'Day streak', value: '4' },
    ])
    for (const part of [mail.html, mail.text]) {
      expect(part).toContain("Here's your week.".replace("'", part === mail.html ? '&#39;' : "'"))
      expect(part).toContain('Leaving pieces undefended')
      expect(part).toContain('Before you let go of a piece, check that it is protected on its new square.')
      expect(part).toContain('Sicilian Defense')
      expect(part).toContain(urls.unsubscribeUrl)
    }
    expect(mail.text).toContain('Train now: https://chessc.kalandarov.uz/')
    // One call to action and the footer's own two links; no images, no tracking.
    expect(mail.html.match(/<a /g)).toHaveLength(3)
    expect(mail.html).not.toMatch(/<img|<script|utm_/i)
    expect(mail.html).toContain('<html lang="en">')
  })

  test.each(LANGS)('%s: subject, heading and labels in the language', (lang) => {
    const mail = renderWeeklyEmail({ summary: week({ lang }), ...urls })
    expect(mail.lang).toBe(lang)
    expect(mail.html).toContain(`<html lang="${lang}">`)
    expect(mail.subject).toBe(tr(lang, 'Your week: %lld games', 5))
    expect(mail.text).toContain(tr(lang, 'Work on this'))
    expect(mail.text).toContain(tr(lang, 'Leaving pieces undefended'))
    expect(mail.text).toContain(tr(lang, 'Unsubscribe'))
    if (lang !== 'en') {
      expect(mail.subject).not.toBe('Your week: 5 games')
      expect(mail.text).not.toContain('Work on this')
    }
  })

  test('Uzbek reads as the app does', () => {
    const mail = renderWeeklyEmail({ summary: week({ lang: 'uz' }), ...urls })
    expect(mail.subject).toBe('Haftang: 5 ta oʻyin')
    expect(mail.text).toContain('Mana haftang.')
    expect(mail.text.replace(/\u00a0/g, ' ')).toContain('Oʻyinlar: 5 (3 gʻalaba · 1 magʻlubiyat · 1 durang)')
    expect(mail.text).toContain('Reytinging: 1240 (bu hafta +35)')
  })

  test('a quiet week says so and leaves out what is empty', () => {
    const quiet = week({ games: 0, wins: 0, losses: 0, draws: 0, accuracy: null, theme: null, puzzles: 0, rushBest: null, ratingChange: 0, line: null, streak: 0 })
    const mail = renderWeeklyEmail({ summary: quiet, ...urls })
    expect(mail.subject).toBe('Your week in chess')
    expect(mail.text).toContain('A quiet week.')
    expect(statRows(quiet, 'en')).toEqual([{ label: 'Your rating', value: '1240' }])
    expect(mail.html).not.toContain('Work on this')
    expect(mail.html).not.toContain('Line to fix')
  })

  test('a rating drop shows a minus; the line name is escaped', () => {
    const mail = renderWeeklyEmail({ summary: week({ ratingChange: -12, line: '<b>Evil</b> & "Gambit"' }), ...urls })
    expect(mail.text).toContain('−12 this week')
    expect(mail.html).toContain('&lt;b&gt;Evil&lt;/b&gt; &amp; &quot;Gambit&quot;')
    expect(mail.html).not.toContain('<b>Evil')
  })
})

describe('validateSummary', () => {
  test('keeps only the known fields, rounds accuracy, cleans the line name', () => {
    expect(validateSummary({ ...week({ accuracy: 77.6, line: '  Italian\nGame ' }), email: 'x@y.z', pgn: '1. e4' })).toEqual(week({ accuracy: 78, line: 'Italian Game' }))
  })
  test('optional fields may be null or missing; an unknown language becomes English', () => {
    const { accuracy: _a, theme: _t, rushBest: _r, rating: _g, ratingChange: _c, line: _l, ...bare } = week({ lang: 'fr' })
    expect(validateSummary(bare)).toEqual(week({ accuracy: null, theme: null, rushBest: null, rating: null, ratingChange: null, line: null, lang: 'en' }))
  })
  test('refuses the wrong kinds and impossible numbers', () => {
    for (const bad of [null, [], 'x', week({ v: 2 as 1 }), { ...week(), games: 1.5 }, { ...week(), wins: 6 }, { ...week(), accuracy: -1 }, { ...week(), rating: 'high' }, { ...week(), theme: 'luck' }, { ...week(), line: '' }]) {
      expect(validateSummary(bad)).toBeUndefined()
    }
  })
})
