// Converts the iOS String Catalogs (App + ChessCore) into web/src/i18n/strings/<lang>.json.
// Key = the English source string exactly as in the catalog ("%@" / "%lld" placeholders);
// value = the translation (may use positional "%1$@" / "%2$lld"), or for plural variations an
// object { one, few, many, other, ... }. en.json only holds the catalogs' explicit English
// overrides (English plural forms such as "%lld day free").
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = join(dirname(fileURLToPath(import.meta.url)), '..')
const repo = join(web, '..')
const catalogs = [
  // ChessCore first: the app catalog wins when both carry the same English key.
  join(repo, 'Packages/ChessCore/Sources/ChessCore/Resources/Localizable.xcstrings'),
  join(repo, 'App/Resources/Localizable.xcstrings'),
]
const LANGS = ['en', 'uz', 'ru', 'es', 'hi']
const out = Object.fromEntries(LANGS.map((l) => [l, {}]))

function unitValue(loc) {
  if (loc.stringUnit && typeof loc.stringUnit.value === 'string') return loc.stringUnit.value
  const plural = loc.variations?.plural
  if (plural) {
    const forms = {}
    for (const [cat, v] of Object.entries(plural)) {
      if (v.stringUnit?.value !== undefined) forms[cat] = v.stringUnit.value
    }
    return Object.keys(forms).length ? forms : undefined
  }
  // Device variations etc.: take the first plain string unit found.
  const device = loc.variations?.device
  if (device) {
    const first = Object.values(device).find((v) => v.stringUnit?.value !== undefined)
    if (first) return first.stringUnit.value
  }
  return undefined
}

let count = 0
for (const path of catalogs) {
  const catalog = JSON.parse(readFileSync(path, 'utf8'))
  for (const [key, entry] of Object.entries(catalog.strings)) {
    if (entry.shouldTranslate === false || key === '') continue
    for (const [lang, loc] of Object.entries(entry.localizations ?? {})) {
      if (!LANGS.includes(lang)) continue
      const value = unitValue(loc)
      if (value === undefined) continue
      if (lang === 'en' && value === key) continue
      out[lang][key] = value
      count++
    }
  }
}

// Web-only strings (screens iOS words differently, e.g. "this device" for "this iPhone"):
// { "<English key>": { "uz": "...", "ru": "...", ... } }. The iOS catalogs win on a clash.
const webCatalog = JSON.parse(readFileSync(join(web, 'src/i18n/web-strings.json'), 'utf8'))
for (const [key, entry] of Object.entries(webCatalog)) {
  if (key.startsWith('//')) continue
  for (const [lang, value] of Object.entries(entry)) {
    if (!LANGS.includes(lang) || out[lang][key] !== undefined) continue
    out[lang][key] = value
    count++
  }
}

const dir = join(web, 'src/i18n/strings')
mkdirSync(dir, { recursive: true })
for (const lang of LANGS) {
  const sorted = Object.fromEntries(Object.entries(out[lang]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  writeFileSync(join(dir, `${lang}.json`), JSON.stringify(sorted, null, 0) + '\n')
}
console.log(`strings: ${count} translations -> ${LANGS.map((l) => `${l} ${Object.keys(out[l]).length}`).join(', ')}`)
