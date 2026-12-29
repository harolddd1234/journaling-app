import { db } from './schema'
import { addDays, calendarDayDiff, todayStr } from '@/lib/date'
import { customFlagsForStorage } from '@/lib/customFlags'
import {
  diffContent,
  isContentEmpty,
  mergeStoryEntries,
  toDailyContent,
  type DailyContent,
  type DailyContentKey,
} from '@/lib/dailyPageDiff'
import { normalizeStoryEntries } from '@/lib/storyEntry'
import { applyRoughPatch, newRoughDay, normalizeRoughDay, type RoughDayPatch } from '@/lib/roughDay'
import { sameValue } from '@/lib/sameValue'
import type { DailyPageRecord, HealthLogFields, StoryEntry } from './types'

// storyEntries always goes through normalizeStoryEntries on the way in and
// out: pre-v10 code can still open and write this DB (see lib/storyEntry).
// Missing highlight/storyEntries (rows created by a field-level save) are
// filled by the reading hook (readDefaults.ts).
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

export type DailyPageInput = { highlight: string; storyEntries?: StoryEntry[] } & HealthLogFields

export interface SaveDailyPageOptions {
  /**
   * What the screen last knew the DB held (storage form). Only fields that
   * differ between `base` and the input are written, so fields another device
   * changed meanwhile survive. Omitted: the current DB row (= the input
   * replaces every content field, the pre-段階③ behaviour).
   */
  base?: DailyContent
  /**
   * Fields carried over from the previous day and not touched (bed/wake time):
   * written only when the DB has no value for them yet, so a real value saved
   * on another device is never replaced by yesterday's.
   */
  prefilled?: Iterable<DailyContentKey>
}

/**
 * Field-level save (クラウド同期 段階③): writes only the changed fields with
 * upsert (a field set to undefined is removed), in one transaction with the
 * read of the current row. storyEntries is merged entry by entry onto the
 * DB's current list. When the merged row has no content left it is deleted.
 * No change -> no write (updatedAt stays).
 */
export async function saveDailyPage(date: string, data: DailyPageInput, opts: SaveDailyPageOptions = {}): Promise<void> {
  const nowIso = new Date().toISOString()
  const next = toDailyContent(data, nowIso)
  await db.transaction('rw', db.dailyPages, async () => {
    const raw = await db.dailyPages.get(date)
    const current = toDailyContent(raw)
    const base = opts.base ?? current
    const changes = diffContent(base, next) as Record<string, unknown>
    for (const k of opts.prefilled ?? []) {
      if (k in changes && current[k] !== undefined) delete changes[k]
    }
    if ('storyEntries' in changes) {
      changes.storyEntries = mergeStoryEntries(base.storyEntries, next.storyEntries, current.storyEntries)
    }
    if (Object.keys(changes).length === 0) return
    const merged = { ...current, ...changes } as DailyContent
    if (isContentEmpty(merged)) {
      if (raw) await db.dailyPages.delete(date)
      return
    }
    await db.dailyPages.upsert(date, { ...changes, updatedAt: nowIso })
  })
}

/**
 * Writes the given content fields as they are (the 不調日モード screen's 体調・
 * ひとこと), in one transaction with the read; no change -> no write. Deletes
 * the row when nothing is left. morningCondition undefined clears it.
 */
export async function patchDailyFields(
  date: string,
  fields: Partial<Pick<DailyContent, 'highlight' | 'morningCondition'>>,
): Promise<void> {
  const nowIso = new Date().toISOString()
  await db.transaction('rw', db.dailyPages, async () => {
    const raw = await db.dailyPages.get(date)
    const current = toDailyContent(raw)
    const next = toDailyContent({ ...current, ...fields })
    const changes = diffContent(current, next) as Record<string, unknown>
    if (Object.keys(changes).length === 0) return
    if (isContentEmpty({ ...current, ...changes } as DailyContent)) {
      if (raw) await db.dailyPages.delete(date)
      return
    }
    await db.dailyPages.upsert(date, { ...changes, updatedAt: nowIso })
  })
}

/**
 * One tap in 不調日モード (spec 更新履歴 2026-12-29「保存」): creates the
 * roughDay on the first tap (enteredAt/enteredLate fixed then) and applies the
 * patch onto the DB's current value. An empty patch only creates it.
 */
export async function saveRoughDay(date: string, patch: RoughDayPatch = {}, now: Date = new Date()): Promise<void> {
  await db.transaction('rw', db.dailyPages, async () => {
    const raw = await db.dailyPages.get(date)
    const current = normalizeRoughDay(raw?.roughDay)
    const next = applyRoughPatch(current, newRoughDay(date, now), patch)
    if (current && sameValue(current, next)) return
    await db.dailyPages.upsert(date, { roughDay: next, updatedAt: now.toISOString() })
  })
}

/** 「不調日モードの記録を消す」: removes roughDay only (体調・ひとこと stay). */
export async function deleteRoughDay(date: string): Promise<void> {
  const nowIso = new Date().toISOString()
  await db.transaction('rw', db.dailyPages, async () => {
    const raw = await db.dailyPages.get(date)
    if (!raw || raw.roughDay === undefined) return
    const rest = toDailyContent(raw)
    delete rest.roughDay
    if (isContentEmpty(rest)) await db.dailyPages.delete(date)
    else await db.dailyPages.upsert(date, { roughDay: undefined, updatedAt: nowIso })
  })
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

export async function getLastRecordedDate(): Promise<string | null> {
  // Filtered on highlight, not just record existence: a day can now have a
  // saved row from gratitude/story/mood alone (autosave), which must not
  // count as "wrote a highlight" for the soft-reminder streak calculation.
  // filter() sees the raw row (the reading hook hasn't run yet), and a
  // field-level save can leave a row without highlight.
  // A 不調日モード day counts too, ひとこと or not (spec 更新履歴 2026-12-29).
  const last = await db.dailyPages
    .orderBy('date')
    .reverse()
    .filter(
      (r) =>
        (typeof r.highlight === 'string' && r.highlight.trim() !== '') ||
        (typeof r.roughDay === 'object' && r.roughDay !== null),
    )
    .first()
  return last ? last.date : null
}

export async function getDaysSinceLastHighlight(todayDateStr: string): Promise<number | null> {
  const lastDate = await getLastRecordedDate()
  if (lastDate === null) return null
  return calendarDayDiff(lastDate, todayDateStr)
}
