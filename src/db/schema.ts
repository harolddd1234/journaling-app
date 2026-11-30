import Dexie, { type Table } from 'dexie'
import type {
  AppSettingsRecord,
  CustomFlagLabel,
  DailyPageRecord,
  HabitRecord,
  HabitResultRecord,
  ImportSnapshotRecord,
  MonthlyPageRecord,
  ScheduleDayRecord,
  SchedulePatternRecord,
} from './types'
import { HABIT_LIMIT_DEFAULT, IMPROVEMENT_METRICS_LIMIT_DEFAULT } from '@/lib/constants'

export class JournalDB extends Dexie {
  habits!: Table<HabitRecord, string>
  monthlyPages!: Table<MonthlyPageRecord, string>
  dailyPages!: Table<DailyPageRecord, string>
  habitResults!: Table<HabitResultRecord, string>
  appSettings!: Table<AppSettingsRecord, string>
  schedulePatterns!: Table<SchedulePatternRecord, string>
  scheduleDays!: Table<ScheduleDayRecord, string>
  _importSnapshots!: Table<ImportSnapshotRecord, number>

  // The name is injectable only so the upgrade test can use its own database.
  constructor(name = 'journaling-app-db') {
    super(name)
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

export const db = new JournalDB()
