import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/schema'
import { calendarDayDiff } from '@/lib/date'
import { getDaysSinceLastHighlight, saveDailyPage } from './dailyPages'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('calendarDayDiff', () => {
  it('counts whole calendar days between two YYYY-MM-DD strings', () => {
    expect(calendarDayDiff('2026-09-01', '2026-09-01')).toBe(0)
    expect(calendarDayDiff('2026-09-01', '2026-09-03')).toBe(2)
    expect(calendarDayDiff('2026-08-31', '2026-09-03')).toBe(3)
  })
})

describe('getDaysSinceLastHighlight (soft-reminder input)', () => {
  it('returns null when no day has a highlight', async () => {
    expect(await getDaysSinceLastHighlight('2026-09-04')).toBeNull()
  })

  it('ignores rows saved from gratitude/mood alone (no highlight text)', async () => {
    await saveDailyPage('2026-09-02', { highlight: '', moodScore: 3 })
    expect(await getDaysSinceLastHighlight('2026-09-04')).toBeNull()
  })

  it('reports the calendar-day gap from the most recent highlighted day', async () => {
    await saveDailyPage('2026-09-01', { highlight: 'wrote it' })
    // gap 2: banner stays hidden ((days - 1) = 1 < REMINDER_THRESHOLD_DAYS)
    expect(await getDaysSinceLastHighlight('2026-09-03')).toBe(2)
    // gap 3: banner shows ((days - 1) = 2 >= REMINDER_THRESHOLD_DAYS)
    expect(await getDaysSinceLastHighlight('2026-09-04')).toBe(3)
  })

  it('uses the latest highlighted day when several exist', async () => {
    await saveDailyPage('2026-09-01', { highlight: 'a' })
    await saveDailyPage('2026-09-03', { highlight: 'b' })
    expect(await getDaysSinceLastHighlight('2026-09-05')).toBe(2)
  })
})
