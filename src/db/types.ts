export interface HabitRecord {
  habitId: string
  sortOrder: number
  name: string
  category: string
  attackCriteria: string
  defenseCriteria: string
  active: boolean
}

export interface GoalItem {
  id: string
  text: string
  // Free-text notes and a self-rated 1-10 progress level, both optional and
  // edited from the goal detail page (2026-09-14). achievementLevel starts as
  // a fixed 1-10 scale (reusing ScoreInput) rather than free text; whether
  // that's the right granularity will be judged after some real use.
  detailText?: string
  achievementLevel?: number
}

export interface ImprovementMetric {
  id: string
  label: string
  value: string
}

export interface MonthlyPageRecord {
  monthId: string
  goals: GoalItem[]
  topGoalIds: string[]
  improvementMetrics: ImprovementMetric[]
  updatedAt: string
}

// Time band of the day's last caffeine intake. Stored as a string (not 0-3)
// so the exported JSON reads on its own in the external Claude analysis.
// Boundaries are fixed in the spec; changing them means adding new values,
// never reinterpreting these.
export type CaffeineTimeBand = 'morning' | 'noon' | 'evening' | 'night'

// Every health-log field of a daily page, i.e. everything except
// date/highlight/storyEntries/updatedAt. HEALTH_LOG_KEYS (lib/healthLog.ts)
// must list exactly these keys; a compile-time check there enforces it.
export interface HealthLogFields {
  moodScore?: number
  sleepQuality?: number
  morningCondition?: number
  motivation?: number
  focusScore?: number
  alcoholAmount?: number
  caffeineAmount?: number
  caffeineLastTimeBand?: CaffeineTimeBand
  customFlags?: (boolean | undefined)[]
  bedTime?: string
  wakeTime?: string
  activityStartMinutes?: number
}

// The daily page's in-memory editing state: every key present (undefined =
// not entered) and customFlags always normalized to its fixed length.
export type HealthLog = { [K in Exclude<keyof HealthLogFields, 'customFlags'>]: HealthLogFields[K] | undefined } & {
  customFlags: (boolean | undefined)[]
}

export interface DailyPageRecord extends HealthLogFields {
  date: string
  highlight: string
  storyEntries: string[]
  updatedAt: string
}

export type HabitResultStatus = 'ATTACK' | 'DEFENSE'

export interface HabitResultRecord {
  id: string
  date: string
  habitId: string
  status: HabitResultStatus
  memo?: string
}

export interface CustomFlagLabel {
  label: string
  visible: boolean
}

export interface AppSettingsRecord {
  id: 'app'
  habitTrackerLimit: number
  improvementMetricsLimit: number
  customFlagLabels: CustomFlagLabel[]
  sleepBedTimeThreshold: string
  sleepWakeTimeThreshold: string
  lastExportPromptWeekKey?: string
  lastDailyMessageId?: string
  lastDailyMessageDate?: string
  updatedAt: string
}

// One pre-import backup of the whole DB, taken automatically just before an
// import is applied so the user has an in-app "undo" even if the browser
// download of the same snapshot is lost. Only the most recent few are kept.
export interface ImportSnapshotRecord {
  id?: number
  createdAt: string
  // The full export envelope, pre-serialized to a string. Stored as text
  // rather than a nested object to keep the row small/opaque and avoid
  // structured-clone cost on large datasets.
  envelope: string
}
