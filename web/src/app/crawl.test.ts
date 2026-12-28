// What a search engine or a link reader gets from the site without running the app: robots.txt,
// sitemap.xml, each static page's canonical address, and the app page's own text. Before
// 2026-12-29 /robots.txt and /sitemap.xml answered with the app page (there was no such file, so
// the single-page fallback took them) and the app page held no text at all without JavaScript.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const WEB = join(__dirname, '..', '..')
const PUBLIC = join(WEB, 'public')
const ORIGIN = 'https://chessc.uz'

const read = (...parts: string[]): string => {
  const file = join(...parts)
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

/** The pages that are their own HTML file: public/<name>/index.html, served at /<name>/. */
const staticPages = readdirSync(PUBLIC, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(PUBLIC, entry.name, 'index.html')))
  .map((entry) => entry.name)

/** Whether robots.txt lets a crawler fetch `path`: the longest matching rule wins, Allow on a tie. */
function allowed(robots: string, path: string): boolean {
  let best = { length: -1, allow: true }
  for (const line of robots.split('\n')) {
    const rule = /^(allow|disallow):\s*(\S*)/i.exec(line.trim())
    if (!rule || !rule[2] || !path.startsWith(rule[2])) continue
    const allow = rule[1].toLowerCase() === 'allow'
    if (rule[2].length > best.length || (rule[2].length === best.length && allow)) best = { length: rule[2].length, allow }
  }
  return best.allow
}

describe('robots.txt', () => {
  const robots = read(PUBLIC, 'robots.txt')

  test('is a file of its own, so a crawler is not handed the app page', () => {
    expect(robots).toMatch(/^User-agent: \*$/m)
  })

  test.each(['/', '/pricing/', '/assets/app/icon-192.png', '/og-image.jpg', '/api/pro/top'])('lets a crawler fetch %s', (path) => {
    // /api/ stays open on purpose: Google fetches it while drawing a screen, and a blocked
    // request leaves that screen saying it has no connection.
    expect(robots).not.toBe('')
    expect(allowed(robots, path)).toBe(true)
  })

  test('names the sitemap by its full address', () => {
    const sitemaps = [...robots.matchAll(/^Sitemap:\s*(\S+)$/gim)].map((m) => m[1])
    expect(sitemaps).toEqual([`${ORIGIN}/sitemap.xml`])
  })
})

describe('sitemap.xml', () => {
  const locs = [...read(PUBLIC, 'sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])

  test('lists the home page and every static page, and nothing that would fall through to the app page', () => {
    expect([...locs].sort()).toEqual([`${ORIGIN}/`, ...staticPages.map((name) => `${ORIGIN}/${name}/`)].sort())
  })
})

describe('static pages', () => {
  test.each([
    ['pricing', 'https://chessc.uz/pricing/'],
    ['terms', 'https://chessc.uz/terms/'],
    ['privacy', 'https://chessc.uz/privacy/'],
    ['refunds', 'https://chessc.uz/refunds/'],
  ])('%s names its own address as canonical', (name, want) => {
    const canonical = [...read(PUBLIC, name, 'index.html').matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((m) => m[1])
    expect(canonical).toEqual([want])
  })
})

describe('the app page without JavaScript', () => {
  const shell = read(WEB, 'index.html')
  const body = shell.slice(shell.indexOf('<body'))
  const fallback = /<noscript>([\s\S]*?)<\/noscript>/.exec(body)?.[1] ?? ''
  const text = fallback.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

  test('has one heading and enough text to say what ChessC is', () => {
    expect(fallback.match(/<h1[ >]/g) ?? []).toHaveLength(1)
    expect(text.length).toBeGreaterThan(300)
  })

  test('links to the static pages, and to no page that does not exist', () => {
    const internal = [...fallback.matchAll(/<a href="(\/[^"]*)"/g)].map((m) => m[1])
    expect([...internal].sort()).toEqual(staticPages.map((name) => `/${name}/`).sort())
  })

  test('offers the iPhone app that the smart banner names', () => {
    const appId = /name="apple-itunes-app" content="app-id=(\d+)"/.exec(shell)?.[1]
    expect(appId).toBeDefined()
    expect(fallback).toContain(`href="https://apps.apple.com/app/id${appId}"`)
  })
})

describe('Search Console', () => {
  test('the app page keeps its one ownership tag in the head (Google re-checks it; without it the property is lost)', () => {
    const head = read(WEB, 'index.html').split('</head>')[0]
    expect(head.match(/<meta name="google-site-verification" content="[\w-]{20,}" \/>/g) ?? []).toHaveLength(1)
  })
})

describe('IndexNow', () => {
  // Bing and Yandex accept a list of changed addresses only from a site that serves its key at
  // /<key>.txt with the key as the file's whole text.
  const keys = readdirSync(PUBLIC).filter((name) => /^[0-9a-f]{32}\.txt$/.test(name))

  test('the site serves one key file, and it holds its own name', () => {
    expect(keys).toHaveLength(1)
    expect(read(PUBLIC, keys[0] ?? 'missing')).toBe(keys[0]?.replace('.txt', ''))
  })
})

