import { db } from './schema'
import { MAX_HABITS } from '@/lib/constants'
import type { HabitRecord } from './types'

export async function ensureHabitsSeeded(): Promise<void> {
  const count = await db.habits.count()
  if (count >= MAX_HABITS) return

  const existing = await db.habits.toArray()
  const existingSlots = new Set(existing.map((h) => h.sortOrder))
  const toAdd: HabitRecord[] = []
  for (let i = 0; i < MAX_HABITS; i++) {
    if (existingSlots.has(i)) continue
    toAdd.push({
      habitId: crypto.randomUUID(),
      sortOrder: i,
      name: '',
      category: '',
      attackCriteria: '',
      defenseCriteria: '',
      active: false,
    })
  }
  if (toAdd.length > 0) {
    await db.habits.bulkAdd(toAdd)
  }
}

export async function getHabits(): Promise<HabitRecord[]> {
  return db.habits.orderBy('sortOrder').toArray()
}

export async function updateHabit(
  habitId: string,
  patch: Partial<Pick<HabitRecord, 'name' | 'category' | 'attackCriteria' | 'defenseCriteria' | 'active'>>,
): Promise<void> {
  await db.habits.update(habitId, patch)
}
