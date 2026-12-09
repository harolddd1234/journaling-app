// Build-time checks for the Dexie Cloud URL (stage ⑤ of the cloud sync rollout).
// Imported by vite.config.ts (node, nodenext) and by tests, so keep it free of
// browser APIs, `import.meta.env` and `@/` imports.

export type BuildEnv = Readonly<Record<string, string | undefined>>

export const CLOUD_URL_PATTERN = /^https:\/\/[a-z0-9]+\.dexie\.cloud$/

export function isSyncOff(env: BuildEnv): boolean {
  return env.DEXIE_CLOUD_SYNC_OFF === '1'
}

/**
 * Returns an error message when a Vercel production build would ship without
 * a usable cloud URL; otherwise null. Preview builds, local builds and tests
 * are never checked. `DEXIE_CLOUD_SYNC_OFF=1` (the rollback switch) skips it.
 */
export function checkCloudUrlForBuild(env: BuildEnv): string | null {
  if (env.VERCEL_ENV !== 'production') return null
  if (isSyncOff(env)) return null
  const url = env.VITE_DEXIE_CLOUD_URL
  if (!url) {
    return (
      '本番ビルドに VITE_DEXIE_CLOUD_URL が設定されていません。' +
      'Vercel の Production 環境変数を確かめてください（同期を止めたいときは DEXIE_CLOUD_SYNC_OFF=1 を足してください）。'
    )
  }
  if (!CLOUD_URL_PATTERN.test(url)) {
    return (
      `VITE_DEXIE_CLOUD_URL の形が違います: "${url}"。` +
      'https://<英小文字・数字>.dexie.cloud の形（末尾のスラッシュなし）にしてください。'
    )
  }
  return null
}

/** The URL the build should embed: empty while the rollback switch is on. */
export function effectiveCloudUrl(env: BuildEnv): string {
  if (isSyncOff(env)) return ''
  return env.VITE_DEXIE_CLOUD_URL ?? ''
}
