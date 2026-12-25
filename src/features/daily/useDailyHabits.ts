import { useLiveQuery } from 'dexie-react-hooks'
import { getHabits } from '@/db/habits'
import { getHabitResultsForDate } from '@/db/habitResults'
import { getAppSettings } from '@/db/appSettings'
import { HABIT_LIMIT_DEFAULT } from '@/lib/constants'
import { shownHabits } from '@/lib/sectionSummary'
import type { HabitRecord, HabitResultStatus } from '@/db/types'

export interface DailyHabits {
  habits: HabitRecord[]
  statusByHabitId: Map<string, HabitResultStatus>
}

/**
 * The day's habits and results. Read by DailyPage (not the section) so the
 * closed 習慣トラッカー header can show its summary (spec 2026-12-25).
 * undefined while loading.
 */
export function useDailyHabits(date: string): DailyHabits | undefined {
  const habits = useLiveQuery(() => getHabits(), [])
  const habitResults = useLiveQuery(() => getHabitResultsForDate(date), [date])
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  if (habits === undefined || habitResults === undefined) return undefined
  return {
    habits: shownHabits(habits, appSettings?.habitTrackerLimit ?? HABIT_LIMIT_DEFAULT),
    statusByHabitId: new Map(habitResults.map((r) => [r.habitId, r.status])),
  }
}
