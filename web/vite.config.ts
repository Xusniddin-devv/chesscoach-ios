import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadEnv, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/** The static legal pages in public/<name>/index.html (Paddle's website review reads them). */
const LEGAL_PAGES = ['pricing', 'terms', 'privacy', 'refunds']

/**
 * With VITE_SUPPORT_EMAIL set, the legal pages' `<!--support-contact-->…<!--/support-contact-->`
 * blocks name that address instead of GitHub issues (the default, like the iOS legal site).
 */
function supportContact(email: string): Plugin {
  const blocks: Record<string, string> = {
    terms: `<p>Email <a href="mailto:${email}">${email}</a>. Questions about an order, a payment or a refund can also go to <a href="https://paddle.net">paddle.net</a>, Paddle's help center for buyers.</p>`,
    privacy: `<p>Questions? Email <a href="mailto:${email}">${email}</a>.</p>`,
    refunds: ` If you have trouble, email <a href="mailto:${email}">${email}</a> from the address you paid with.`,
  }
  const apply = (name: string, html: string) =>
    email && blocks[name] ? html.replace(/<!--support-contact-->[\s\S]*?<!--\/support-contact-->/, blocks[name]) : html
  let outDir = 'dist'
  return {
    name: 'chessc-support-contact',
    configResolved(config) {
      outDir = config.build.outDir
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = LEGAL_PAGES.find((n) => req.url === `/${n}/` || req.url === `/${n}/index.html`)
        if (!name || !email) return next()
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(apply(name, readFileSync(join(server.config.publicDir, name, 'index.html'), 'utf8')))
      })
    },
    closeBundle() {
      if (!email) return
      for (const name of LEGAL_PAGES) {
        const file = join(outDir, name, 'index.html')
        writeFileSync(file, apply(name, readFileSync(file, 'utf8')))
      }
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    supportContact(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPPORT_EMAIL?.trim() ?? ''),
    VitePWA({
      registerType: 'autoUpdate',
      // No includeAssets / manifest icons: globPatterns already covers them, and a second copy
      // of an assets/app/*.png (with a revision) made the worker throw
      // add-to-cache-list-conflicting-entries on install, so nothing was precached.
      includeManifestIcons: false,
      manifest: {
        name: 'ChessC - Chess Coach',
        short_name: 'Chess Coach',
        description: 'Your chess coach: review your games, train on your own mistakes.',
        id: '/',
        lang: 'en',
        categories: ['games', 'education'],
        theme_color: '#131516',
        background_color: '#131516',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/assets/app/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/assets/app/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/assets/app/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The Stockfish WASM (~7.3 MB) must be precached so the coach works offline.
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,svg,webp,png,ico,wasm,json,txt}'],
        // Alternative piece sets, character sets and board looks load on first use instead.
        // The share image is for link previews, never shown in the app.
        globIgnores: ['assets/pieces/{glass,marble,metal,wood}/**', 'assets/characters/**', 'assets/boards/**', 'og-image.jpg'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /^\/assets\/(pieces|characters|boards)\//.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'art', expiration: { maxEntries: 200 } },
          },
        ],
        navigateFallback: '/index.html',
        // The legal pages are their own HTML files, never the app shell.
        navigateFallbackDenylist: [new RegExp(`^/(${LEGAL_PAGES.join('|')})(/|$)`)],
      },
    }),
  ],
  worker: { format: 'es' },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
}))
