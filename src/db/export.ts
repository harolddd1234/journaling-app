import { db } from './schema'
import type {
  AppSettingsRecord,
  DailyPageRecord,
  HabitRecord,
  HabitResultRecord,
  MonthlyPageRecord,
  ReviewInsightRecord,
} from './types'

// The six user-data tables that round-trip through export/import.
// apiKeySettings is deliberately excluded: it holds the user's Anthropic API
// key, which should not end up inside a backup file that might be shared or
// stored elsewhere. _importSnapshots is internal bookkeeping, never exported.
export const EXPORT_TABLE_NAMES = [
  'habits',
  'monthlyPages',
  'dailyPages',
  'habitResults',
  'reviewInsights',
  'appSettings',
] as const

export type ExportTableName = (typeof EXPORT_TABLE_NAMES)[number]

export interface ExportData {
  habits: HabitRecord[]
  monthlyPages: MonthlyPageRecord[]
  dailyPages: DailyPageRecord[]
  habitResults: HabitResultRecord[]
  reviewInsights: ReviewInsightRecord[]
  appSettings: AppSettingsRecord[]
}

// Envelope written to the backup file. schemaVersion lets import decide
// whether the payload needs the same shape migrations schema.ts runs on the
// live DB (e.g. storyNote -> storyEntries) before it can be applied.
export interface ExportEnvelope {
  schemaVersion: number
  exportedAt: string
  data: ExportData
}

export async function exportAllData(): Promise<ExportData> {
  const [habits, monthlyPages, dailyPages, habitResults, reviewInsights, appSettings] = await Promise.all([
    db.habits.toArray(),
    db.monthlyPages.toArray(),
    db.dailyPages.toArray(),
    db.habitResults.toArray(),
    db.reviewInsights.toArray(),
    db.appSettings.toArray(),
  ])
  return { habits, monthlyPages, dailyPages, habitResults, reviewInsights, appSettings }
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
