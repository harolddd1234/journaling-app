// ポートフォリオ用のデモ版 (2026-12-20): build-time switches, used by
// vite.config.ts. Kept free of import.meta / browser globals so the config
// (run by Node) and the tests can import it.

/** GitHub Pages serves the demo under the repository name. */
export const DEMO_BASE = '/journaling-app/'

/** `vite --mode demo` (npm run build:demo / dev:demo), or VITE_DEMO=1. */
export function isDemoBuild(mode: string, env: Record<string, string | undefined>): boolean {
  return mode === 'demo' || env.VITE_DEMO === '1'
}
