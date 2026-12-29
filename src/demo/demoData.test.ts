import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildDemoData, DEMO_DAYS } from './demoData'
import { installDemoSeed } from './install'
import { EXPORT_TABLE_NAMES } from '@/db/export'
import { JournalDB } from '@/db/schema'
import { parseImportText } from '@/features/importData/importData'
import { addDays } from '@/lib/date'
import { isContentEmpty, toDailyContent } from '@/lib/dailyPageDiff'
import { dayContentKind, recentDays, recordMarkFor } from '@/lib/recordMarks'
import { computeRoughPeriods, uncoveredChunks } from '@/lib/roughPeriods'

// Spec 更新履歴「◎ ポートフォリオ用のデモ版」: テスト
const TODAY = '2026-12-20'

describe('buildDemoData', () => {
  // 不調日モードと振り返り (2026-12-29): only the made-up examples, on any day.
  it('has exactly the two example periods: one reviewed, one left to review', () => {
    for (const today of [TODAY, '2027-03-01', '2027-07-15']) {
      const data = buildDemoData(today)
      const marks = data.dailyPages
        .filter((p) => !isContentEmpty(toDailyContent(p)))
        .map((p) => ({ date: p.date, rough: p.roughDay !== undefined }))
      const periods = computeRoughPeriods(marks, null, today)
      expect(periods.map((p) => [p.start, p.end, p.hasRough]), today).toEqual([
        [addDays(today, -10), addDays(today, -9), true],
        [addDays(today, -5), addDays(today, -4), false],
      ])
      expect(uncoveredChunks(periods[0], data.recoveryReviews)).toEqual([])
      expect(uncoveredChunks(periods[1], data.recoveryReviews)).toHaveLength(1)
    }
  })

  // 月次ページの記録の印 (2026-12-29): every kind of mark shows in the last 2 weeks.
  it('shows all five monthly marks within the last 14 days', () => {
    for (const today of [TODAY, '2027-03-01', '2027-07-15']) {
      const data = buildDemoData(today)
      const contents = data.dailyPages.map((p) => ({ date: p.date, c: toDailyContent(p) })).filter((x) => !isContentEmpty(x.c))
      const periods = computeRoughPeriods(
        contents.map((x) => ({ date: x.date, rough: x.c.roughDay !== undefined })),
        null,
        today,
      )
      const kinds = new Map(contents.map((x) => [x.date, dayContentKind(x.c)]))
      const marks = recentDays(today, 14).map((d) =>
        recordMarkFor(d, today, kinds.get(d) ?? 'none', periods, data.recoveryReviews),
      )
      expect(new Set(marks), today).toEqual(new Set(['filled', 'highlightOnly', 'rough', 'reviewed', 'none']))
    }
  })

  it('is deterministic for the same day (ids and timestamps included)', () => {
    expect(JSON.stringify(buildDemoData(TODAY))).toBe(JSON.stringify(buildDemoData(TODAY)))
  })

  it('puts at least one row in every exported table', () => {
    const data = buildDemoData(TODAY)
    for (const name of EXPORT_TABLE_NAMES) {
      expect(data[name].length, name).toBeGreaterThan(0)
    }
  })

  it('covers the last 60 days, leaves today empty and has no gap in the last 2 days (no 「しばらく空きました」 banner)', () => {
    const dates = buildDemoData(TODAY).dailyPages.map((p) => p.date)
    expect(dates).not.toContain(TODAY)
    expect(dates).toContain(addDays(TODAY, -1))
    expect(dates).toContain(addDays(TODAY, -2))
    expect(dates.every((d) => d >= addDays(TODAY, -DEMO_DAYS) && d < TODAY)).toBe(true)
    // A few natural gaps, but most days are filled.
    expect(dates.length).toBeGreaterThan(DEMO_DAYS * 0.8)
  })

  it('moves with the day it is opened', () => {
    const later = buildDemoData('2027-03-05').dailyPages.map((p) => p.date)
    expect(later).toContain('2027-03-04')
    expect(later.every((d) => d < '2027-03-05')).toBe(true)
  })

  it('has enough reaction tests for the 9-session comparison, the first 3 as practice', () => {
    const sessions = buildDemoData(TODAY).pvtSessions
    expect(sessions.length).toBeGreaterThanOrEqual(10)
    expect(sessions.filter((s) => s.isPractice)).toHaveLength(3)
    const sorted = [...sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    expect(sorted.slice(0, 3).every((s) => s.isPractice)).toBe(true)
  })

  it('passes the import validation with no warning and no change', () => {
    const data = buildDemoData(TODAY)
    const text = JSON.stringify({ schemaVersion: 14, exportedAt: `${TODAY}T00:00:00.000Z`, data })
    const parsed = parseImportText(text, text.length, 14, new Date(`${TODAY}T12:00:00`))
    expect(parsed.warnings).toEqual([])
    // Round-trips through JSON (drops undefined keys) before comparing. The
    // import freezes every schedule day before the file's export day
    // (computeFreezes), an import-only step: in the app a past day stays
    // unfrozen until a pattern changes, so those two fields are left out.
    const expected = JSON.parse(JSON.stringify(data))
    const unfreeze = (d: { idealSnapshot: unknown; updatedAt: string }) => ({ ...d, idealSnapshot: null, updatedAt: '' })
    expect({ ...parsed.data, scheduleDays: parsed.data.scheduleDays.map(unfreeze) }).toEqual({
      ...expected,
      scheduleDays: expected.scheduleDays.map(unfreeze),
    })
  })
})

describe('buildDemoData across time zones', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('gives the same dates in Tokyo and Los Angeles, and each test date matches its local start time', () => {
    const byZone = ['Asia/Tokyo', 'America/Los_Angeles'].map((tz) => {
      // Node re-reads TZ when it changes, so Date uses the new zone.
      vi.stubEnv('TZ', tz)
      const data = buildDemoData(TODAY)
      for (const s of data.pvtSessions) expect(s.startedAt.slice(0, 10)).toBe(s.date)
      return {
        daily: data.dailyPages.map((p) => p.date),
        pvt: data.pvtSessions.map((s) => s.date),
        schedule: data.scheduleDays.map((d) => d.date),
      }
    })
    expect(byZone[0]).toEqual(byZone[1])
  })
})

describe('installDemoSeed', () => {
  it('seeds a new DB once, while it is created', async () => {
    const name = 'demo-seed-test'
    const db = new JournalDB(name)
    installDemoSeed(db, () => TODAY)
    await db.open()
    const expected = buildDemoData(TODAY)
    for (const table of EXPORT_TABLE_NAMES) {
      expect(await db.table(table).count(), table).toBe(expected[table].length)
    }
    db.close()

    // Opening the existing DB again does not seed a second time.
    const again = new JournalDB(name)
    installDemoSeed(again, () => '2027-01-31')
    await again.open()
    expect(await again.dailyPages.count()).toBe(expected.dailyPages.length)
    expect(await again.dailyPages.get('2027-01-30')).toBeUndefined()
    await again.delete()
  })
})
