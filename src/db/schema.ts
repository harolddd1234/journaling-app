import Dexie, { type Table } from 'dexie'
import dexieCloud, { type DexieCloudOptions } from 'dexie-cloud-addon'
import type {
  AppSettingsRecord,
  CustomFlagLabel,
  DailyPageRecord,
  HabitRecord,
  HabitResultRecord,
  ImportSnapshotRecord,
  MonthlyPageRecord,
  PvtSessionRecord,
  ReadingNoteRecord,
  RecoveryReviewRecord,
  ScheduleDayRecord,
  SchedulePatternRecord,
} from './types'
import { HABIT_LIMIT_DEFAULT, IMPROVEMENT_METRICS_LIMIT_DEFAULT } from '@/lib/constants'
import { dbNameFor, IS_DEMO, PRODUCTION_DB_NAME } from '@/lib/demo'
import {
  fillAppSettings,
  fillDailyPage,
  fillMonthlyPage,
  fillPvtSession,
  fillReadingNote,
  fillRecoveryReview,
  fillScheduleDay,
} from './readDefaults'

// Public Dexie Cloud DB URL. Unset (as in stage ② of the rollout, and in
// tests) means no sync and no network access at all.
const CLOUD_DB_URL: string | undefined = import.meta.env.VITE_DEXIE_CLOUD_URL || undefined

export class JournalDB extends Dexie {
  habits!: Table<HabitRecord, string>
  monthlyPages!: Table<MonthlyPageRecord, string>
  dailyPages!: Table<DailyPageRecord, string>
  habitResults!: Table<HabitResultRecord, string>
  appSettings!: Table<AppSettingsRecord, string>
  schedulePatterns!: Table<SchedulePatternRecord, string>
  scheduleDays!: Table<ScheduleDayRecord, string>
  readingNotes!: Table<ReadingNoteRecord, string>
  pvtSessions!: Table<PvtSessionRecord, string>
  recoveryReviews!: Table<RecoveryReviewRecord, string>
  _importSnapshots!: Table<ImportSnapshotRecord, number>

  // The name is injectable only so the upgrade test can use its own database.
  constructor(name = PRODUCTION_DB_NAME) {
    // Cloud sync (spec ◎クラウド同期): the addon is always loaded, and only the
    // presence of the DB URL turns syncing on. Removing the addon later would
    // stop recording changes on a logged-in device, so roll back by unsetting
    // the URL instead.
    super(name, { addons: [dexieCloud] })
    // Always configured, even without a URL: unconfigured, the addon treats
    // _importSnapshots as a synced table, whose auto-increment key it rejects
    // (breaking the import's pre-apply backup), and mounts its own built-in
    // login UI. nameSuffix false keeps the existing IndexedDB name (and data)
    // once a URL is set.
    this.cloud.configure({
      ...(CLOUD_DB_URL ? { databaseUrl: CLOUD_DB_URL } : {}),
      nameSuffix: false,
      unsyncedTables: ['_importSnapshots'],
      customLoginGui: true,
      requireAuth: false,
      tryUseServiceWorker: false,
    } as DexieCloudOptions)
    this.version(1).stores({
      habits: 'habitId, sortOrder',
      monthlyPages: 'monthId',
      dailyPages: 'date',
      habitResults: 'id, date, habitId, [date+habitId]',
    })
    this.version(2).stores({
      reviewInsights: 'insightId, periodKey',
      apiKeySettings: 'id',
    })
    // storyNote (single string) -> storyEntries (string[]): lets the story
    // diary UI render past entries as separate append-only blocks instead of
    // one growing textarea. No index changes, so .stores() is unchanged here;
    // this version only exists to run the data transform below.
    this.version(3)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('dailyPages')
          .toCollection()
          .modify((record: Record<string, unknown>) => {
            const storyNote = typeof record.storyNote === 'string' ? record.storyNote.trim() : ''
            record.storyEntries = storyNote === '' ? [] : [storyNote]
            delete record.storyNote
          })
      })
    this.version(4).stores({
      appSettings: 'id',
    })
    // breakfastEaten/alcoholConsumed/medicationTaken (3 fixed boolean fields)
    // -> customFlags[0..4] (5-slot generalized array) so labels/visibility
    // become user-editable. medicationTrackingEnabled folds into
    // customFlagLabels[2].visible so there is a single source of truth for
    // "is this flag shown", not two separately-toggled settings.
    this.version(5)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('dailyPages')
          .toCollection()
          .modify((record: Record<string, unknown>) => {
            const flags: (boolean | undefined)[] = [
              record.breakfastEaten as boolean | undefined,
              record.alcoholConsumed as boolean | undefined,
              record.medicationTaken as boolean | undefined,
              undefined,
              undefined,
            ]
            if (flags.some((f) => f !== undefined)) {
              record.customFlags = flags
            }
            delete record.breakfastEaten
            delete record.alcoholConsumed
            delete record.medicationTaken
          })

        const appSettingsTable = tx.table('appSettings')
        const existing = await appSettingsTable.get('app')
        const medicationTrackingEnabled =
          existing?.medicationTrackingEnabled !== undefined ? existing.medicationTrackingEnabled !== false : true
        const customFlagLabels: CustomFlagLabel[] = [
          { label: '朝食有無', visible: true },
          { label: '飲酒有無', visible: true },
          { label: '服薬有無', visible: medicationTrackingEnabled },
          { label: '', visible: false },
          { label: '', visible: false },
        ]
        // dailyPages above may have just gained customFlags data even if this
        // user never opened the settings screen (no appSettings row yet) -
        // without creating a row here, that data would have no label/visible
        // state to attach to and would silently disappear from the UI.
        const base: Omit<AppSettingsRecord, 'customFlagLabels' | 'updatedAt'> = existing
          ? {
              id: 'app',
              habitTrackerLimit: existing.habitTrackerLimit ?? HABIT_LIMIT_DEFAULT,
              improvementMetricsLimit: existing.improvementMetricsLimit ?? IMPROVEMENT_METRICS_LIMIT_DEFAULT,
              sleepBedTimeThreshold: existing.sleepBedTimeThreshold ?? '00:00',
              sleepWakeTimeThreshold: existing.sleepWakeTimeThreshold ?? '07:00',
            }
          : {
              id: 'app',
              habitTrackerLimit: HABIT_LIMIT_DEFAULT,
              improvementMetricsLimit: IMPROVEMENT_METRICS_LIMIT_DEFAULT,
              sleepBedTimeThreshold: '00:00',
              sleepWakeTimeThreshold: '07:00',
            }
        await appSettingsTable.put({ ...base, customFlagLabels, updatedAt: new Date().toISOString() })
      })
    // Adds the _importSnapshots store used by the data-import feature to keep
    // a pre-import backup of the whole DB. No data transform on existing
    // stores, so .stores() only declares the new table. db.verno becomes 6,
    // which is also what the exporter stamps as schemaVersion.
    this.version(6).stores({
      _importSnapshots: '++id, createdAt',
    })
    // gratitudeNotes (free-text personal notes, unlike the boolean flags
    // removed without a migration in version(5)) removed: usage stayed too
    // low to justify the feature. Deleted outright rather than left inert,
    // same as storyNote/breakfastEaten above, since it held real written
    // content and this app stores everything unencrypted.
    this.version(7)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('dailyPages')
          .toCollection()
          .modify((record: Record<string, unknown>) => {
            delete record.gratitudeNotes
          })
      })
    // reviewInsights/apiKeySettings (in-app AI weekly review) removed: the
    // user replaced it with an external Claude.ai + Google Drive half-automated
    // analysis flow. stores({ ...: null }) deletes the object stores (and all
    // their data) outright, same pattern as every other physical deletion in
    // this file, just applied to whole tables instead of record fields.
    this.version(8).stores({
      reviewInsights: null,
      apiKeySettings: null,
    })
    // 理想と現状のスケジュール (2026-11-17): two new tables, no transform of
    // existing data. db.verno (and therefore the export schemaVersion) becomes 9.
    this.version(9).stores({
      schedulePatterns: 'id',
      scheduleDays: 'date',
    })
    // ストーリー日記「出来事を記録」 (2026-11-30): storyEntries string[] ->
    // { id, text }[] (entries written by the new form also carry
    // `structured`). Bumped (unlike optional-field additions) because pre-v10
    // import validation silently drops non-string elements; v10 makes such
    // a backup be refused instead. The transform is inlined and never throws:
    // a failing upgrade aborts the open and leaves the app stuck loading, and
    // it must not follow later changes to src/lib. Anything already in the
    // object shape (e.g. written by this code before a reopen) is kept.
    this.version(10)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('dailyPages')
          .toCollection()
          .modify((record: Record<string, unknown>) => {
            const raw: unknown[] = Array.isArray(record.storyEntries) ? record.storyEntries : []
            const seen = new Set<string>()
            const out: Record<string, unknown>[] = []
            for (const item of raw) {
              if (typeof item === 'string') {
                const text = item.trim()
                if (text !== '') out.push({ id: upgradeId(seen), text })
              } else if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
                const obj = item as Record<string, unknown>
                if (typeof obj.text !== 'string') continue
                const id = typeof obj.id === 'string' && obj.id !== '' && !seen.has(obj.id) ? obj.id : upgradeId(seen)
                seen.add(id)
                out.push({ ...obj, id })
              }
            }
            record.storyEntries = out
          })
      })
    // customFlags empty slots undefined -> null (2026-12-03). Dexie Cloud sends
    // an array with undefined holes as an object ({"0":true,"2":false}); a
    // null-filled array arrives as an array. This is the LAST upgrade allowed
    // to transform data: it ships before any device logs in (no DB URL yet),
    // whereas once syncing, an upgrade would run separately on every device
    // and conflict with sync. schema.test.ts fails on any later .upgrade().
    // Inlined and never throws, like version(10); writes made by an upgrade
    // are not queued for sync (checked in the addon source).
    this.version(11)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('dailyPages')
          .toCollection()
          .modify((record: Record<string, unknown>) => {
            try {
              const raw = record.customFlags
              if (raw === undefined) return
              const src = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
              const flags: (boolean | null)[] = []
              for (let i = 0; i < 5; i++) {
                const v = src[i]
                flags.push(typeof v === 'boolean' ? v : null)
              }
              if (flags.some((f) => f !== null)) record.customFlags = flags
              else delete record.customFlags
            } catch {
              // Leave the record as is; readers accept every old shape.
            }
          })
      })
    // 読書メモ (2026-12-14): a new synced table, nothing else. Adding a table
    // (no .upgrade()) is still allowed under the cloud-sync rule; keys are
    // app-generated UUID strings like the other tables.
    this.version(12).stores({
      readingNotes: 'id',
    })
    // 反応時間テスト (2026-12-16): another synced table, nothing else (no
    // .upgrade()). date: the prompt's "taken today" check; startedAt: the
    // recent-sessions comparison and the list order.
    this.version(13).stores({
      pvtSessions: 'id, date, startedAt',
    })
    // 不調日モードと振り返り (2026-12-29): another synced table, nothing else
    // (no .upgrade()). roughDay is an optional daily-page field (no index).
    // periodStart: the list order.
    this.version(14).stores({
      recoveryReviews: 'id, periodStart',
    })
    // Field-level saves (upsert) can leave a row with only some fields; fill
    // the rest on read (see readDefaults.ts). Hooks are not a schema change.
    this.dailyPages.hook('reading', fillDailyPage)
    this.monthlyPages.hook('reading', fillMonthlyPage)
    this.scheduleDays.hook('reading', fillScheduleDay)
    this.appSettings.hook('reading', fillAppSettings)
    this.readingNotes.hook('reading', fillReadingNote)
    this.pvtSessions.hook('reading', fillPvtSession)
    this.recoveryReviews.hook('reading', fillRecoveryReview)
  }
}

// Frozen copy for version(10) only (see above); new code uses lib/storyEntry.
function upgradeId(seen: Set<string>): string {
  let id: string
  do {
    try {
      id = crypto.randomUUID()
    } catch {
      id = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    }
  } while (seen.has(id))
  seen.add(id)
  return id
}

// The portfolio demo build (2026-12-20) uses its own DB name; production
// keeps 'journaling-app-db' (IS_DEMO is a build-time constant).
export const db = new JournalDB(dbNameFor(IS_DEMO))
