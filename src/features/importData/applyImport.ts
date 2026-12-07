import { db } from '@/db/schema'
import { buildExportEnvelope, exportTables, serializeExportEnvelope, triggerJsonDownload } from '@/db/export'
import { freezePastDaysInTx } from '@/db/schedule'
import type { ScheduleDayRecord, SchedulePatternRecord } from '@/db/types'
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
}

export type ImportDiff = Record<ExportTableName, TableDiff>

const SNAPSHOT_KEEP = 2

function diffFor(fileKeys: (string | number)[], existing: (string | number)[]): TableDiff {
  const set = new Set(existing)
  let update = 0
  for (const k of fileKeys) if (set.has(k)) update++
  return { create: fileKeys.length - update, update, total: fileKeys.length }
}

// rows must already be narrowed to the selected tables and range-filtered.
async function computeDiff(rows: ExportData): Promise<ImportDiff> {
  const [hk, mk, dk, rk, ak, pk, sk] = await Promise.all([
    db.habits.toCollection().primaryKeys(),
    db.monthlyPages.toCollection().primaryKeys(),
    db.dailyPages.toCollection().primaryKeys(),
    db.habitResults.toCollection().primaryKeys(),
    db.appSettings.toCollection().primaryKeys(),
    db.schedulePatterns.toCollection().primaryKeys(),
    db.scheduleDays.toCollection().primaryKeys(),
  ])
  return {
    habits: diffFor(rows.habits.map((r) => r.habitId), hk),
    monthlyPages: diffFor(rows.monthlyPages.map((r) => r.monthId), mk),
    dailyPages: diffFor(rows.dailyPages.map((r) => r.date), dk),
    habitResults: diffFor(rows.habitResults.map((r) => r.id), rk),
    appSettings: diffFor(rows.appSettings.map((r) => r.id), ak),
    schedulePatterns: diffFor(rows.schedulePatterns.map((r) => r.id), pk),
    scheduleDays: diffFor(rows.scheduleDays.map((r) => r.date), sk),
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

async function pruneImportSnapshots(): Promise<void> {
  const ids = (await db._importSnapshots.toCollection().primaryKeys()) as number[]
  const excess = ids.slice(0, Math.max(0, ids.length - SNAPSHOT_KEEP))
  if (excess.length) await db._importSnapshots.bulkDelete(excess)
}

async function takePreImportBackup(): Promise<void> {
  // Runs entirely outside the write transaction. A failure here (e.g. the DB
  // read fails) aborts the import before anything is touched.
  let json: string
  try {
    json = serializeExportEnvelope(await buildExportEnvelope())
  } catch {
    throw new Error('インポート前のバックアップ作成に失敗したため、取り込みを中止しました。')
  }
  // In-app snapshot: the real undo path, independent of whether the browser
  // download below actually lands (mobile can swallow it).
  await db._importSnapshots.add({ createdAt: new Date().toISOString(), envelope: json })
  await pruneImportSnapshots()
  // Best-effort file download of the same snapshot. Never let a download
  // hiccup abort the import — the in-app snapshot above is the real safety net.
  try {
    const p = (n: number) => String(n).padStart(2, '0')
    const d = new Date()
    const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
    triggerJsonDownload(json, `journaling-app-backup-${stamp}.json`)
  } catch {
    // ignored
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
