import { db } from './schema'
import { addDays, calendarDayDiff, todayStr } from '@/lib/date'
import { customFlagsForStorage } from '@/lib/customFlags'
import { applyCaffeineRules, isHealthLogEmpty, pickHealthLogFields } from '@/lib/healthLog'
import { normalizeStoryEntries } from '@/lib/storyEntry'
import type { DailyPageRecord, HealthLogFields, StoryEntry } from './types'

// storyEntries always goes through normalizeStoryEntries on the way in and
// out: pre-v10 code can still open and write this DB (see lib/storyEntry).
export async function getDailyPage(date: string): Promise<DailyPageRecord | undefined> {
  const record = await db.dailyPages.get(date)
  if (!record) return undefined
  const out: DailyPageRecord = { ...record, storyEntries: normalizeStoryEntries(record.storyEntries).entries }
  // customFlags likewise (undefined holes from pre-v11 code, see lib/customFlags).
  const customFlags = customFlagsForStorage(record.customFlags)
  if (customFlags) out.customFlags = customFlags
  else delete out.customFlags
  return out
}

export async function saveDailyPage(
  date: string,
  data: { highlight: string; storyEntries?: StoryEntry[] } & HealthLogFields,
): Promise<void> {
  const highlight = data.highlight.trim()
  const storyEntries = normalizeStoryEntries(data.storyEntries ?? []).entries
  // Health-log fields are copied via HEALTH_LOG_KEYS (not listed by hand) so a
  // newly added field can't be forgotten here and wiped by the put below.
  const healthLog = applyCaffeineRules(pickHealthLogFields(data))
  healthLog.customFlags = customFlagsForStorage(healthLog.customFlags)

  if (highlight === '' && storyEntries.length === 0 && isHealthLogEmpty(healthLog)) {
    await db.dailyPages.delete(date)
    return
  }

  const record: DailyPageRecord = {
    date,
    highlight,
    storyEntries,
    ...healthLog,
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
