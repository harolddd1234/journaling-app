import type { DailyPageRecord, StoryStructured } from '@/db/types'
import { formatStoryText } from '@/lib/storyEntry'

// Every optional field of a structured story entry set, so the round trips
// below also cover the nested shape.
const FULL_STRUCTURED: Required<StoryStructured> = {
  timeSlot: 'other',
  otherLabel: 'ギタドラ',
  ratings: { focus: 2, mood: 3, sleepiness: 4, headache: 1 },
  event: '出来事',
  insight: '気づき',
  createdAt: '2026-10-14T10:00:00.000Z',
  updatedAt: '2026-10-14T11:00:00.000Z',
}

// A daily page with every field set. Typed Required<> on purpose: adding a
// field to DailyPageRecord makes this fail to compile until it's filled in,
// and the round-trip tests using it then catch any layer (save, export,
// import) that forgets to carry the new field.
export const FULL_DAILY_PAGE: Required<DailyPageRecord> = {
  date: '2026-10-14',
  highlight: 'ハイライト',
  storyEntries: [
    { id: 'story-1', text: 'ストーリー' },
    { id: 'story-2', text: formatStoryText(FULL_STRUCTURED), structured: FULL_STRUCTURED },
  ],
  moodScore: 4,
  sleepQuality: 3,
  morningCondition: 2,
  motivation: 5,
  focusScore: 1,
  alcoholAmount: 2,
  caffeineAmount: 3,
  caffeineLastTimeBand: 'evening',
  customFlags: [true, false, null, true, null],
  bedTime: '23:30',
  wakeTime: '07:00',
  activityStartMinutes: 15,
  inBedTime: '23:10',
  sleepLatencyMin: 0,
  awakeningsCount: 2,
  wasoMin: 30,
  roughDay: {
    enteredAt: '2026-10-14T10:05:00.000+09:00',
    enteredLate: true,
    bedBand: '1',
    wakeBand: '9-10',
    tags: ['headache', 'low_mood'],
    cancelledPlans: true,
  },
  updatedAt: '2026-10-14T12:00:00.000Z',
}
