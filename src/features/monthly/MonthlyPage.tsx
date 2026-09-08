import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getHabits } from '@/db/habits'
import { getHabitResultsForMonth } from '@/db/habitResults'
import { getAppSettings } from '@/db/appSettings'
import { ensureMonthlyPage, getMonthlyPage } from '@/db/monthlyPages'
import { addMonths } from '@/lib/date'
import { HABIT_LIMIT_DEFAULT, IMPROVEMENT_METRICS_LIMIT_DEFAULT } from '@/lib/constants'
import { WeeklyDots } from '@/components/WeeklyDots'
import { HabitTrackerGrid } from './HabitTrackerGrid'
import { GoalsList } from './GoalsList'
import { ImprovementMetrics } from './ImprovementMetrics'
import { HealthLogSummary } from './HealthLogSummary'

interface MonthlyPageProps {
  monthId: string
  onChangeMonth: (monthId: string) => void
  onOpenSettings: () => void
  onOpenAppSettings: () => void
  onOpenDaily: () => void
  onOpenDailyDate: (date: string) => void
  onOpenWeeklyReview: () => void
}

export function MonthlyPage({
  monthId,
  onChangeMonth,
  onOpenSettings,
  onOpenAppSettings,
  onOpenDaily,
  onOpenDailyDate,
  onOpenWeeklyReview,
}: MonthlyPageProps) {
  useEffect(() => {
    void ensureMonthlyPage(monthId)
  }, [monthId])

  const monthlyPage = useLiveQuery(() => getMonthlyPage(monthId), [monthId])
  const habits = useLiveQuery(() => getHabits(), [])
  const habitResults = useLiveQuery(() => getHabitResultsForMonth(monthId), [monthId])
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const habitLimit = appSettings?.habitTrackerLimit ?? HABIT_LIMIT_DEFAULT
  const metricsLimit = appSettings?.improvementMetricsLimit ?? IMPROVEMENT_METRICS_LIMIT_DEFAULT

  if (!monthlyPage || !habits || !habitResults) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }

  return (
    <div className="space-y-6 p-4">
      <header className="flex items-center justify-between">
        <button type="button" onClick={() => onChangeMonth(addMonths(monthId, -1))} aria-label="前の月">
          ←
        </button>
        <h1 className="text-lg font-medium">{monthId}</h1>
        <button type="button" onClick={() => onChangeMonth(addMonths(monthId, 1))} aria-label="次の月">
          →
        </button>
      </header>

      <div className="flex items-center justify-between">
        <WeeklyDots />
        <button type="button" onClick={onOpenAppSettings} aria-label="設定" className="text-neutral-400">
          ⚙
        </button>
      </div>

      <button
        type="button"
        onClick={onOpenDaily}
        className="w-full rounded bg-neutral-900 py-2 text-white dark:bg-white dark:text-neutral-900"
      >
        今日を記録する
      </button>

      <GoalsList monthId={monthId} monthlyPage={monthlyPage} />
      <ImprovementMetrics monthId={monthId} monthlyPage={monthlyPage} metricsLimit={metricsLimit} />
      <HealthLogSummary />
      {/* 表示専用化(2026-09-08)に伴い、月目標・改善項目・体調ログサマリーが
          埋もれないようページ末尾に配置する。デフォルト展開は維持。 */}
      <HabitTrackerGrid
        monthId={monthId}
        habits={habits}
        habitResults={habitResults}
        habitLimit={habitLimit}
        onOpenSettings={onOpenSettings}
        onOpenWeeklyReview={onOpenWeeklyReview}
        onOpenDailyDate={onOpenDailyDate}
      />
    </div>
  )
}
