import { STOPPED_BANNER_DELAY_MS, useCloudStatus, useHeldFor } from '@/db/cloudStatus'

interface SyncStoppedBannerProps {
  onRelogin: () => void
}

// 同期が止まったときの帯 (クラウド同期 段階④). Same yellow as the soft reminder
// banner, non-blaming wording. Only the button is tappable (not the whole
// bar) and there is no ×: it goes away by itself once sync recovers. Shown
// only after the stopped state has lasted a while, since the addon reports
// an error on every transient failure and usually recovers on its own.
export function SyncStoppedBanner({ onRelogin }: SyncStoppedBannerProps) {
  const { stopped } = useCloudStatus()
  const visible = useHeldFor(stopped, STOPPED_BANNER_DELAY_MS)

  if (!visible) return null

  return (
    <div
      role="status"
      className="flex w-full items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
    >
      <span>同期が止まっています。記録はこの端末に保存されています。</span>
      <button
        type="button"
        onClick={onRelogin}
        className="shrink-0 rounded border border-amber-400 px-2 py-1 text-xs dark:border-amber-700"
      >
        ログインし直す
      </button>
    </div>
  )
}
