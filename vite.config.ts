import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/obelisk-comics/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeManifestIcons: false,
      manifest: {
        name: 'Комиксы',
        short_name: 'Комиксы',
        lang: 'ru',
        id: './',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#101014',
        theme_color: '#101014',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        clientsClaim: true,
        globPatterns: ['**/*.{html,js,css,woff,woff2,png,svg}'],
      },
    }),
  ],
})
