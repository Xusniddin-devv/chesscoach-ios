// The weekly email: a light, plain HTML part and a text part in the player's language, from the
// numbers in a WeeklySummary (summary.js). One link back to the app and an unsubscribe link; no
// images, no tracking pixel, no tracked links. Inline styles and a table layout, because mail
// apps ignore <style> blocks and flexbox.
import { tr } from './email-strings.js'

/** @typedef {import('./summary.js').WeeklySummary} WeeklySummary */

/** motifTitle / motifAdvice in src/core/profile/ProfileStats.ts */
const THEME_TEXT = {
  'hanging-piece': ['Leaving pieces undefended', 'Before you let go of a piece, check that it is protected on its new square.'],
  'missed-mate': ['Missing checkmates', 'When the enemy king is short of squares, look at every check first.'],
  'allowed-mate': ['Allowing checkmate', 'Before each move, ask which checks your opponent will have next.'],
  'allowed-fork': ['Walking into forks', 'Watch for knight and queen moves that could attack two of your pieces at once.'],
  'missed-capture': ['Missing free captures', 'Each turn, look at what you can take before anything else.'],
  'opening-principle': ['Queen out too early', 'In the first moves, develop knights and bishops before the queen.'],
}

const INK = '#131516'
const MUTED = '#5E6466'
const LINE = '#E6E7E5'
const ACCENT = '#FF6A1A'
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans', 'Noto Sans Devanagari', Arial, sans-serif"

/** @param {string} s */
export function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
}

/** @param {number} n */
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0')

/**
 * The rows of numbers: label, value, an optional detail under the value.
 * @param {WeeklySummary} s @param {string} lang
 * @returns {{ label: string, value: string, detail?: string }[]}
 */
export function statRows(s, lang) {
  /** @type {{ label: string, value: string, detail?: string }[]} */
  const rows = []
  if (s.games > 0) {
    const parts = [tr(lang, '%lld wins', s.wins), tr(lang, '%lld losses', s.losses)]
    if (s.draws > 0) parts.push(tr(lang, '%lld draws', s.draws))
    // Each part stays on one line; a narrow screen wraps between them.
    rows.push({ label: tr(lang, 'Games'), value: String(s.games), detail: parts.map((p) => p.replace(/ /g, '\u00a0')).join(' · ') })
  }
  if (s.accuracy !== null) rows.push({ label: tr(lang, 'Average accuracy'), value: `${s.accuracy}%` })
  if (s.rating !== null) {
    const row = { label: tr(lang, 'Your rating'), value: String(s.rating) }
    rows.push(s.ratingChange ? { ...row, detail: tr(lang, '%@ this week', signed(s.ratingChange)) } : row)
  }
  if (s.puzzles > 0) rows.push({ label: tr(lang, 'Puzzles solved'), value: String(s.puzzles) })
  if (s.rushBest !== null && s.rushBest > 0) rows.push({ label: tr(lang, 'Puzzle Rush'), value: String(s.rushBest), detail: tr(lang, 'Best') })
  if (s.streak > 0) rows.push({ label: tr(lang, 'Day streak'), value: String(s.streak) })
  return rows
}

/**
 * @param {{ summary: WeeklySummary, appUrl: string, unsubscribeUrl: string }} input
 * @returns {{ subject: string, html: string, text: string, lang: string }}
 */
export function renderWeeklyEmail({ summary: s, appUrl, unsubscribeUrl }) {
  const lang = s.lang
  const subject = s.games > 0 ? tr(lang, 'Your week: %lld games', s.games) : tr(lang, 'Your week in chess')
  const heading = tr(lang, "Here's your week.")
  const rows = statRows(s, lang)
  const quiet = s.games === 0 && s.puzzles === 0 ? tr(lang, 'A quiet week. One game today and you are back in it.') : undefined
  const theme = s.theme ? THEME_TEXT[/** @type {keyof typeof THEME_TEXT} */ (s.theme)] : undefined
  const focus = theme ? { label: tr(lang, 'Work on this'), title: tr(lang, theme[0]), advice: tr(lang, theme[1]) } : undefined
  const line = s.line ? { label: tr(lang, 'Line to fix'), name: s.line } : undefined
  const cta = tr(lang, 'Train now')
  const why = tr(lang, 'You get this because you turned on the weekly report in ChessC.')
  const unsub = tr(lang, 'Unsubscribe')
  const e = escapeHtml

  const statHtml = rows
    .map(
      (r, i) => `<tr>
<td style="padding:12px 16px 12px 0;${i ? `border-top:1px solid ${LINE};` : ''}font-size:15px;color:${MUTED};white-space:nowrap;">${e(r.label)}</td>
<td align="right" style="padding:12px 0;${i ? `border-top:1px solid ${LINE};` : ''}text-align:right;"><span style="font-size:17px;font-weight:700;color:${INK};">${e(r.value)}</span>${r.detail ? `<br><span style="font-size:13px;color:${MUTED};">${e(r.detail)}</span>` : ''}</td>
</tr>`,
    )
    .join('\n')

  const label = (text) => `<p style="margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${ACCENT};">${e(text)}</p>`

  const html = `<!DOCTYPE html>
<html lang="${e(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${e(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#F4F4F2;font-family:${FONT};color:${INK};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F4F2;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#FFFFFF;border-radius:16px;">
<tr><td style="padding:28px 28px 8px;">
<p style="margin:0 0 20px;font-size:15px;font-weight:800;color:${INK};">Chess<span style="color:${ACCENT};">C</span></p>
<h1 style="margin:0 0 8px;font-size:24px;line-height:1.25;font-weight:800;color:${INK};">${e(heading)}</h1>
${quiet ? `<p style="margin:0 0 8px;font-size:15px;line-height:1.5;color:${MUTED};">${e(quiet)}</p>` : ''}
</td></tr>
${rows.length ? `<tr><td style="padding:4px 28px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${statHtml}
</table>
</td></tr>` : ''}
${focus ? `<tr><td style="padding:16px 28px 0;">
<div style="background:#FFF4EC;border-radius:12px;padding:16px 18px;">
${label(focus.label)}
<p style="margin:0 0 6px;font-size:17px;font-weight:700;color:${INK};">${e(focus.title)}</p>
<p style="margin:0;font-size:15px;line-height:1.5;color:${INK};">${e(focus.advice)}</p>
</div>
</td></tr>` : ''}
${line ? `<tr><td style="padding:16px 28px 0;">
${label(line.label)}
<p style="margin:0;font-size:16px;font-weight:600;color:${INK};">${e(line.name)}</p>
</td></tr>` : ''}
<tr><td style="padding:24px 28px 28px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:12px;background:${ACCENT};">
<a href="${e(appUrl)}" style="display:inline-block;padding:14px 26px;font-size:16px;font-weight:700;color:${INK};text-decoration:none;border-radius:12px;">${e(cta)}</a>
</td></tr></table>
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;">
<tr><td style="padding:16px 28px;font-size:12px;line-height:1.5;color:${MUTED};">
${e(why)} <a href="${e(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline;">${e(unsub)}</a><br>
ChessC · <a href="${e(appUrl)}" style="color:${MUTED};text-decoration:none;">${e(appUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`

  const text = [
    heading,
    quiet,
    '',
    ...rows.map((r) => `${r.label}: ${r.value}${r.detail ? ` (${r.detail})` : ''}`),
    ...(focus ? ['', `${focus.label}: ${focus.title}`, focus.advice] : []),
    ...(line ? ['', `${line.label}: ${line.name}`] : []),
    '',
    `${cta}: ${appUrl}`,
    '',
    '--',
    why,
    `${unsub}: ${unsubscribeUrl}`,
    '',
  ]
    .filter((l) => l !== undefined)
    .join('\n')

  return { subject, html, text, lang }
}
