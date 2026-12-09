import { formatLastSynced, useCloudStatus } from '@/db/cloudStatus'

// 「同期（任意）」欄 (クラウド同期 段階④, placed right before データ管理).
// Not rendered at all without a DB URL, so the shipped build (URL unset)
// looks exactly as before. Login and logout are added in stage ④b.
export function SyncSection() {
  const status = useCloudStatus()
  if (!status.hasUrl) return null

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">同期（任意）</h2>
      {status.loggedIn ? (
        <div className="space-y-1 text-sm">
          <p className="break-all">ログイン中: {status.email ?? '（メールアドレス不明）'}</p>
          {status.stopped ? (
            <p className="text-amber-800 dark:text-amber-200">同期が止まっています</p>
          ) : (
            <p className="text-xs text-neutral-500">
              最終同期: {status.lastSyncedAt ? formatLastSynced(status.lastSyncedAt) : 'まだありません'}
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-neutral-400">ログインすると、スマホとPCで同じ記録を使えます（任意）</p>
      )}
    </section>
  )
}
