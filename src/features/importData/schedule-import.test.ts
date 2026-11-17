import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/schema'
import { buildExportEnvelope, serializeExportEnvelope } from '@/db/export'
import { saveDailyPage } from '@/db/dailyPages'
import type { ScheduleItem } from '@/db/types'
import { resolveIdeal } from '@/lib/schedule'
import { fullSelection, parseImportText } from './importData'
import { applyImport } from './applyImport'

const CURRENT = 9
// 2026-11-16 12:00 local
const NOW = new Date(2026, 10, 16, 12, 0)

function item(id: string, startMin: number, endMin: number, title = id): ScheduleItem {
  return { id, title, startMin, endMin, memo: null, marker: null, centerPin: false }
}
function pattern(id: string, weekdays: number[], items: ScheduleItem[], extra: Record<string, unknown> = {}) {
  return { id, name: id, weekdays, items, createdDate: '2026-11-01', sortOrder: 0, updatedAt: '', ...extra }
}
function parse(data: Record<string, unknown[]>, schemaVersion = CURRENT, exportedAt = NOW.toISOString()) {
  const json = JSON.stringify({ schemaVersion, exportedAt, data })
  return parseImportText(json, json.length, CURRENT, NOW)
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('schedule import', () => {
  it('reads a v8 backup (no schedule tables) without touching existing data', async () => {
    await saveDailyPage('2026-11-01', { highlight: 'keep', storyEntries: [] })
    const before = serializeExportEnvelope(await buildExportEnvelope())
    const parsed = parse({ dailyPages: [{ date: '2026-11-01', highlight: 'keep', storyEntries: [], updatedAt: '' }] }, 8)
    expect(parsed.counts.schedulePatterns).toBe(0)
    expect(parsed.counts.scheduleDays).toBe(0)
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false, today: '2026-11-16' })
    const after = await buildExportEnvelope()
    expect(after.data.dailyPages.map((d) => d.highlight)).toEqual(['keep'])
    expect(after.data.schedulePatterns).toEqual([])
    expect(JSON.parse(before).data.habits).toEqual(after.data.habits)
  })

  it('drops invalid items (past next 5:00 etc.) with a warning and dedupes weekdays', () => {
    const parsed = parse({
      schedulePatterns: [
        pattern('a', [1, 1, 9], [item('ok', 0, 60), item('bad', 1380, 1500)]),
        pattern('b', [1, 2], [], { sortOrder: 1 }),
      ],
      scheduleDays: [],
    })
    expect(parsed.data.schedulePatterns[0].weekdays).toEqual([1])
    expect(parsed.data.schedulePatterns[0].items.map((i) => i.id)).toEqual(['ok'])
    expect(parsed.data.schedulePatterns[1].weekdays).toEqual([2])
    expect(parsed.warnings.length).toBeGreaterThanOrEqual(2)
  })

  it('freezes unfrozen past days in the file with the file patterns', () => {
    const parsed = parse({
      schedulePatterns: [pattern('a', [0, 1, 2, 3, 4, 5, 6], [item('x', 0, 60)])],
      scheduleDays: [
        { date: '2026-11-10', patternId: null, patternName: null, idealSnapshot: null, actual: [], updatedAt: '' },
        { date: '2026-11-16', patternId: null, patternName: null, idealSnapshot: null, actual: [], updatedAt: '' },
      ],
    })
    const [past, today] = parsed.data.scheduleDays
    expect(past.idealSnapshot).toEqual([item('x', 0, 60)])
    expect(today.idealSnapshot).toBeNull()
  })

  it('never overwrites a locally frozen day with an unfrozen file row', async () => {
    await db.scheduleDays.put({
      date: '2026-11-20', patternId: 'l', patternName: 'local', idealSnapshot: [item('l', 0, 30)], actual: [], updatedAt: '',
    })
    const actual = [{ ...item('a', 0, 30), idealItemId: null }]
    const parsed = parse({
      schedulePatterns: [],
      scheduleDays: [{ date: '2026-11-20', patternId: null, patternName: null, idealSnapshot: null, actual, updatedAt: '' }],
    })
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false, today: '2026-11-16' })
    const day = await db.scheduleDays.get('2026-11-20')
    expect(day!.patternName).toBe('local')
    expect(day!.actual).toEqual(actual)
  })

  it('importing patterns freezes local past days first and takes over clashing weekdays', async () => {
    await db.schedulePatterns.put(pattern('local', [1, 3], [item('old', 0, 60)]))
    const parsed = parse({ schedulePatterns: [pattern('imp', [1], [item('new', 0, 60)])], scheduleDays: [] })
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false, today: '2026-11-16' })

    expect((await db.schedulePatterns.get('local'))!.weekdays).toEqual([3])
    const patterns = await db.schedulePatterns.toArray()
    const pastMonday = resolveIdeal('2026-11-09', await db.scheduleDays.get('2026-11-09'), patterns)
    expect(pastMonday.items[0].id).toBe('old')
    expect(resolveIdeal('2026-11-16', await db.scheduleDays.get('2026-11-16'), patterns).items[0].id).toBe('new')
  })
})
