import { db } from './schema'
import { MAX_HABITS } from '@/lib/constants'
import type { HabitRecord } from './types'

function habitContentScore(h: HabitRecord): number {
  return (h.name ? 1 : 0) + (h.attackCriteria ? 1 : 0) + (h.defenseCriteria ? 1 : 0) + (h.active ? 1 : 0)
}

// Runs in a transaction so concurrent callers (this is invoked from both
// App's mount effect and HabitSettingsForm's, and React StrictMode
// double-invokes each in dev) serialize instead of racing past the "already
// seeded?" check and each inserting their own slots 0..MAX_HABITS-1. Also
// repairs any duplicate-slot rows a past race already left behind, so a
// stale over-seeded DB self-heals back to MAX_HABITS the next time this runs.
export async function ensureHabitsSeeded(): Promise<void> {
  await db.transaction('rw', db.habits, async () => {
    const existing = await db.habits.toArray()

    const bySlot = new Map<number, HabitRecord[]>()
    for (const habit of existing) {
      const slot = bySlot.get(habit.sortOrder) ?? []
      slot.push(habit)
      bySlot.set(habit.sortOrder, slot)
    }
    const toDelete: string[] = []
    for (const records of bySlot.values()) {
      if (records.length <= 1) continue
      const keep = records.reduce((best, r) => (habitContentScore(r) > habitContentScore(best) ? r : best))
      toDelete.push(...records.filter((r) => r.habitId !== keep.habitId).map((r) => r.habitId))
    }
    if (toDelete.length > 0) {
      await db.habits.bulkDelete(toDelete)
    }

    const filledSlots = new Set(existing.filter((h) => !toDelete.includes(h.habitId)).map((h) => h.sortOrder))
    const toAdd: HabitRecord[] = []
    for (let i = 0; i < MAX_HABITS; i++) {
      if (filledSlots.has(i)) continue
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
  })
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
