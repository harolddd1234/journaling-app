import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from './schema'
import type { HabitRecord } from './types'

// The real gate never pauses in tests (no DB URL), so stub it here.
const gate = vi.hoisted(() => ({ paused: false, loggedIn: false, joiningNow: false }))
vi.mock('./syncGate', () => ({
  checkAutoCreatePaused: async () => gate.paused,
  isCloudLoggedIn: () => gate.loggedIn,
  joiningBlocksWrites: () => gate.joiningNow,
}))

const { ensureHabitsSeeded } = await import('./habits')
const { ensureDailyMessageForToday } = await import('./appSettings')

function habit(habitId: string, sortOrder: number, name = ''): HabitRecord {
  return { habitId, sortOrder, name, category: '', attackCriteria: '', defenseCriteria: '', active: false }
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  gate.paused = false
  gate.loggedIn = false
  gate.joiningNow = false
})

describe('自動作成の一時停止', () => {
  it('writes nothing while paused, and seeds once resumed', async () => {
    gate.paused = true
    await ensureHabitsSeeded(5)
    await ensureDailyMessageForToday()
    expect(await db.habits.count()).toBe(0)
    expect(await db.appSettings.count()).toBe(0)

    gate.paused = false
    await ensureHabitsSeeded(5)
    await ensureDailyMessageForToday()
    expect(await db.habits.count()).toBe(5)
    expect((await db.appSettings.get('app'))?.lastDailyMessageDate).toBeDefined()
  })

  it('re-checks inside the write: a join that started after the gate check blocks the write (段階④)', async () => {
    // The async gate said "not paused", but by the time the transaction runs
    // 「捨てて合わせる」 has set its mark (and is about to clear the tables).
    gate.joiningNow = true
    await ensureHabitsSeeded(5)
    await ensureDailyMessageForToday()
    expect(await db.habits.count()).toBe(0)
    expect(await db.appSettings.count()).toBe(0)
  })

  it('does not repair duplicates while paused either', async () => {
    await db.habits.bulkPut([habit('a', 0), habit('b', 0)])
    gate.paused = true
    await ensureHabitsSeeded(1)
    expect(await db.habits.count()).toBe(2)
  })
})

describe('duplicate-slot repair', () => {
  it('logged out: keeps the richer row (as before)', async () => {
    await db.habits.bulkPut([habit('a', 0, '読書'), habit('b', 0, '散歩')])
    await db.habits.update('b', { attackCriteria: '30分' })
    await ensureHabitsSeeded(1)
    expect((await db.habits.toArray()).map((h) => h.habitId)).toEqual(['b'])
  })

  it('logged in: deletes only empty, unused rows', async () => {
    gate.loggedIn = true
    await db.habits.bulkPut([habit('a', 0, '読書'), habit('b', 0, '散歩'), habit('c', 0), habit('d', 0)])
    await db.habitResults.put({ id: '2026-12-01_d', date: '2026-12-01', habitId: 'd', status: 'ATTACK' })
    await ensureHabitsSeeded(1)
    // a/b both have content (kept), c is empty and unused (deleted), d is referenced (kept).
    expect((await db.habits.toArray()).map((h) => h.habitId).sort()).toEqual(['a', 'b', 'd'])
  })

  it('picks the same row on every device when scores tie (smallest habitId)', async () => {
    await db.habits.bulkPut([habit('z', 0), habit('m', 0), habit('k', 0)])
    await ensureHabitsSeeded(1)
    expect((await db.habits.toArray()).map((h) => h.habitId)).toEqual(['k'])
  })
})
