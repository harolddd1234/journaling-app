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

const NEXT_STATUS: Record<'none' | HabitResultStatus, 'none' | HabitResultStatus> = {
  none: 'ATTACK',
  ATTACK: 'DEFENSE',
  DEFENSE: 'none',
}

export async function cycleHabitResult(
  date: string,
  habitId: string,
): Promise<'none' | HabitResultStatus> {
  const id = resultId(date, habitId)
  const existing = await db.habitResults.get(id)
  const current: 'none' | HabitResultStatus = existing ? existing.status : 'none'
  const next = NEXT_STATUS[current]

  if (next === 'none') {
    await db.habitResults.delete(id)
  } else {
    await db.habitResults.put({ id, date, habitId, status: next })
  }
  return next
}
