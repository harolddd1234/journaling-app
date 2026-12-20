import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import { checkCloudUrlForBuild, effectiveCloudUrl, isSyncOff } from './src/lib/cloudUrlCheck.ts'
import { DEMO_BASE, isDemoBuild } from './src/lib/demoBuild.ts'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  // process.env wins over .env files (same precedence as Vite itself).
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env }
  const syncOff = isSyncOff(env)
  // ポートフォリオ用のデモ版 (2026-12-20): GitHub Pages, no sync, no PWA.
  const demo = isDemoBuild(mode, env)

  if (command === 'build' && !demo) {
    const error = checkCloudUrlForBuild(env)
    // Throwing stops the Vercel build, so the previous deployment stays live.
    if (error) throw new Error(`[cloud sync] ${error}`)
  }

  if (syncOff) {
    const bar = '!'.repeat(72)
    console.warn(
      `\n${bar}\n` +
        '[cloud sync] DEXIE_CLOUD_SYNC_OFF=1: クラウド同期を止めた版をビルドしています（URLを埋め込みません）。\n' +
        '同期を戻すときは DEXIE_CLOUD_SYNC_OFF を消して配り直してください。\n' +
        `${bar}\n`,
    )
  }

  return {
    ...(demo ? { base: DEMO_BASE } : {}),
    // The rollback switch: embed an empty URL so the app runs without sync.
    define: {
      // Stored with each reaction-test session (2026-12-16).
      __APP_VERSION__: JSON.stringify((env.VERCEL_GIT_COMMIT_SHA ?? env.GITHUB_SHA ?? '').slice(0, 7) || 'dev'),
      __DEMO__: JSON.stringify(demo),
      // The demo never syncs: an empty URL even when .env.local has one.
      ...(demo
        ? { 'import.meta.env.VITE_DEXIE_CLOUD_URL': JSON.stringify('') }
        : syncOff
          ? { 'import.meta.env.VITE_DEXIE_CLOUD_URL': JSON.stringify(effectiveCloudUrl(env)) }
          : {}),
    },
    plugins: [
      react(),
      // The demo is not installable (no service worker, no manifest).
      !demo &&
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: 'journaling-app',
          short_name: 'Journal',
          description: 'スマホ依存脱却のための個人向けジャーナリングアプリ',
          theme_color: '#16171d',
          background_color: '#16171d',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
  }
})
