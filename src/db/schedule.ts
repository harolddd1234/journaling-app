import { db } from './schema'
import type { ActualItem, ScheduleDayRecord, SchedulePatternRecord } from './types'
import { addDays } from '@/lib/date'
import { computeFreezes, dedupeWeekdays, sortPatterns } from '@/lib/schedule'

export class FutureDateError extends Error {
  constructor() {
    super('未来の日の実績は入力できません')
    this.name = 'FutureDateError'
  }
}

export async function getSchedulePatterns(): Promise<SchedulePatternRecord[]> {
  return sortPatterns(await db.schedulePatterns.toArray())
}

export function getScheduleDay(date: string): Promise<ScheduleDayRecord | undefined> {
  return db.scheduleDays.get(date)
}

/**
 * Freeze every not-yet-frozen day up to yesterday with the ideal it shows
 * right now. Must run inside a rw transaction over both schedule tables and
 * read straight from the DB (not from UI state) so a stale screen can't
 * freeze an outdated ideal.
 */
export async function freezePastDaysInTx(today: string, nowIso: string): Promise<void> {
  const [days, patterns] = await Promise.all([db.scheduleDays.toArray(), db.schedulePatterns.toArray()])
  const rows = computeFreezes(days, patterns, addDays(today, -1), nowIso)
  if (rows.length) await db.scheduleDays.bulkPut(rows)
}

/**
 * The only way pattern changes reach the DB. In one transaction: read the
 * current patterns, freeze past days with them, then write `apply(current)`
 * (patterns missing from the result are deleted). Weekday overlaps are
 * resolved in favour of the earlier pattern in the returned array, so callers
 * put the pattern that just claimed a weekday first if it must win.
 */
export async function commitPatternChanges(
  today: string,
  apply: (current: SchedulePatternRecord[]) => SchedulePatternRecord[],
): Promise<void> {
  await db.transaction('rw', [db.schedulePatterns, db.scheduleDays], async () => {
    const nowIso = new Date().toISOString()
    await freezePastDaysInTx(today, nowIso)
    const current = sortPatterns(await db.schedulePatterns.toArray())
    const next = dedupeWeekdays(apply(current)).patterns.map((p) => ({ ...p, updatedAt: nowIso }))
    const keep = new Set(next.map((p) => p.id))
    const removed = current.filter((p) => !keep.has(p.id)).map((p) => p.id)
    if (removed.length) await db.schedulePatterns.bulkDelete(removed)
    if (next.length) await db.schedulePatterns.bulkPut(next)
  })
}

function emptyDay(date: string, nowIso: string): ScheduleDayRecord {
  return { date, patternId: null, patternName: null, idealSnapshot: null, actual: [], updatedAt: nowIso }
}

async function updateDay(date: string, fn: (day: ScheduleDayRecord) => ScheduleDayRecord): Promise<void> {
  await db.transaction('rw', [db.scheduleDays, db.schedulePatterns], async () => {
    const nowIso = new Date().toISOString()
    const day = (await db.scheduleDays.get(date)) ?? emptyDay(date, nowIso)
    await db.scheduleDays.put({ ...fn(day), updatedAt: nowIso })
  })
}

/**
 * Manually pick the day's pattern (or null = "なし"). Freezes the day with the
 * pattern's current items; picking the same pattern again refreshes them.
 */
export async function switchDayPattern(date: string, patternId: string | null): Promise<void> {
  await db.transaction('rw', [db.scheduleDays, db.schedulePatterns], async () => {
    const nowIso = new Date().toISOString()
    const pattern = patternId === null ? undefined : await db.schedulePatterns.get(patternId)
    const day = (await db.scheduleDays.get(date)) ?? emptyDay(date, nowIso)
    await db.scheduleDays.put({
      ...day,
      patternId: pattern?.id ?? null,
      patternName: pattern?.name ?? null,
      idealSnapshot: pattern ? pattern.items.map((i) => ({ ...i })) : [],
      updatedAt: nowIso,
    })
  })
}

/** Back to weekday auto-apply. Only today and future days (past stays frozen). */
export async function revertDayToAuto(date: string, today: string): Promise<void> {
  if (date < today) return
  await updateDay(date, (day) => ({ ...day, patternId: null, patternName: null, idealSnapshot: null }))
}

/** Insert or replace (by id) an actual item. Future days are refused. */
export async function saveActualItem(date: string, item: ActualItem, today: string): Promise<void> {
  if (date > today) throw new FutureDateError()
  await updateDay(date, (day) => {
    const exists = day.actual.some((a) => a.id === item.id)
    const actual = exists ? day.actual.map((a) => (a.id === item.id ? item : a)) : [...day.actual, item]
    return { ...day, actual }
  })
}

export async function deleteActualItem(date: string, itemId: string, today: string): Promise<void> {
  if (date > today) throw new FutureDateError()
  await updateDay(date, (day) => ({ ...day, actual: day.actual.filter((a) => a.id !== itemId) }))
}
