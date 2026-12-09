import { db } from './schema'
import type { HabitRecord } from './types'
import { checkAutoCreatePaused, isCloudLoggedIn, joiningBlocksWrites } from './syncGate'

function habitContentScore(h: HabitRecord): number {
  return (h.name ? 1 : 0) + (h.attackCriteria ? 1 : 0) + (h.defenseCriteria ? 1 : 0) + (h.active ? 1 : 0)
}

// Runs in a transaction so concurrent callers (App's mount effect, and React
// StrictMode double-invoking it in dev) serialize instead of racing past the
// "already seeded?" check and each inserting their own slots 0..limit-1. Also
// repairs any duplicate-slot rows a past race already left behind, so a
// stale over-seeded DB self-heals back to limit the next time this runs.
//
// Cloud sync (spec 段階③): skipped entirely while auto-creation is paused
// (right after login, before the cloud's habits have arrived). While logged
// in, the duplicate repair only deletes rows that are empty and unused by any
// habitResults: two devices that each see a different row of a slot as the
// richer one would otherwise each delete the other's, and a delete beats an
// older device's update, losing both habits. The row kept is chosen the same
// way on every device (score, then the smallest habitId).
export async function ensureHabitsSeeded(limit: number): Promise<void> {
  if (await checkAutoCreatePaused()) return
  const cautious = isCloudLoggedIn()
  await db.transaction('rw', db.habits, db.habitResults, async () => {
    // A join (「捨てて合わせる」) may have started since the check above.
    if (joiningBlocksWrites()) return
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
      const keep = records.reduce((best, r) => {
        const d = habitContentScore(r) - habitContentScore(best)
        return d > 0 || (d === 0 && r.habitId < best.habitId) ? r : best
      })
      for (const r of records) {
        if (r.habitId === keep.habitId) continue
        if (cautious) {
          if (habitContentScore(r) > 0) continue
          if ((await db.habitResults.where('habitId').equals(r.habitId).count()) > 0) continue
        }
        toDelete.push(r.habitId)
      }
    }
    if (toDelete.length > 0) {
      await db.habits.bulkDelete(toDelete)
    }

    const filledSlots = new Set(existing.filter((h) => !toDelete.includes(h.habitId)).map((h) => h.sortOrder))
    const toAdd: HabitRecord[] = []
    for (let i = 0; i < limit; i++) {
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
