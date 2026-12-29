import { useLiveQuery } from 'dexie-react-hooks'
import { getRecentDailyPages } from '@/db/dailyPages'
import { addDays, todayStr } from '@/lib/date'

const DAYS = 7

export function WeeklyDots() {
  const recentPages = useLiveQuery(() => getRecentDailyPages(DAYS), [])
  // Filtered on highlight, not just record existence: a day can have a saved
  // row from mood/health fields alone, which must not count as "recorded"
  // here (the 「しばらく空きました」 rule, getLastRecordedDate, also counts 不調日モード days; the dots stay highlight-only until 機能C).
  const recordedDates = new Set(
    (recentPages ?? []).filter((p) => p.highlight.trim() !== '').map((p) => p.date),
  )

  const today = todayStr()
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(today, -(DAYS - 1 - i)))

  return (
    <div className="flex items-center gap-2" aria-label="今週の記録状況">
      {dates.map((date) => {
        const recorded = recordedDates.has(date)
        return (
          <span
            key={date}
            title={date}
            className={`h-3 w-3 rounded-full ${
              recorded ? 'bg-emerald-500' : 'bg-neutral-300 dark:bg-neutral-700'
            }`}
          />
        )
      })}
    </div>
  )
}
