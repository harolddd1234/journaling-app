import Dexie from 'dexie'
import { describe, expect, it, vi } from 'vitest'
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
    expect(db.verno).toBe(11)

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

// The v10 store layout (= v9 plus nothing), as pre-v11 code declares it.
async function seedV10(name: string, rows: Record<string, unknown>[]): Promise<void> {
  const old = new Dexie(name)
  old.version(10).stores(V9_STORES)
  await old.table('dailyPages').bulkPut(rows)
  old.close()
}

describe('version(11) upgrade: customFlags empty slots undefined -> null', () => {
  it('normalizes every old shape, drops empty arrays, and never throws on junk', async () => {
    const name = 'upgrade-test-11a'
    const page = { highlight: 'x', storyEntries: [], updatedAt: '' }
    await seedV10(name, [
      { ...page, date: '2026-11-01', customFlags: [true, undefined, false, undefined, undefined] },
      { ...page, date: '2026-11-02', customFlags: [undefined, undefined, undefined, undefined, undefined] },
      { ...page, date: '2026-11-03', customFlags: { 0: true, 2: false } },
      { ...page, date: '2026-11-04', customFlags: [true, 'x', 1, null, false, true, true] },
      { ...page, date: '2026-11-05', customFlags: 'junk' },
      { ...page, date: '2026-11-06' },
    ])

    const db = new JournalDB(name)
    await db.open()
    expect(db.verno).toBe(11)
    const get = async (date: string) => (await db.dailyPages.get(date))?.customFlags
    expect(await get('2026-11-01')).toEqual([true, null, false, null, null])
    expect(await get('2026-11-02')).toBeUndefined()
    expect(await get('2026-11-03')).toEqual([true, null, false, null, null])
    expect(await get('2026-11-04')).toEqual([true, null, null, null, false])
    expect(await get('2026-11-05')).toBeUndefined()
    expect(await get('2026-11-06')).toBeUndefined()

    // Upgrade writes must not be queued for cloud sync (spec 2026-12-03).
    const mutationTables = db.tables.filter((t) => t.name.endsWith('_mutations'))
    expect(mutationTables.length).toBeGreaterThan(0)
    for (const t of mutationTables) expect(await t.count(), t.name).toBe(0)
    db.close()
    await Dexie.delete(name)
  })

  // Pre-v11 code may still be cached by the PWA; it must open the v11 DB the
  // addon has touched (extra $-tables included) and read the null-filled rows.
  it('lets v10-only code (no addon) open the upgraded DB', async () => {
    const name = 'upgrade-test-11b'
    await seedV10(name, [{ date: '2026-11-01', highlight: 'a', storyEntries: [], updatedAt: '', customFlags: [true, undefined] }])
    const db = new JournalDB(name)
    await db.open()
    db.close()

    const old = new Dexie(name)
    old.version(10).stores(V9_STORES)
    await old.open()
    expect(old.verno).toBe(10)
    const row = (await old.table('dailyPages').get('2026-11-01')) as { customFlags: unknown[] }
    expect(row.customFlags).toEqual([true, null, null, null, null])
    await old.table('dailyPages').put({ ...row, highlight: 'b' })
    old.close()
    await Dexie.delete(name)
  })
})

describe('cloud sync addon (no DB URL)', () => {
  // The addon swallows its own init errors (console.error) instead of failing
  // the open; an unconfigured addon would also reject the auto-increment key
  // of _importSnapshots, breaking the import's pre-apply backup.
  it('opens without errors, keeps the DB name, and can add an import snapshot', async () => {
    const name = 'cloud-test-1'
    const errors: unknown[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args))
    try {
      const db = new JournalDB(name)
      await db.open()
      expect(db.name).toBe(name)
      await db._importSnapshots.add({ createdAt: '2026-12-03T00:00:00.000Z', envelope: '{}' })
      expect(await db._importSnapshots.count()).toBe(1)
      await new Promise((r) => setTimeout(r, 50))
      expect(errors).toEqual([])
      db.close()
      await Dexie.delete(name)
    } finally {
      spy.mockRestore()
    }
  })
})

// Spec ◎クラウド同期 「DBの版上げ」: once devices sync, an .upgrade() would run
// separately on each device and conflict with sync, so v11 is the last
// version allowed to transform data. Store/index-only versions stay allowed.
describe('no data-transforming upgrade after version(11)', () => {
  type VersionCfg = { _cfg: { version: number; contentUpgrade: unknown } }
  const versions = (new JournalDB('upgrade-guard') as unknown as { _versions: VersionCfg[] })._versions

  it('still detects upgrades (guards against Dexie internals changing)', () => {
    const withUpgrade = versions.filter((v) => v._cfg.contentUpgrade).map((v) => v._cfg.version)
    expect(withUpgrade).toEqual(expect.arrayContaining([10, 11]))
  })

  it('has none above version 11', () => {
    const offending = versions.filter((v) => v._cfg.version > 11 && v._cfg.contentUpgrade).map((v) => v._cfg.version)
    expect(offending).toEqual([])
  })
})
