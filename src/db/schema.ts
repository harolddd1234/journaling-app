import Dexie, { type Table } from 'dexie'
import type {
  DailyPageRecord,
  HabitRecord,
  HabitResultRecord,
  MonthlyPageRecord,
} from './types'

export class JournalDB extends Dexie {
  habits!: Table<HabitRecord, string>
  monthlyPages!: Table<MonthlyPageRecord, string>
  dailyPages!: Table<DailyPageRecord, string>
  habitResults!: Table<HabitResultRecord, string>

  constructor() {
    super('journaling-app-db')
    this.version(1).stores({
      habits: 'habitId, sortOrder',
      monthlyPages: 'monthId',
      dailyPages: 'date',
      habitResults: 'id, date, habitId, [date+habitId]',
    })
  }
}

export const db = new JournalDB()
