import Dexie, { type Table } from 'dexie'
import type {
  ApiKeySettingsRecord,
  AppSettingsRecord,
  DailyPageRecord,
  HabitRecord,
  HabitResultRecord,
  MonthlyPageRecord,
  ReviewInsightRecord,
} from './types'

export class JournalDB extends Dexie {
  habits!: Table<HabitRecord, string>
  monthlyPages!: Table<MonthlyPageRecord, string>
  dailyPages!: Table<DailyPageRecord, string>
  habitResults!: Table<HabitResultRecord, string>
  reviewInsights!: Table<ReviewInsightRecord, string>
  apiKeySettings!: Table<ApiKeySettingsRecord, string>
  appSettings!: Table<AppSettingsRecord, string>

  constructor() {
    super('journaling-app-db')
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
  }
}

export const db = new JournalDB()
