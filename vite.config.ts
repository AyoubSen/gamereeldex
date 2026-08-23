// `vitest/config` rather than `vite` so the `test` block below typechecks —
// the plain Vite config type has no knowledge of it.
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Checkpoint',
        short_name: 'Checkpoint',
        description: 'Rebuild what you have played, one card at a time.',
        theme_color: '#08090b',
        background_color: '#08090b',
        display: 'standalone',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icon-maskable-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Art lives at a content-addressed path, so a given URL never changes
        // what it points at and is safe to cache indefinitely. This is what
        // makes a second pass through the deck feel instant, and offline work
        // at all.
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/images\.igdb\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'igdb-images-v1',
              expiration: { maxEntries: 1200, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  test: {
    // The model tests are pure and run in node; the render smoke test needs a
    // DOM and a stand-in for IndexedDB, so it opts in per-file via a docblock.
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./src/test-setup.ts'],
  },
})
