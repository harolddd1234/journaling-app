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
  if (highlight === '') return

  const record: DailyPageRecord = {
    date,
    highlight,
    kpt: data.kpt ?? { keep: [], problem: [], try: [] },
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
  const last = await db.dailyPages.orderBy('date').last()
  return last ? last.date : null
}

export async function getDaysSinceLastHighlight(todayDateStr: string): Promise<number | null> {
  const lastDate = await getLastHighlightDate()
  if (lastDate === null) return null
  return calendarDayDiff(lastDate, todayDateStr)
}
