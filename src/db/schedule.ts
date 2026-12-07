import { db } from './schema'
import type { ActualItem, ScheduleDayRecord, SchedulePatternRecord } from './types'
import { addDays } from '@/lib/date'
import { computeFreezes, dedupeWeekdays, sortPatterns } from '@/lib/schedule'
import { sameValue } from '@/lib/sameValue'

// Writes are field-level (upsert of the changed fields only, クラウド同期 段階③):
// a whole-row put would carry this device's possibly stale copy of the other
// fields (e.g. `actual` while freezing the ideal) over another device's edit.
// Rows created this way may lack fields; the reading hook fills them.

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
 * freeze an outdated ideal. Writes only the three ideal fields per day.
 */
export async function freezePastDaysInTx(today: string, nowIso: string): Promise<void> {
  const [days, patterns] = await Promise.all([db.scheduleDays.toArray(), db.schedulePatterns.toArray()])
  const rows = computeFreezes(days, patterns, addDays(today, -1), nowIso)
  for (const r of rows) {
    await db.scheduleDays.upsert(r.date, {
      patternId: r.patternId,
      patternName: r.patternName,
      idealSnapshot: r.idealSnapshot,
      updatedAt: nowIso,
    })
  }
}

/** The fields of `next` that differ from `prev` (updatedAt ignored). */
function changedPatternFields(
  prev: SchedulePatternRecord | undefined,
  next: SchedulePatternRecord,
): Partial<SchedulePatternRecord> {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(next) as (keyof SchedulePatternRecord)[]) {
    if (k === 'updatedAt' || k === 'id') continue
    if (prev === undefined || !sameValue(prev[k], next[k])) out[k] = next[k]
  }
  return out as Partial<SchedulePatternRecord>
}

/**
 * The only way pattern changes reach the DB. In one transaction: read the
 * current patterns, freeze past days with them, then write `apply(current)`
 * (patterns missing from the result are deleted). Weekday overlaps are
 * resolved in favour of the earlier pattern in the returned array, so callers
 * put the pattern that just claimed a weekday first if it must win. Only
 * patterns whose content changed are written, and only their changed fields.
 */
export async function commitPatternChanges(
  today: string,
  apply: (current: SchedulePatternRecord[]) => SchedulePatternRecord[],
): Promise<void> {
  await db.transaction('rw', [db.schedulePatterns, db.scheduleDays], async () => {
    const nowIso = new Date().toISOString()
    await freezePastDaysInTx(today, nowIso)
    const current = sortPatterns(await db.schedulePatterns.toArray())
    const byId = new Map(current.map((p) => [p.id, p]))
    const next = dedupeWeekdays(apply(current)).patterns
    const keep = new Set(next.map((p) => p.id))
    const removed = current.filter((p) => !keep.has(p.id)).map((p) => p.id)
    if (removed.length) await db.schedulePatterns.bulkDelete(removed)
    for (const p of next) {
      const prev = byId.get(p.id)
      const changes = changedPatternFields(prev, p)
      if (Object.keys(changes).length === 0) continue
      await db.schedulePatterns.upsert(p.id, { ...changes, updatedAt: nowIso })
    }
  })
}

/**
 * Read-modify-write of one day inside a transaction, writing only the fields
 * `fn` returns (a missing row is created holding just those).
 */
async function updateDay(
  date: string,
  fn: (day: ScheduleDayRecord) => Partial<Omit<ScheduleDayRecord, 'date' | 'updatedAt'>>,
): Promise<void> {
  await db.transaction('rw', [db.scheduleDays, db.schedulePatterns], async () => {
    const nowIso = new Date().toISOString()
    const day = await db.scheduleDays.get(date)
    const changes = fn(day ?? emptyDay(date))
    await db.scheduleDays.upsert(date, { ...changes, updatedAt: nowIso })
  })
}

function emptyDay(date: string): ScheduleDayRecord {
  return { date, patternId: null, patternName: null, idealSnapshot: null, actual: [], updatedAt: '' }
}

/**
 * Manually pick the day's pattern (or null = "なし"). Freezes the day with the
 * pattern's current items; picking the same pattern again refreshes them.
 */
export async function switchDayPattern(date: string, patternId: string | null): Promise<void> {
  await db.transaction('rw', [db.scheduleDays, db.schedulePatterns], async () => {
    const nowIso = new Date().toISOString()
    const pattern = patternId === null ? undefined : await db.schedulePatterns.get(patternId)
    await db.scheduleDays.upsert(date, {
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
  await updateDay(date, () => ({ patternId: null, patternName: null, idealSnapshot: null }))
}

/** Insert or replace (by id) an actual item. Future days are refused. */
export async function saveActualItem(date: string, item: ActualItem, today: string): Promise<void> {
  if (date > today) throw new FutureDateError()
  await updateDay(date, (day) => {
    const exists = day.actual.some((a) => a.id === item.id)
    const actual = exists ? day.actual.map((a) => (a.id === item.id ? item : a)) : [...day.actual, item]
    return { actual }
  })
}

export async function deleteActualItem(date: string, itemId: string, today: string): Promise<void> {
  if (date > today) throw new FutureDateError()
  await updateDay(date, (day) => ({ actual: day.actual.filter((a) => a.id !== itemId) }))
}
