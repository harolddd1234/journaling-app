import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/db/schema'
import { calendarDayDiff } from '@/lib/date'
import { HEALTH_LOG_KEYS } from '@/lib/healthLog'
import { FULL_DAILY_PAGE } from '@/test/fullDailyPage'
import { getDailyPage, getDaysSinceLastHighlight, saveDailyPage } from './dailyPages'
import { exportAllData } from './export'
import { stripSyncFields } from './syncFields'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('saveDailyPage', () => {
  it('round-trips every field', async () => {
    const { date, updatedAt: _updatedAt, ...data } = FULL_DAILY_PAGE
    await saveDailyPage(date, data)
    // The cloud-sync addon adds owner/realmId on every put; not user data.
    const { updatedAt, ...saved } = stripSyncFields((await getDailyPage(date))!)
    expect(saved).toEqual({ ...data, date })
    expect(typeof updatedAt).toBe('string')
  })

  // The exported JSON keys are read by the external Claude.ai analysis flow;
  // renaming one breaks it silently.
  it('keeps the stored (= exported) key names stable', async () => {
    const { date, ...data } = FULL_DAILY_PAGE
    await saveDailyPage(date, data)
    const exported = (await exportAllData()).dailyPages[0]
    expect(Object.keys(exported).sort()).toEqual(
      [
        'activityStartMinutes',
        'alcoholAmount',
        'bedTime',
        'caffeineAmount',
        'caffeineLastTimeBand',
        'customFlags',
        'date',
        'focusScore',
        'highlight',
        'moodScore',
        'morningCondition',
        'motivation',
        'sleepQuality',
        'storyEntries',
        'updatedAt',
        'wakeTime',
        // 睡眠日誌（詳細）(2026-12-16)
        'inBedTime',
        'sleepLatencyMin',
        'awakeningsCount',
        'wasoMin',
      ].sort(),
    )
  })

  it('keeps a page that has only one health-log field', async () => {
    for (const key of HEALTH_LOG_KEYS) {
      await saveDailyPage('2026-10-01', { highlight: '', [key]: FULL_DAILY_PAGE[key] })
      expect(await getDailyPage('2026-10-01'), key).toBeDefined()
      await db.dailyPages.clear()
    }
  })

  it('keeps 0 cups / 0 drinks as entries', async () => {
    await saveDailyPage('2026-10-01', { highlight: '', caffeineAmount: 0, alcoholAmount: 0 })
    const saved = await getDailyPage('2026-10-01')
    expect(saved?.caffeineAmount).toBe(0)
    expect(saved?.alcoholAmount).toBe(0)
  })

  it('deletes the page when everything is empty', async () => {
    await saveDailyPage('2026-10-01', { highlight: 'x' })
    await saveDailyPage('2026-10-01', { highlight: '  ', customFlags: [null, null, null, null, null] })
    expect(await getDailyPage('2026-10-01')).toBeUndefined()
  })

  // Dexie Cloud turns an array with undefined holes into an object, so empty
  // slots are stored as null (v11, spec 2026-12-03).
  it('stores customFlags empty slots as null and omits an all-empty array', async () => {
    await saveDailyPage('2026-10-01', { highlight: 'x', customFlags: [true, null, false] })
    expect((await db.dailyPages.get('2026-10-01'))?.customFlags).toEqual([true, null, false, null, null])
    await saveDailyPage('2026-10-01', { highlight: 'x', customFlags: [null, null, null, null, null] })
    expect((await db.dailyPages.get('2026-10-01'))?.customFlags).toBeUndefined()
  })

  it('reads every older customFlags shape as the null-filled array', async () => {
    // Pre-v11 code writing undefined holes, and the object shape sync can deliver.
    await db.dailyPages.put({ date: '2026-10-01', highlight: 'a', storyEntries: [], updatedAt: '', customFlags: [true, undefined, false] as never })
    await db.dailyPages.put({ date: '2026-10-02', highlight: 'b', storyEntries: [], updatedAt: '', customFlags: { 0: true, 2: false } as never })
    expect((await getDailyPage('2026-10-01'))?.customFlags).toEqual([true, null, false, null, null])
    expect((await getDailyPage('2026-10-02'))?.customFlags).toEqual([true, null, false, null, null])
  })

  it('drops the time band when 0 cups is saved', async () => {
    await saveDailyPage('2026-10-01', { highlight: '', caffeineAmount: 0, caffeineLastTimeBand: 'night' })
    expect((await getDailyPage('2026-10-01'))?.caffeineLastTimeBand).toBeUndefined()
  })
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
