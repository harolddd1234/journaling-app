import { db } from '@/db/schema'
import { exportTables, saveBackup } from '@/db/export'
import { freezePastDaysInTx } from '@/db/schedule'
import type { RecoveryReviewRecord, ScheduleDayRecord, SchedulePatternRecord } from '@/db/types'
import { spansOverlap } from '@/lib/roughPeriods'
import { scheduleToday } from '@/lib/schedule'
import type { ExportData, ExportTableName } from '@/db/export'
import {
  selectedRows,
  type ImportDateRange,
  type ImportSelection,
  type ParsedImport,
} from './importData'

export interface TableDiff {
  create: number
  update: number
  total: number
  /** Rows left out (振り返り whose period overlaps another one on this device). */
  skipped?: number
}

export type ImportDiff = Record<ExportTableName, TableDiff>

function diffFor(fileKeys: (string | number)[], existing: (string | number)[]): TableDiff {
  const set = new Set(existing)
  let update = 0
  for (const k of fileKeys) if (set.has(k)) update++
  return { create: fileKeys.length - update, update, total: fileKeys.length }
}

/**
 * 振り返り (spec 2026-12-29「インポート」): a file review overlapping a review
 * that stays on this device (any id the file doesn't overwrite) is left out.
 * Same id = overwrite, so it never blocks itself.
 */
export function reviewsToImport(
  imported: readonly RecoveryReviewRecord[],
  local: readonly RecoveryReviewRecord[],
): { kept: RecoveryReviewRecord[]; skipped: number } {
  const importedIds = new Set(imported.map((r) => r.id))
  const staying = local.filter((r) => !importedIds.has(r.id))
  const kept = imported.filter(
    (r) => !staying.some((l) => spansOverlap({ start: r.periodStart, end: r.periodEnd }, { start: l.periodStart, end: l.periodEnd })),
  )
  return { kept, skipped: imported.length - kept.length }
}

// rows must already be narrowed to the selected tables and range-filtered.
// The 振り返り rows are narrowed further here (reviewsToImport); `rows` is
// updated in place so the write uses exactly what was counted.
async function computeDiff(rows: ExportData): Promise<ImportDiff> {
  const local = await db.recoveryReviews.toArray()
  const { kept, skipped } = reviewsToImport(rows.recoveryReviews, local)
  rows.recoveryReviews = kept
  const [hk, mk, dk, rk, ak, pk, sk, nk, vk] = await Promise.all([
    db.habits.toCollection().primaryKeys(),
    db.monthlyPages.toCollection().primaryKeys(),
    db.dailyPages.toCollection().primaryKeys(),
    db.habitResults.toCollection().primaryKeys(),
    db.appSettings.toCollection().primaryKeys(),
    db.schedulePatterns.toCollection().primaryKeys(),
    db.scheduleDays.toCollection().primaryKeys(),
    db.readingNotes.toCollection().primaryKeys(),
    db.pvtSessions.toCollection().primaryKeys(),
  ])
  return {
    habits: diffFor(rows.habits.map((r) => r.habitId), hk),
    monthlyPages: diffFor(rows.monthlyPages.map((r) => r.monthId), mk),
    dailyPages: diffFor(rows.dailyPages.map((r) => r.date), dk),
    habitResults: diffFor(rows.habitResults.map((r) => r.id), rk),
    appSettings: diffFor(rows.appSettings.map((r) => r.id), ak),
    schedulePatterns: diffFor(rows.schedulePatterns.map((r) => r.id), pk),
    scheduleDays: diffFor(rows.scheduleDays.map((r) => r.date), sk),
    readingNotes: diffFor(rows.readingNotes.map((r) => r.id), nk),
    pvtSessions: diffFor(rows.pvtSessions.map((r) => r.id), vk),
    recoveryReviews: {
      ...diffFor(
        kept.map((r) => r.id),
        local.map((r) => r.id),
      ),
      skipped,
    },
  }
}

async function putAll(rows: ExportData, today: string): Promise<void> {
  if (rows.habits.length) await db.habits.bulkPut(rows.habits)
  if (rows.monthlyPages.length) await db.monthlyPages.bulkPut(rows.monthlyPages)
  if (rows.dailyPages.length) await db.dailyPages.bulkPut(rows.dailyPages)
  if (rows.habitResults.length) await db.habitResults.bulkPut(rows.habitResults)
  if (rows.appSettings.length) await db.appSettings.bulkPut(rows.appSettings)
  if (rows.schedulePatterns.length) await putSchedulePatterns(rows.schedulePatterns, today)
  if (rows.scheduleDays.length) await putScheduleDays(rows.scheduleDays)
  // Whole rows, like the other tables: the file's content replaces the row.
  if (rows.readingNotes.length) await db.readingNotes.bulkPut(rows.readingNotes)
  if (rows.pvtSessions.length) await db.pvtSessions.bulkPut(rows.pvtSessions)
  if (rows.recoveryReviews.length) await db.recoveryReviews.bulkPut(rows.recoveryReviews)
}

// Importing patterns changes what un-frozen past days would resolve to, so
// first freeze this device's past days with its current patterns (same rule
// as an in-app pattern edit). Then imported patterns win any weekday clash:
// the weekday is removed from the local-only pattern holding it.
async function putSchedulePatterns(imported: SchedulePatternRecord[], today: string): Promise<void> {
  await freezePastDaysInTx(today, new Date().toISOString())
  const importedIds = new Set(imported.map((p) => p.id))
  const claimed = new Set(imported.flatMap((p) => p.weekdays))
  const local = await db.schedulePatterns.toArray()
  const nowIso = new Date().toISOString()
  const trimmed = local
    .filter((p) => !importedIds.has(p.id) && p.weekdays.some((w) => claimed.has(w)))
    .map((p) => ({ key: p.id, changes: { weekdays: p.weekdays.filter((w) => !claimed.has(w)), updatedAt: nowIso } }))
  // Only the weekdays of local patterns change: written field-level (段階③).
  if (trimmed.length) await db.schedulePatterns.bulkUpdate(trimmed)
  await db.schedulePatterns.bulkPut(imported)
}

// Row replace, except a frozen local ideal is never overwritten by a file row
// whose ideal isn't frozen (that would let the past ideal drift again).
async function putScheduleDays(imported: ScheduleDayRecord[]): Promise<void> {
  const local = await db.scheduleDays.bulkGet(imported.map((d) => d.date))
  const merged = imported.map((d, i) => {
    const mine = local[i]
    if (d.idealSnapshot === null && mine && mine.idealSnapshot !== null) {
      return { ...d, patternId: mine.patternId, patternName: mine.patternName, idealSnapshot: mine.idealSnapshot }
    }
    return d
  })
  await db.scheduleDays.bulkPut(merged)
}

/** Row counts that will change, for the pre-apply preview. Read-only. */
export function previewImportDiff(
  parsed: ParsedImport,
  selection: ImportSelection,
  range: ImportDateRange | null,
): Promise<ImportDiff> {
  return computeDiff(selectedRows(parsed.data, selection, range))
}

async function takePreImportBackup(): Promise<void> {
  // Runs entirely outside the write transaction. A failure here (e.g. the DB
  // read fails) aborts the import before anything is touched. Shared with the
  // cloud-sync 三択 (export.ts saveBackup: in-app snapshot + best-effort download).
  try {
    await saveBackup({ download: true })
  } catch {
    throw new Error('インポート前のバックアップ作成に失敗したため、取り込みを中止しました。')
  }
}

export interface ApplyImportArgs {
  parsed: ParsedImport
  selection: ImportSelection
  range: ImportDateRange | null
  makeBackup: boolean
  /** Schedule day treated as today (defaults to now; injectable for tests). */
  today?: string
}

export interface ApplyImportResult {
  applied: ImportDiff
  backedUp: boolean
}

export async function applyImport(args: ApplyImportArgs): Promise<ApplyImportResult> {
  const rows = selectedRows(args.parsed.data, args.selection, args.range)

  if (args.makeBackup) {
    await takePreImportBackup()
  }

  // Single write transaction, fixed scope (every exported table regardless of
  // selection — dynamic scopes invite TransactionInactiveError and there is
  // no cost to locking them all in a local-only app). No non-Dexie await
  // inside, so Dexie won't auto-commit it early.
  const applied = await db.transaction(
    'rw',
    exportTables(),
    async () => {
      const counted = await computeDiff(rows)
      await putAll(rows, args.today ?? scheduleToday())
      return counted
    },
  )

  return { applied, backedUp: args.makeBackup }
}
