import type { DailyPageRecord } from '@/db/types'

// A daily page with every field set. Typed Required<> on purpose: adding a
// field to DailyPageRecord makes this fail to compile until it's filled in,
// and the round-trip tests using it then catch any layer (save, export,
// import) that forgets to carry the new field.
export const FULL_DAILY_PAGE: Required<DailyPageRecord> = {
  date: '2026-10-14',
  highlight: 'ハイライト',
  storyEntries: ['ストーリー'],
  moodScore: 4,
  sleepQuality: 3,
  morningCondition: 2,
  motivation: 5,
  focusScore: 1,
  alcoholAmount: 2,
  caffeineAmount: 3,
  caffeineLastTimeBand: 'evening',
  customFlags: [true, false, undefined, true, undefined],
  bedTime: '23:30',
  wakeTime: '07:00',
  activityStartMinutes: 15,
  updatedAt: '2026-10-14T12:00:00.000Z',
}
