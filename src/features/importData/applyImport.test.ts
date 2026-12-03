import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/schema'
import { fullSelection, parseImportText } from './importData'
import { applyImport, previewImportDiff } from './applyImport'

const CURRENT = 6

function withDefaults(d: Partial<Record<string, unknown[]>>): Record<string, unknown[]> {
  return { habits: [], monthlyPages: [], dailyPages: [], habitResults: [], appSettings: [], ...d }
}

function makeParsed(d: Partial<Record<string, unknown[]>>) {
  const json = JSON.stringify({ schemaVersion: CURRENT, exportedAt: '2026-09-04T00:00:00.000Z', data: withDefaults(d) })
  return parseImportText(json, json.length, CURRENT)
}

function habit(id: string) {
  return { habitId: id, sortOrder: 0, name: '', category: '', attackCriteria: '', defenseCriteria: '', active: true }
}
function daily(date: string, highlight = 'x') {
  return { date, highlight, gratitudeNotes: [], storyEntries: [], updatedAt: '' }
}
function hr(date: string, habitId: string) {
  return { date, habitId, status: 'ATTACK' }
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('applyImport', () => {
  it('writes selected rows and reports create counts', async () => {
    const parsed = makeParsed({ habits: [habit('h1')], dailyPages: [daily('2026-08-01'), daily('2026-08-02')] })
    const res = await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false })
    expect(res.applied.dailyPages).toEqual({ create: 2, update: 0, total: 2 })
    expect(await db.dailyPages.count()).toBe(2)
    expect(await db.habits.count()).toBe(1)
  })

  it('overwrites a matching row and counts it as an update', async () => {
    await db.dailyPages.put({ ...daily('2026-08-01', 'old'), customFlags: undefined })
    const parsed = makeParsed({ dailyPages: [daily('2026-08-01', 'new'), daily('2026-08-02', 'z')] })
    const res = await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false })
    expect(res.applied.dailyPages).toEqual({ create: 1, update: 1, total: 2 })
    expect((await db.dailyPages.get('2026-08-01'))?.highlight).toBe('new')
  })

  it('applies the date range only to dailyPages / habitResults', async () => {
    const parsed = makeParsed({
      habits: [habit('h1')],
      dailyPages: [daily('2026-08-01'), daily('2026-08-10'), daily('2026-08-20')],
    })
    const res = await applyImport({
      parsed,
      selection: fullSelection(),
      range: { start: '2026-08-05', end: '2026-08-15' },
      makeBackup: false,
    })
    expect(res.applied.dailyPages.total).toBe(1)
    expect(await db.dailyPages.count()).toBe(1)
    expect(await db.habits.count()).toBe(1)
  })

  it('leaves local rows absent from the file untouched', async () => {
    await db.dailyPages.put(daily('2026-07-01', 'keep'))
    const parsed = makeParsed({ dailyPages: [daily('2026-08-01')] })
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false })
    expect(await db.dailyPages.get('2026-07-01')).toBeDefined()
    expect(await db.dailyPages.count()).toBe(2)
  })

  it('previewImportDiff matches what applyImport writes', async () => {
    await db.habitResults.put({ id: '2026-08-01_h1', date: '2026-08-01', habitId: 'h1', status: 'DEFENSE' })
    const parsed = makeParsed({ habitResults: [hr('2026-08-01', 'h1'), hr('2026-08-02', 'h1')] })
    const pre = await previewImportDiff(parsed, fullSelection(), null)
    expect(pre.habitResults).toEqual({ create: 1, update: 1, total: 2 })
    const res = await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false })
    expect(res.applied.habitResults).toEqual(pre.habitResults)
  })

  it('keeps only the most recent snapshots when makeBackup is on', async () => {
    const parsed = makeParsed({ dailyPages: [daily('2026-08-01')] })
    for (let i = 0; i < 3; i++) {
      await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: true })
    }
    expect(await db._importSnapshots.count()).toBe(2)
  })

  // The cloud-sync addon stamps owner/realmId on every put, even with no DB
  // URL and nobody logged in. Rows written through it (not hand-made ones)
  // must come out of the pre-import backup without them.
  it('keeps cloud-sync fields out of the pre-import backup', async () => {
    await db.dailyPages.put(daily('2026-07-01', 'keep'))
    expect(Object.keys((await db.dailyPages.get('2026-07-01'))!)).toContain('owner')
    const parsed = makeParsed({ dailyPages: [daily('2026-08-01')] })
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: true })
    const snapshot = (await db._importSnapshots.toArray())[0]
    const backedUp = JSON.parse(snapshot.envelope).data.dailyPages[0]
    expect(backedUp.highlight).toBe('keep')
    expect(Object.keys(backedUp)).not.toContain('owner')
    expect(Object.keys(backedUp)).not.toContain('realmId')
  })

  it('rolls back every table when one write fails mid-transaction', async () => {
    const parsed = makeParsed({ habits: [habit('h1')], dailyPages: [daily('2026-08-01')] })
    // habitResults rows are written after habits+dailyPages; a row with no
    // primary key makes bulkPut throw, which must abort the whole import.
    ;(parsed.data.habitResults as unknown[]).push({ date: '2026-08-01', habitId: 'h1', status: 'ATTACK' })
    await expect(
      applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false }),
    ).rejects.toThrow()
    expect(await db.habits.count()).toBe(0)
    expect(await db.dailyPages.count()).toBe(0)
  })
})
