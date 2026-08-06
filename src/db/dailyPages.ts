import { db } from './schema'
import { addDays, calendarDayDiff, todayStr } from '@/lib/date'
import type { DailyPageRecord, Kpt } from './types'

export async function getDailyPage(date: string): Promise<DailyPageRecord | undefined> {
  return db.dailyPages.get(date)
}

export async function saveDailyPage(
  date: string,
  data: { highlight: string; kpt?: Kpt; moodScore?: number },
): Promise<void> {
  const highlight = data.highlight.trim()
  const kpt = data.kpt ?? { keep: [], problem: [], try: [] }
  const isEmpty =
    highlight === '' &&
    kpt.keep.length === 0 &&
    kpt.problem.length === 0 &&
    kpt.try.length === 0 &&
    data.moodScore === undefined

  if (isEmpty) {
    await db.dailyPages.delete(date)
    return
  }

  const record: DailyPageRecord = {
    date,
    highlight,
    kpt,
    moodScore: data.moodScore,
    updatedAt: new Date().toISOString(),
  }
  await db.dailyPages.put(record)
}

export async function getRecentDailyPages(days: number): Promise<DailyPageRecord[]> {
  const start = addDays(todayStr(), -(days - 1))
  return db.dailyPages.where('date').aboveOrEqual(start).toArray()
}

export async function getLastHighlightDate(): Promise<string | null> {
  // Filtered on highlight, not just record existence: a day can now have a
  // saved row from KPT/mood alone (autosave), which must not count as "wrote
  // a highlight" for the soft-reminder streak calculation.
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
