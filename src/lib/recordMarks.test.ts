import { describe, expect, it } from 'vitest'
import { isContentEmpty, toDailyContent } from './dailyPageDiff'
import { weekdayLabel } from './date'
import { dayContentKind, monthGridMondayFirst, recentDays, recordMarkFor, type DayContentKind } from './recordMarks'
import { computeRoughPeriods, inPeriodLineFor, type PageMark, type ReviewSpan } from './roughPeriods'

// Spec 更新履歴 2026-12-29「◎ 月次ページの記録の印」.
const kind = (raw: unknown) => dayContentKind(toDailyContent(raw))
const ROUGH = { enteredAt: '2026-12-10T10:00:00.000+09:00', enteredLate: false, bedBand: null, wakeBand: null, tags: [], cancelledPlans: null }

describe('dayContentKind', () => {
  it('ひとことだけなら highlightOnly、空白だけのひとことは none', () => {
    expect(kind({ highlight: '散歩した' })).toBe('highlightOnly')
    expect(kind({ highlight: '   ' })).toBe('none')
    expect(kind({})).toBe('none')
  })

  it('ストーリー・体調ログの項目が1つでもあれば filled（カフェイン0杯も入力）', () => {
    expect(kind({ storyEntries: [{ id: 'a', text: '出来事' }] })).toBe('filled')
    expect(kind({ moodScore: 3 })).toBe('filled')
    expect(kind({ caffeineAmount: 0 })).toBe('filled')
    expect(kind({ highlight: 'x', sleepLatencyMin: 10 })).toBe('filled')
    expect(kind({ customFlags: [null, true] })).toBe('filled')
    expect(kind({ customFlags: { 0: false } })).toBe('filled')
  })

  it('就寝・起床だけ、空のフラグ、roughDay だけでは filled にならない', () => {
    expect(kind({ highlight: 'x', bedTime: '23:30', wakeTime: '07:00' })).toBe('highlightOnly')
    expect(kind({ bedTime: '23:30' })).toBe('none')
    expect(kind({ customFlags: [null, null] })).toBe('none')
    expect(kind({ roughDay: ROUGH })).toBe('none')
    expect(kind({ storyEntries: 'not an array' })).toBe('none')
  })

  it('空のページ（isContentEmpty）は必ず none、none 以外は空でない', () => {
    const rows: unknown[] = [{}, { highlight: 'a' }, { moodScore: 2 }, { roughDay: ROUGH }, { bedTime: '23:00' }, { customFlags: [null] }]
    for (const raw of rows) {
      const c = toDailyContent(raw)
      if (isContentEmpty(c)) expect(dayContentKind(c), JSON.stringify(raw)).toBe('none')
      else if (dayContentKind(c) !== 'none') expect(isContentEmpty(c)).toBe(false)
    }
  })
})

describe('recordMarkFor', () => {
  const TODAY = '2026-12-20'
  // 12/10 normal, 12/11–12/12 rough, 12/13 normal, 12/14–12/15 no page, 12/16– normal, today 12/20 rough.
  const pages: PageMark[] = [
    { date: '2026-12-10', rough: false },
    { date: '2026-12-11', rough: true },
    { date: '2026-12-12', rough: true },
    { date: '2026-12-13', rough: false },
    { date: '2026-12-16', rough: false },
    { date: '2026-12-17', rough: false },
    { date: '2026-12-18', rough: false },
    { date: '2026-12-19', rough: false },
    { date: '2026-12-20', rough: true },
  ]
  const periods = computeRoughPeriods(pages, null, TODAY)
  const reviewed: ReviewSpan[] = [{ id: 'r1', periodStart: '2026-12-11', periodEnd: '2026-12-12' }]
  const mark = (date: string, k: DayContentKind, reviews: readonly ReviewSpan[] = reviewed) =>
    recordMarkFor(date, TODAY, k, periods, reviews)

  it('振り返りのない不調期間の日は中身に関係なく rough（ページなしの日も）', () => {
    expect(mark('2026-12-14', 'none')).toBe('rough')
    expect(mark('2026-12-15', 'none')).toBe('rough')
    expect(mark('2026-12-11', 'filled', [])).toBe('rough')
  })

  it('振り返り済みの日は中身を優先し、中身がなければ reviewed', () => {
    expect(mark('2026-12-11', 'filled')).toBe('filled')
    expect(mark('2026-12-11', 'highlightOnly')).toBe('highlightOnly')
    expect(mark('2026-12-12', 'none')).toBe('reviewed')
  })

  it('期間の外はふつうの判定、ページのない日は none', () => {
    expect(mark('2026-12-10', 'filled')).toBe('filled')
    expect(mark('2026-12-13', 'highlightOnly')).toBe('highlightOnly')
    expect(mark('2026-12-01', 'none')).toBe('none')
  })

  it('今日は不調日モードでも rough にしない、未来は future', () => {
    expect(periods.some((p) => p.end === TODAY)).toBe(true)
    expect(mark(TODAY, 'none')).toBe('none')
    expect(mark(TODAY, 'filled')).toBe('filled')
    expect(mark('2026-12-21', 'filled')).toBe('future')
  })

  it('日次ページの1行（inPeriodLineFor）と食い違わない', () => {
    for (let d = 10; d <= 19; d++) {
      const date = `2026-12-${d}`
      const line = inPeriodLineFor(date, periods, reviewed)
      const m = mark(date, 'none')
      expect(m === 'rough', date).toBe(line?.kind === 'open')
      expect(m === 'reviewed', date).toBe(line?.kind === 'reviewed')
    }
  })
})

describe('recentDays', () => {
  it('今日が一番右の7日（月・年またぎ）', () => {
    expect(recentDays('2027-01-02', 7)).toEqual([
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ])
  })
})

describe('monthGridMondayFirst', () => {
  const lead = (m: string) => monthGridMondayFirst(m).filter((d) => d === null).length
  const days = (m: string) => monthGridMondayFirst(m).filter((d) => d !== null)

  it('1日の前に月曜からの空きマスを入れる', () => {
    expect(lead('2026-02')).toBe(6) // 2026-02-01 is a Sunday
    expect(lead('2027-02')).toBe(0) // Monday: exactly 4 rows
    expect(monthGridMondayFirst('2027-02')).toHaveLength(28)
    expect(lead('2026-12')).toBe(1) // Tuesday
  })

  it('閏年と6行になる月', () => {
    expect(days('2028-02')).toHaveLength(29)
    expect(monthGridMondayFirst('2027-08')).toHaveLength(6 + 31) // Sunday start: 6 rows
    expect(days('2027-08')[0]).toBe('2027-08-01')
  })

  it('曜日の見出しと合う', () => {
    const grid = monthGridMondayFirst('2026-12')
    grid.forEach((d, i) => {
      if (d !== null) expect(weekdayLabel(d)).toBe('月火水木金土日'[i % 7])
    })
  })
})
