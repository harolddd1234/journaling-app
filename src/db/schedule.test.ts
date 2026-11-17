import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/schema'
import type { ScheduleItem, SchedulePatternRecord } from '@/db/types'
import { resolveIdeal } from '@/lib/schedule'
import {
  commitPatternChanges,
  deleteActualItem,
  FutureDateError,
  revertDayToAuto,
  saveActualItem,
  switchDayPattern,
} from './schedule'

const TODAY = '2026-11-16'

function item(id: string, startMin: number, endMin: number, title = id): ScheduleItem {
  return { id, title, startMin, endMin, memo: null, marker: null, centerPin: false }
}
function pattern(id: string, weekdays: number[], items: ScheduleItem[], sortOrder = 0): SchedulePatternRecord {
  return { id, name: id, weekdays, items, createdDate: '2026-11-09', sortOrder, updatedAt: '' }
}

async function idealOf(date: string) {
  const [day, patterns] = await Promise.all([db.scheduleDays.get(date), db.schedulePatterns.toArray()])
  return resolveIdeal(date, day, patterns)
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('commitPatternChanges', () => {
  it('editing a pattern keeps past ideals (even days without actuals) and updates today', async () => {
    await db.schedulePatterns.put(pattern('p', [0, 1, 2, 3, 4, 5, 6], [item('x', 0, 60, '勉強')]))
    await commitPatternChanges(TODAY, (cur) => cur.map((p) => ({ ...p, items: [item('x', 0, 60, '仕事')] })))

    expect((await idealOf('2026-11-15')).items[0].title).toBe('勉強')
    expect((await idealOf('2026-11-09')).items[0].title).toBe('勉強')
    expect((await idealOf(TODAY)).items[0].title).toBe('仕事')
    expect((await idealOf('2026-11-20')).items[0].title).toBe('仕事')
  })

  it('delete, rename and weekday moves leave past days unchanged', async () => {
    await db.schedulePatterns.bulkPut([pattern('a', [1], [item('x', 0, 60)]), pattern('b', [2], [], 1)])
    await commitPatternChanges(TODAY, (cur) =>
      cur.filter((p) => p.id !== 'a').map((p) => ({ ...p, name: 'renamed', weekdays: [1, 2] })),
    )
    const pastMonday = await idealOf('2026-11-09')
    expect(pastMonday.patternName).toBe('a')
    expect(pastMonday.items).toHaveLength(1)
    expect(await db.schedulePatterns.get('a')).toBeUndefined()
    expect((await idealOf(TODAY)).patternName).toBe('renamed')
  })

  it('a weekday claimed by the first pattern is removed from later ones', async () => {
    await db.schedulePatterns.bulkPut([pattern('a', [1], []), pattern('b', [], [], 1)])
    await commitPatternChanges(TODAY, (cur) => {
      const b = { ...cur.find((p) => p.id === 'b')!, weekdays: [1] }
      return [b, ...cur.filter((p) => p.id !== 'b')]
    })
    expect((await db.schedulePatterns.get('a'))!.weekdays).toEqual([])
    expect((await db.schedulePatterns.get('b'))!.weekdays).toEqual([1])
  })
})

describe('day operations', () => {
  it('manual switch freezes the current items; revert only for today/future', async () => {
    await db.schedulePatterns.put(pattern('p', [], [item('x', 0, 60)]))
    await switchDayPattern('2026-11-14', 'p')
    await switchDayPattern(TODAY, 'p')
    await commitPatternChanges(TODAY, (cur) => cur.map((p) => ({ ...p, items: [] })))
    expect((await idealOf(TODAY)).items).toHaveLength(1)

    await revertDayToAuto('2026-11-14', TODAY)
    expect((await db.scheduleDays.get('2026-11-14'))!.idealSnapshot).toHaveLength(1)
    await revertDayToAuto(TODAY, TODAY)
    expect((await db.scheduleDays.get(TODAY))!.idealSnapshot).toBeNull()
  })

  it('refuses actuals on future days', async () => {
    const a = { ...item('a', 0, 60), idealItemId: null }
    await expect(saveActualItem('2026-11-17', a, TODAY)).rejects.toBeInstanceOf(FutureDateError)
    expect(await db.scheduleDays.count()).toBe(0)
    await saveActualItem(TODAY, a, TODAY)
    await saveActualItem('2026-01-01', a, TODAY)
    expect(await db.scheduleDays.count()).toBe(2)
  })

  it('upserts and deletes by id without losing other items', async () => {
    const a = { ...item('a', 0, 60), idealItemId: null }
    const b = { ...item('b', 60, 90), idealItemId: 'x' }
    await Promise.all([saveActualItem(TODAY, a, TODAY), saveActualItem(TODAY, b, TODAY)])
    await saveActualItem(TODAY, { ...a, startMin: 120, endMin: 180 }, TODAY)
    let day = await db.scheduleDays.get(TODAY)
    expect(day!.actual.map((x) => [x.id, x.startMin])).toEqual([
      ['a', 120],
      ['b', 60],
    ])
    await deleteActualItem(TODAY, 'a', TODAY)
    day = await db.scheduleDays.get(TODAY)
    expect(day!.actual.map((x) => x.id)).toEqual(['b'])
  })
})
