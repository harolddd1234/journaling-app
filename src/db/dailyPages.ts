import { db } from './schema'
import { addDays, calendarDayDiff, todayStr } from '@/lib/date'
import type { DailyPageRecord } from './types'

export async function getDailyPage(date: string): Promise<DailyPageRecord | undefined> {
  return db.dailyPages.get(date)
}

export async function saveDailyPage(
  date: string,
  data: {
    highlight: string
    storyEntries?: string[]
    moodScore?: number
    sleepQuality?: number
    morningCondition?: number
    motivation?: number
    focusScore?: number
    alcoholAmount?: number
    customFlags?: (boolean | undefined)[]
    bedTime?: string
    wakeTime?: string
    activityStartMinutes?: number
  },
): Promise<void> {
  const highlight = data.highlight.trim()
  const storyEntries = (data.storyEntries ?? []).map((s) => s.trim()).filter((s) => s !== '')
  const customFlags = data.customFlags ?? []
  const isEmpty =
    highlight === '' &&
    storyEntries.length === 0 &&
    data.moodScore === undefined &&
    data.sleepQuality === undefined &&
    data.morningCondition === undefined &&
    data.motivation === undefined &&
    data.focusScore === undefined &&
    data.alcoholAmount === undefined &&
    customFlags.every((f) => f === undefined) &&
    data.bedTime === undefined &&
    data.wakeTime === undefined &&
    data.activityStartMinutes === undefined

  if (isEmpty) {
    await db.dailyPages.delete(date)
    return
  }

  const record: DailyPageRecord = {
    date,
    highlight,
    storyEntries,
    moodScore: data.moodScore,
    sleepQuality: data.sleepQuality,
    morningCondition: data.morningCondition,
    motivation: data.motivation,
    focusScore: data.focusScore,
    alcoholAmount: data.alcoholAmount,
    customFlags: customFlags.some((f) => f !== undefined) ? customFlags : undefined,
    bedTime: data.bedTime,
    wakeTime: data.wakeTime,
    activityStartMinutes: data.activityStartMinutes,
    updatedAt: new Date().toISOString(),
  }
  // Note: this is a whole-record overwrite, not a merge. A save queued from a
  // stale in-memory HealthLog (e.g. another browser tab open on this date)
  // can resurrect a customFlags value just cleared by renameCustomFlag in
  // the same window as this save. This mirrors the app's existing
  // single-writer-per-record assumption (no multi-tab sync anywhere else
  // either) and is unreachable within one tab, since navigating to Settings
  // unmounts DailyPage and flushes its pending save first.
  await db.dailyPages.put(record)
}

export async function getRecentDailyPages(days: number): Promise<DailyPageRecord[]> {
  const start = addDays(todayStr(), -(days - 1))
  return db.dailyPages.where('date').aboveOrEqual(start).toArray()
}

export async function getDailyPagesInRange(
  startDate: string,
  endDate: string,
): Promise<DailyPageRecord[]> {
  return db.dailyPages.where('date').between(startDate, endDate, true, true).toArray()
}

export async function getLastHighlightDate(): Promise<string | null> {
  // Filtered on highlight, not just record existence: a day can now have a
  // saved row from gratitude/story/mood alone (autosave), which must not
  // count as "wrote a highlight" for the soft-reminder streak calculation.
  const last = await db.dailyPages
    .orderBy('date')
    .reverse()
    .filter((r) => r.highlight.trim() !== '')
    .first()
  return last ? last.date : null
}

export async function getDaysSinceLastHighlight(todayDateStr: string): Promise<number | null> {
  const lastDate = await getLastHighlightDate()
  if (lastDate === null) return null
  return calendarDayDiff(lastDate, todayDateStr)
}
