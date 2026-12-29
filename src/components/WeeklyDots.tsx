import { recordMarkIn, type RoughPeriodsState } from '@/hooks/useRoughPeriods'
import { todayStr, weekdayLabel } from '@/lib/date'
import { markAriaLabel, recentDays } from '@/lib/recordMarks'
import { RecordMark } from './RecordMark'

const DAYS = 7

interface WeeklyDotsProps {
  /** undefined while loading: plain rings, not tappable. */
  state: RoughPeriodsState | undefined
  onOpenDate: (date: string) => void
}

/**
 * The last 7 days, today on the right (spec 更新履歴 2026-12-29「◎ 月次ページ
 * の記録の印」). Same marks as the 記録カレンダー; each one opens that day's
 * page. Not the 「記録済」 (highlight) of the launch jump and the banner.
 */
export function WeeklyDots({ state, onOpenDate }: WeeklyDotsProps) {
  const today = state?.today ?? todayStr()
  return (
    <div role="group" aria-label="直近7日の記録" className="grid grid-cols-7">
      {recentDays(today, DAYS).map((date) => {
        const isToday = date === today
        const wd = weekdayLabel(date)
        const label = (
          <span
            className={`text-[11px] leading-none ${
              isToday ? 'font-bold text-neutral-900 dark:text-neutral-100' : 'text-neutral-500'
            }`}
          >
            {wd}
          </span>
        )
        if (!state) {
          return (
            <div key={date} className="flex min-h-11 flex-col items-center justify-center gap-1">
              <RecordMark kind="loading" />
              {label}
            </div>
          )
        }
        const mark = recordMarkIn(state, date)
        return (
          <button
            key={date}
            type="button"
            onClick={() => onOpenDate(date)}
            aria-label={markAriaLabel(date, mark)}
            className="flex min-h-11 flex-col items-center justify-center gap-1"
          >
            <RecordMark kind={mark} />
            {label}
          </button>
        )
      })}
    </div>
  )
}
