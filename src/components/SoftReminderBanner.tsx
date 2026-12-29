import { useSoftReminderBanner } from '@/hooks/useSoftReminderBanner'

interface SoftReminderBannerProps {
  onOpenDaily: () => void
  // True while today's page shows the 振り返り card (spec 2026-12-29): one
  // nudge at a time.
  suppressed?: boolean
}

export function SoftReminderBanner({ onOpenDaily, suppressed = false }: SoftReminderBannerProps) {
  const { visible, dismiss } = useSoftReminderBanner()

  if (!visible || suppressed) return null

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpenDaily}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onOpenDaily()
      }}
      className="flex w-full cursor-pointer items-center justify-between gap-3 bg-amber-50 px-4 py-2 text-left text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"
    >
      <span>しばらく空きました。また今日から、ひとことだけ書いてみませんか。</span>
      <button
        type="button"
        aria-label="閉じる"
        onClick={(e) => {
          e.stopPropagation()
          dismiss()
        }}
        // -m-2 p-2: 見た目の位置は変えずにタップ領域だけ広げる（×単体だと
        // 16px前後しかなく、バナー全面の遷移ターゲット内で誤タップしやすい）。
        className="-m-2 shrink-0 p-2 text-amber-700 dark:text-amber-300"
      >
        ×
      </button>
    </div>
  )
}
