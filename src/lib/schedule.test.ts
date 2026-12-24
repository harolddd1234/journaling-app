import { describe, expect, it } from 'vitest'
import type { ScheduleDayRecord, ScheduleItem, SchedulePatternRecord } from '@/db/types'
import {
  blockContent,
  clampMovedStart,
  computeFreezes,
  dedupeWeekdays,
  endFor,
  endOptions,
  formatMin,
  formatRange,
  gestureReducer,
  isRealDate,
  layoutLanes,
  minutesIntoScheduleDay,
  resolveIdeal,
  sanitizeActualItem,
  sanitizeScheduleItem,
  scheduleDateOf,
  snapStart,
  swipeDirection,
  weekdayOf,
  type GestureState,
} from './schedule'

function item(id: string, startMin: number, endMin: number, title = id): ScheduleItem {
  return { id, title, startMin, endMin, memo: null, marker: null, centerPin: false }
}
function pattern(id: string, weekdays: number[], items: ScheduleItem[], createdDate = '2026-01-01', sortOrder = 0): SchedulePatternRecord {
  return { id, name: id, weekdays, items, createdDate, sortOrder, updatedAt: '' }
}

describe('time helpers', () => {
  it('4:59 belongs to the previous day, 5:00 to the new one', () => {
    expect(scheduleDateOf(new Date(2026, 10, 17, 4, 59))).toBe('2026-11-16')
    expect(scheduleDateOf(new Date(2026, 10, 17, 5, 0))).toBe('2026-11-17')
    expect(scheduleDateOf(new Date(2026, 10, 17, 23, 59))).toBe('2026-11-17')
  })

  it('minutesIntoScheduleDay wraps past midnight', () => {
    expect(minutesIntoScheduleDay(new Date(2026, 10, 17, 5, 0))).toBe(0)
    expect(minutesIntoScheduleDay(new Date(2026, 10, 17, 1, 30))).toBe(20 * 60 + 30)
  })

  it('formats times after midnight with 翌', () => {
    expect(formatMin(0)).toBe('5:00')
    expect(formatMin(1080)).toBe('23:00')
    expect(formatMin(1260)).toBe('翌2:00')
    expect(formatMin(1440)).toBe('翌5:00')
    // 23:00-翌2:00 is one continuous item (start < end)
    expect(formatRange(1080, 1260)).toBe('23:00–翌2:00')
  })

  it('weekdayOf uses local dates', () => {
    expect(weekdayOf('2026-11-16')).toBe(1) // Monday
    expect(weekdayOf('2026-11-15')).toBe(0)
  })

  it('isRealDate rejects impossible dates', () => {
    expect(isRealDate('2026-02-29')).toBe(false)
    expect(isRealDate('2028-02-29')).toBe(true)
    expect(isRealDate('2026-13-01')).toBe(false)
  })

  it('snaps and clamps starts, ends and moves', () => {
    expect(snapStart(95)).toBe(90)
    expect(snapStart(-10)).toBe(0)
    expect(snapStart(1439)).toBe(1410)
    expect(endFor(1410, 60)).toBe(1440) // capped at next 5:00
    expect(endFor(600, 120)).toBe(720)
    expect(clampMovedStart(1380, 1440, 60)).toBe(1380) // can't go past next 5:00
    expect(clampMovedStart(0, 60, -90)).toBe(0)
    expect(endOptions(1380)).toEqual([1410, 1440])
  })
})

describe('validation', () => {
  it('drops items past next 5:00, off-grid, empty title or reversed', () => {
    expect(sanitizeScheduleItem(item('a', 1380, 1470))).toBeNull()
    expect(sanitizeScheduleItem(item('a', 15, 60))).toBeNull()
    expect(sanitizeScheduleItem(item('a', 60, 60))).toBeNull()
    expect(sanitizeScheduleItem(item('a', 0, 60, '  '))).toBeNull()
    expect(sanitizeScheduleItem(item('a', 1080, 1260))).toEqual(item('a', 1080, 1260))
  })

  it('coerces marker / memo / idealItemId', () => {
    expect(sanitizeActualItem({ ...item('a', 0, 30), marker: 'green', memo: '', idealItemId: 7 })).toEqual({
      ...item('a', 0, 30),
      idealItemId: null,
    })
  })

  it('dedupeWeekdays keeps the first owner', () => {
    const r = dedupeWeekdays([pattern('a', [1, 2], []), pattern('b', [2, 3], [])])
    expect(r.patterns.map((p) => p.weekdays)).toEqual([[1, 2], [3]])
    expect(r.removed).toBe(1)
  })
})

describe('resolveIdeal', () => {
  const weekday = pattern('w', [1, 2, 3, 4, 5], [item('x', 0, 60)], '2026-11-01')

  it('prefers the snapshot', () => {
    const day: ScheduleDayRecord = {
      date: '2026-11-16', patternId: 'old', patternName: '旧', idealSnapshot: [item('y', 0, 30)], actual: [], updatedAt: '',
    }
    expect(resolveIdeal('2026-11-16', day, [weekday]).items[0].id).toBe('y')
  })

  it('applies by weekday only from the pattern creation day', () => {
    expect(resolveIdeal('2026-11-16', undefined, [weekday]).patternId).toBe('w')
    expect(resolveIdeal('2026-10-26', undefined, [weekday]).source).toBe('none') // Monday before creation
    expect(resolveIdeal('2026-11-15', undefined, [weekday]).source).toBe('none') // Sunday
  })

  it('is deterministic when weekdays overlap', () => {
    const a = pattern('a', [1], [], '2026-01-01', 1)
    const b = pattern('b', [1], [], '2026-01-01', 0)
    expect(resolveIdeal('2026-11-16', undefined, [a, b]).patternId).toBe('b')
    expect(resolveIdeal('2026-11-16', undefined, [b, a]).patternId).toBe('b')
  })
})

describe('computeFreezes', () => {
  const p = pattern('w', [0, 1, 2, 3, 4, 5, 6], [item('x', 0, 60)], '2026-11-10')

  it('freezes every past day up to lastDate, including days without records', () => {
    const rows = computeFreezes([], [p], '2026-11-12', 'now')
    expect(rows.map((r) => r.date)).toEqual(['2026-11-10', '2026-11-11', '2026-11-12'])
    expect(rows[0].idealSnapshot).toEqual([item('x', 0, 60)])
    expect(rows[0].patternName).toBe('w')
  })

  it('keeps existing actuals and does not touch frozen days (idempotent)', () => {
    const actual = [{ ...item('a', 0, 30), idealItemId: null }]
    const days: ScheduleDayRecord[] = [
      { date: '2026-11-11', patternId: null, patternName: null, idealSnapshot: null, actual, updatedAt: '' },
      { date: '2026-11-12', patternId: null, patternName: null, idealSnapshot: [], actual: [], updatedAt: '' },
    ]
    const rows = computeFreezes(days, [p], '2026-11-12', 'now')
    expect(rows.map((r) => r.date)).toEqual(['2026-11-10', '2026-11-11'])
    expect(rows[1].actual).toBe(actual)
    const merged = [...days.filter((d) => d.idealSnapshot !== null), ...rows]
    expect(computeFreezes(merged, [p], '2026-11-12', 'now')).toEqual([])
  })

  it('snapshot is a copy (later pattern edits cannot leak in)', () => {
    const rows = computeFreezes([], [p], '2026-11-10', 'now')
    p.items[0].title = 'changed'
    expect(rows[0].idealSnapshot![0].title).toBe('x')
    p.items[0].title = 'x'
  })

  it('never walks before 2020-01-01', () => {
    const old = pattern('o', [], [], '1900-01-01')
    expect(computeFreezes([], [old], '2020-01-02', 'now')).toHaveLength(2)
  })
})

describe('layoutLanes', () => {
  it('back-to-back items do not overlap', () => {
    const m = layoutLanes([item('a', 0, 60), item('b', 60, 120)])
    expect(m.get('a')).toEqual({ lane: 0, lanes: 1 })
    expect(m.get('b')).toEqual({ lane: 0, lanes: 1 })
  })

  it('splits a transitive cluster and reuses freed lanes', () => {
    const m = layoutLanes([item('a', 0, 120), item('b', 30, 60), item('c', 90, 150), item('d', 300, 330)])
    expect(m.get('a')).toEqual({ lane: 0, lanes: 2 })
    expect(m.get('b')).toEqual({ lane: 1, lanes: 2 })
    expect(m.get('c')).toEqual({ lane: 1, lanes: 2 })
    expect(m.get('d')).toEqual({ lane: 0, lanes: 1 })
  })
})

describe('gestureReducer', () => {
  const idle: GestureState = { kind: 'idle' }

  it('press and release without moving is a tap', () => {
    const [s1] = gestureReducer(idle, { type: 'down', x: 0, y: 0, itemId: 'a' }, true)
    expect(gestureReducer(s1, { type: 'up' }, true)[1]).toEqual({ type: 'tap', itemId: 'a' })
  })

  it('moving before the timer cancels (scroll)', () => {
    const [s1] = gestureReducer(idle, { type: 'down', x: 0, y: 0, itemId: null }, true)
    const [s2] = gestureReducer(s1, { type: 'move', x: 0, y: 20 }, true)
    expect(gestureReducer(s2, { type: 'up' }, true)[1]).toEqual({ type: 'none' })
  })

  it('long press on an item drags and drops with the last offset', () => {
    let [s] = gestureReducer(idle, { type: 'down', x: 0, y: 100, itemId: 'a' }, true)
    let e
    ;[s, e] = gestureReducer(s, { type: 'timer' }, true)
    expect(e).toEqual({ type: 'dragStart', itemId: 'a' })
    ;[s] = gestureReducer(s, { type: 'move', x: 3, y: 160 }, true)
    ;[, e] = gestureReducer(s, { type: 'up' }, true)
    expect(e).toEqual({ type: 'drop', itemId: 'a', dy: 60 })
  })

  it('long press without drag permission does nothing on items', () => {
    let [s] = gestureReducer(idle, { type: 'down', x: 0, y: 0, itemId: 'a' }, false)
    ;[s] = gestureReducer(s, { type: 'timer' }, false)
    expect(gestureReducer(s, { type: 'up' }, false)[1]).toEqual({ type: 'none' })
  })

  it('swipe needs mostly-horizontal movement', () => {
    expect(swipeDirection(-80, 10)).toBe(1)
    expect(swipeDirection(80, 10)).toBe(-1)
    expect(swipeDirection(80, 70)).toBe(0)
    expect(swipeDirection(40, 0)).toBe(0)
  })
})

describe('blockContent', () => {
  const memo = (d: number, fit: 'height' | 'dayView', compact = false) => blockContent(d, compact, true, fit)

  it('shows the time from 45 minutes', () => {
    expect(blockContent(44, false, false, 'height').showTime).toBe(false)
    expect(blockContent(45, false, false, 'height').showTime).toBe(true)
    expect(blockContent(200, true, false, 'height').showTime).toBe(false)
  })

  it('fits memo lines to the height in the pattern view', () => {
    expect(memo(30, 'height')).toEqual({ showTime: false, memoLines: 0, memoMark: 'icon' })
    expect(memo(52, 'height').memoLines).toBe(0)
    expect(memo(53, 'height').memoLines).toBe(1)
    expect(memo(60, 'height')).toEqual({ showTime: true, memoLines: 1, memoMark: null })
    expect(memo(68, 'height').memoLines).toBe(1)
    expect(memo(69, 'height').memoLines).toBe(2)
    expect(memo(84, 'height').memoLines).toBe(2)
    expect(memo(85, 'height').memoLines).toBe(3)
    expect(memo(600, 'height').memoLines).toBe(3)
  })

  it('keeps the day view at 75 minutes and up', () => {
    expect(memo(60, 'dayView')).toEqual({ showTime: true, memoLines: 0, memoMark: 'icon' })
    expect(memo(90, 'dayView')).toEqual({ showTime: true, memoLines: 3, memoMark: null })
  })

  it('marks hidden memos with the corner on compact blocks', () => {
    expect(memo(120, 'height', true)).toEqual({ showTime: false, memoLines: 0, memoMark: 'corner' })
    expect(memo(120, 'dayView', true).memoMark).toBe('corner')
  })

  it('has no mark without a memo', () => {
    expect(blockContent(30, false, false, 'height').memoMark).toBeNull()
    expect(blockContent(30, true, false, 'dayView').memoMark).toBeNull()
  })
})
