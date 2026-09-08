import { db } from './schema'
import { daysInMonth } from '@/lib/date'
import type { HabitResultRecord, HabitResultStatus } from './types'

function resultId(date: string, habitId: string): string {
  return `${date}_${habitId}`
}

export async function getHabitResultsForMonth(monthId: string): Promise<HabitResultRecord[]> {
  const dates = daysInMonth(monthId)
  const start = dates[0]
  const end = dates[dates.length - 1]
  return db.habitResults.where('date').between(start, end, true, true).toArray()
}

export async function getHabitResultsForDate(date: string): Promise<HabitResultRecord[]> {
  return db.habitResults.where('date').equals(date).toArray()
}

// Sets a habit's status for a day directly, or clears it back to 未定 when
// passed 'unset'. Replaces the old cycleHabitResult (未記録→攻め→守り→未記録
// cycle), which only made sense for a single tappable cell; the daily page's
// explicit 攻め/守り/未定 buttons need to set a specific state on one tap,
// including toggling the already-selected button back to 未定.
export async function setHabitResult(
  date: string,
  habitId: string,
  status: HabitResultStatus | 'unset',
): Promise<void> {
  const id = resultId(date, habitId)
  if (status === 'unset') {
    await db.habitResults.delete(id)
  } else {
    await db.habitResults.put({ id, date, habitId, status })
  }
}
