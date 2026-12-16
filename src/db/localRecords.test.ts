import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { clearSyncedTables, summarizeLocalRecords } from './localRecords'
import { ensureHabitsSeeded } from './habits'
import { ensureDailyMessageForToday, updateAppSettings } from './appSettings'
import { saveBackup, SNAPSHOT_KEEP } from './export'
import type { HabitRecord } from './types'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

function habit(over: Partial<HabitRecord>): HabitRecord {
  return { habitId: 'h', sortOrder: 0, name: '', category: '', attackCriteria: '', defenseCriteria: '', active: false, ...over }
}

describe('summarizeLocalRecords', () => {
  it('empty habit slots, the daily message and default settings are not records', async () => {
    await ensureHabitsSeeded(5)
    await ensureDailyMessageForToday()
    expect(await summarizeLocalRecords()).toEqual({
      hasRecords: false,
      dailyCount: 0,
      latestDate: undefined,
      hasOtherRecords: false,
    })
  })

  it('counts daily pages with the latest date', async () => {
    await db.dailyPages.bulkPut([{ date: '2026-12-01' }, { date: '2026-12-07' }, { date: '2026-11-30' }] as never)
    expect(await summarizeLocalRecords()).toMatchObject({ hasRecords: true, dailyCount: 3, latestDate: '2026-12-07' })
  })

  it('a habit with only a category, or a changed setting, is a record', async () => {
    await db.habits.put(habit({ category: '健康' }))
    expect(await summarizeLocalRecords()).toMatchObject({ hasRecords: true, hasOtherRecords: true, dailyCount: 0 })
    await db.habits.clear()
    await updateAppSettings({ sleepWakeTimeThreshold: '06:30' })
    expect((await summarizeLocalRecords()).hasRecords).toBe(true)
  })

  it('monthly pages and schedule rows count', async () => {
    await db.monthlyPages.upsert('2026-12', { topGoalIds: [] })
    expect((await summarizeLocalRecords()).hasOtherRecords).toBe(true)
  })
})

describe('clearSyncedTables', () => {
  it('empties the synced tables and keeps the in-app snapshots', async () => {
    await db.dailyPages.put({ date: '2026-12-01' } as never)
    await db.habits.put(habit({ name: '読書' }))
    await db.monthlyPages.upsert('2026-12', { topGoalIds: [] })
    await updateAppSettings({ habitTrackerLimit: 3 })
    await saveBackup({ download: false })
    await clearSyncedTables()
    for (const name of ['habits', 'monthlyPages', 'dailyPages', 'habitResults', 'appSettings', 'schedulePatterns', 'scheduleDays', 'readingNotes', 'pvtSessions']) {
      expect(await db.table(name).count()).toBe(0)
    }
    expect(await db._importSnapshots.count()).toBe(1)
  })
})

describe('saveBackup', () => {
  it('keeps the newest snapshots only', async () => {
    for (let i = 0; i < SNAPSHOT_KEEP + 2; i++) await saveBackup({ download: false })
    expect(await db._importSnapshots.count()).toBe(SNAPSHOT_KEEP)
  })
})
