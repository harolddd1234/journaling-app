import Dexie, { type Table } from 'dexie'
import type {
  ApiKeySettingsRecord,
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
  }
}

export const db = new JournalDB()
