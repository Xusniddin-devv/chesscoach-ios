import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'favicon.svg', 'assets/app/apple-touch-icon.png'],
      manifest: {
        name: 'ChessC',
        short_name: 'ChessC',
        description: 'Your chess coach: review your games, train on your own mistakes.',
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
        globIgnores: ['assets/pieces/{glass,marble,metal,wood}/**', 'assets/characters/**', 'assets/boards/**'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /^\/assets\/(pieces|characters|boards)\//.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'art', expiration: { maxEntries: 200 } },
          },
        ],
        navigateFallback: '/index.html',
      },
    }),
  ],
  worker: { format: 'es' },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
