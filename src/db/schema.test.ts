import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { JournalDB } from './schema'

// The v9 store layout, declared standalone so a DB can be created exactly as
// the previous app version left it.
const V9_STORES = {
  habits: 'habitId, sortOrder',
  monthlyPages: 'monthId',
  dailyPages: 'date',
  habitResults: 'id, date, habitId, [date+habitId]',
  appSettings: 'id',
  _importSnapshots: '++id, createdAt',
  schedulePatterns: 'id',
  scheduleDays: 'date',
}

async function seedV9(name: string, rows: Record<string, unknown>[]): Promise<void> {
  const old = new Dexie(name)
  old.version(9).stores(V9_STORES)
  await old.table('dailyPages').bulkPut(rows)
  old.close()
}

describe('version(10) upgrade: storyEntries string[] -> { id, text }[]', () => {
  it('converts strings, keeps objects, and never throws on junk', async () => {
    const name = 'upgrade-test-1'
    await seedV9(name, [
      { date: '2026-11-01', highlight: 'a', storyEntries: [' one ', '', 'two'], updatedAt: '' },
      { date: '2026-11-02', highlight: 'b', storyEntries: [{ id: 'k', text: 'kept' }, { id: 'k', text: 'dup' }], updatedAt: '' },
      { date: '2026-11-03', highlight: 'c', storyEntries: 'not an array', updatedAt: '' },
      { date: '2026-11-04', highlight: 'd', updatedAt: '' },
      { date: '2026-11-05', highlight: 'e', storyEntries: [null, 3, ['x'], { noText: true }], updatedAt: '' },
    ])

    const db = new JournalDB(name)
    await db.open()
    expect(db.verno).toBe(10)

    const p1 = await db.dailyPages.get('2026-11-01')
    expect(p1?.storyEntries.map((e) => e.text)).toEqual(['one', 'two'])
    expect(p1?.storyEntries.every((e) => typeof e.id === 'string' && e.id !== '')).toBe(true)

    const p2 = await db.dailyPages.get('2026-11-02')
    expect(p2?.storyEntries[0]).toEqual({ id: 'k', text: 'kept' })
    expect(p2?.storyEntries[1].id).not.toBe('k')

    expect((await db.dailyPages.get('2026-11-03'))?.storyEntries).toEqual([])
    expect((await db.dailyPages.get('2026-11-04'))?.storyEntries).toEqual([])
    expect((await db.dailyPages.get('2026-11-05'))?.storyEntries).toEqual([])
    db.close()
    await Dexie.delete(name)
  })

  // Records the Dexie 4 behaviour the design relies on (spec 2026-11-30): code
  // that only knows v9 can still open a v10 DB, so every read/save/import
  // path must accept both shapes.
  it('lets v9-only code open the upgraded DB', async () => {
    const name = 'upgrade-test-2'
    await seedV9(name, [{ date: '2026-11-01', highlight: 'a', storyEntries: ['one'], updatedAt: '' }])
    const db = new JournalDB(name)
    await db.open()
    db.close()

    const old = new Dexie(name)
    old.version(9).stores(V9_STORES)
    await old.open()
    const row = (await old.table('dailyPages').get('2026-11-01')) as { storyEntries: unknown[] }
    expect(typeof row.storyEntries[0]).toBe('object')
    old.close()
    await Dexie.delete(name)
  })
})
