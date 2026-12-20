/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Public Dexie Cloud DB URL (spec ◎クラウド同期). Set only in Vercel's
  // production environment; unset means the app runs without sync.
  readonly VITE_DEXIE_CLOUD_URL?: string
}

// Short commit of the build (Vercel), 'dev' locally. Stored with each
// reaction-test session (device.appVersion).
declare const __APP_VERSION__: string

// true only in the portfolio demo build (vite --mode demo, 2026-12-20); false
// in production and in tests (vitest.config.ts). Compared directly where demo
// code is loaded so the bundler drops it from the production build.
declare const __DEMO__: boolean
