import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getHabits } from '@/db/habits'
import { getHabitResultsForMonth } from '@/db/habitResults'
import { ensureMonthlyPage, getMonthlyPage } from '@/db/monthlyPages'
import { addMonths } from '@/lib/date'
import { WeeklyDots } from '@/components/WeeklyDots'
import { HabitTrackerGrid } from './HabitTrackerGrid'
import { GoalsList } from './GoalsList'
import { ImprovementMetrics } from './ImprovementMetrics'
import { HealthLogSummary } from './HealthLogSummary'

interface MonthlyPageProps {
  monthId: string
  onChangeMonth: (monthId: string) => void
  onOpenSettings: () => void
  onOpenDaily: () => void
  onOpenWeeklyReview: () => void
}

export function MonthlyPage({
  monthId,
  onChangeMonth,
  onOpenSettings,
  onOpenDaily,
  onOpenWeeklyReview,
}: MonthlyPageProps) {
  useEffect(() => {
    void ensureMonthlyPage(monthId)
  }, [monthId])

  const monthlyPage = useLiveQuery(() => getMonthlyPage(monthId), [monthId])
  const habits = useLiveQuery(() => getHabits(), [])
  const habitResults = useLiveQuery(() => getHabitResultsForMonth(monthId), [monthId])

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

      <WeeklyDots />

      <button
        type="button"
        onClick={onOpenDaily}
        className="w-full rounded bg-neutral-900 py-2 text-white dark:bg-white dark:text-neutral-900"
      >
        今日を記録する
      </button>

      <GoalsList monthId={monthId} monthlyPage={monthlyPage} />
      <HabitTrackerGrid
        monthId={monthId}
        habits={habits}
        habitResults={habitResults}
        onOpenSettings={onOpenSettings}
        onOpenWeeklyReview={onOpenWeeklyReview}
      />
      <ImprovementMetrics monthId={monthId} monthlyPage={monthlyPage} />
      <HealthLogSummary />
    </div>
  )
}
