import { db } from './schema'
import { stripSyncFields } from './syncFields'
import { SLEEP_QUALITY_ANCHORS_HIDDEN_SINCE, SLEEP_QUALITY_ANCHORS_SINCE } from '@/lib/constants'
import type {
  AppSettingsRecord,
  DailyPageRecord,
  HabitRecord,
  HabitResultRecord,
  MonthlyPageRecord,
  PvtSessionRecord,
  ReadingNoteRecord,
  RecoveryReviewRecord,
  ScheduleDayRecord,
  SchedulePatternRecord,
} from './types'

// The user-data tables that round-trip through export/import.
// apiKeySettings held the user's Anthropic API key and was deliberately
// excluded even before its removal (2026-09-14, weekly review feature
// deleted). _importSnapshots is internal bookkeeping, never exported.
// schedulePatterns/scheduleDays added 2026-11-17 (schemaVersion 9).
// readingNotes added 2026-12-14 (schemaVersion 12).
// pvtSessions added 2026-12-16 (schemaVersion 13).
// recoveryReviews added 2026-12-29 (schemaVersion 14).
export const EXPORT_TABLE_NAMES = [
  'habits',
  'monthlyPages',
  'dailyPages',
  'habitResults',
  'appSettings',
  'schedulePatterns',
  'scheduleDays',
  'readingNotes',
  'pvtSessions',
  'recoveryReviews',
] as const

export type ExportTableName = (typeof EXPORT_TABLE_NAMES)[number]

// Row type per exported table. ExportData indexes this by every
// ExportTableName, so a table added to EXPORT_TABLE_NAMES without a row type
// here is a compile error.
interface ExportRowTypes {
  habits: HabitRecord
  monthlyPages: MonthlyPageRecord
  dailyPages: DailyPageRecord
  habitResults: HabitResultRecord
  appSettings: AppSettingsRecord
  schedulePatterns: SchedulePatternRecord
  scheduleDays: ScheduleDayRecord
  readingNotes: ReadingNoteRecord
  pvtSessions: PvtSessionRecord
  recoveryReviews: RecoveryReviewRecord
}

export type ExportData = { [K in ExportTableName]: ExportRowTypes[K][] }

// Envelope written to the backup file. schemaVersion lets import decide
// whether the payload needs the same shape migrations schema.ts runs on the
// live DB (e.g. storyNote -> storyEntries) before it can be applied.
export interface ExportEnvelope {
  schemaVersion: number
  exportedAt: string
  data: ExportData
}

/** Dexie tables for every exported table, in EXPORT_TABLE_NAMES order. */
export function exportTables() {
  return EXPORT_TABLE_NAMES.map((n) => db.table(n))
}

export async function exportAllData(): Promise<ExportData> {
  // One read transaction so a write landing mid-export can't produce a file
  // whose tables disagree with each other.
  // Rows are stripped of the cloud-sync bookkeeping fields (see syncFields).
  const all = <T extends object>(rows: Promise<T[]>) => rows.then((r) => r.map(stripSyncFields))
  return db.transaction('r', exportTables(), async () => {
    const [
      habits,
      monthlyPages,
      dailyPages,
      habitResults,
      settingsRows,
      schedulePatterns,
      scheduleDays,
      readingNotes,
      pvtSessions,
      recoveryReviews,
    ] = await Promise.all([
        all(db.habits.toArray()),
        all(db.monthlyPages.toArray()),
        all(db.dailyPages.toArray()),
        all(db.habitResults.toArray()),
        all(db.appSettings.toArray()),
        all(db.schedulePatterns.toArray()),
        all(db.scheduleDays.toArray()),
        all(db.readingNotes.toArray()),
        all(db.pvtSessions.toArray()),
        all(db.recoveryReviews.toArray()),
      ])
    // The 睡眠の質 anchors dates are code constants, never stored (spec
    // 2026-12-16); the external analysis reads them from the settings row.
    const appSettings = settingsRows.map((r) => ({
      ...r,
      sleepQualityAnchorsSince: SLEEP_QUALITY_ANCHORS_SINCE,
      sleepQualityAnchorsHiddenSince: SLEEP_QUALITY_ANCHORS_HIDDEN_SINCE,
    }))
    return {
      habits,
      monthlyPages,
      dailyPages,
      habitResults,
      appSettings,
      schedulePatterns,
      scheduleDays,
      readingNotes,
      pvtSessions,
      recoveryReviews,
    }
  })
}

export async function buildExportEnvelope(): Promise<ExportEnvelope> {
  const data = await exportAllData()
  // db is open by this point (exportAllData just queried it), so verno is the
  // installed schema version and the single source of truth for the stamp.
  return { schemaVersion: db.verno, exportedAt: new Date().toISOString(), data }
}

// Compact on purpose: a backup file is machine-read, not hand-edited, and
// pretty-printing roughly doubles the transient string size for large DBs.
export function serializeExportEnvelope(envelope: ExportEnvelope): string {
  return JSON.stringify(envelope)
}

function backupFileName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  return `journaling-app-backup-${stamp}.json`
}

export async function downloadDataExport(): Promise<void> {
  const envelope = await buildExportEnvelope()
  triggerJsonDownload(serializeExportEnvelope(envelope), backupFileName(new Date()))
}

/** In-app snapshots kept in _importSnapshots (oldest pruned first). */
export const SNAPSHOT_KEEP = 2

async function pruneSnapshots(): Promise<void> {
  const ids = (await db._importSnapshots.toCollection().primaryKeys()) as number[]
  const excess = ids.slice(0, Math.max(0, ids.length - SNAPSHOT_KEEP))
  if (excess.length) await db._importSnapshots.bulkDelete(excess)
}

/**
 * A backup before a destructive step: the import, and the cloud-sync 三択
 * (段階④). The in-app snapshot (_importSnapshots, never synced and not cleared
 * by 「捨てて合わせる」) is the real safety net; the file download is
 * best-effort, since a phone can swallow it. Throws if the snapshot can't be
 * built or stored, so the caller can stop before touching anything.
 */
export async function saveBackup({ download }: { download: boolean }): Promise<void> {
  const json = serializeExportEnvelope(await buildExportEnvelope())
  await db._importSnapshots.add({ createdAt: new Date().toISOString(), envelope: json })
  await pruneSnapshots()
  if (!download) return
  try {
    triggerJsonDownload(json, backupFileName(new Date()))
  } catch {
    // ignored: the in-app snapshot above is already stored
  }
}

// Shared by the manual export button and the import flow's pre-apply backup.
export function triggerJsonDownload(json: string, fileName: string): void {
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}
