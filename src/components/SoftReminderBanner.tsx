import { useSoftReminderBanner } from '@/hooks/useSoftReminderBanner'

interface SoftReminderBannerProps {
  onOpenDaily: () => void
}

export function SoftReminderBanner({ onOpenDaily }: SoftReminderBannerProps) {
  const { visible, dismiss } = useSoftReminderBanner()

  if (!visible) return null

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
      <span>2日空きました。今日、ひとことだけ書いてみませんか。</span>
      <button
        type="button"
        aria-label="閉じる"
        onClick={(e) => {
          e.stopPropagation()
          dismiss()
        }}
        className="shrink-0 text-amber-700 dark:text-amber-300"
      >
        ×
      </button>
    </div>
  )
}
