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
  // Empty slots are null (v11+). Older shapes may still be in the DB or in a
  // backup, so read through lib/customFlags normalizeCustomFlags.
  customFlags?: (boolean | null)[]
  bedTime?: string
  wakeTime?: string
  // 目覚め→布団を出るまでの分 (user-confirmed meaning, 2026-12-16).
  activityStartMinutes?: number
  // 睡眠日誌（詳細）(2026-12-16). All optional; not entered = key absent, and
  // 0 is a real answer. The last awakening is wakeTime and leaving bed is
  // wakeTime + activityStartMinutes, so there are no fields for those.
  inBedTime?: string
  sleepLatencyMin?: number
  // 0-5; 5 means 「5回以上」.
  awakeningsCount?: number
  wasoMin?: number
}

// The daily page's in-memory editing state: every key present (undefined =
// not entered) and customFlags always normalized to its fixed length.
export type HealthLog = { [K in Exclude<keyof HealthLogFields, 'customFlags'>]: HealthLogFields[K] | undefined } & {
  customFlags: (boolean | null)[]
}

// --- ストーリー日記 (2026-11-30: string[] -> StoryEntry[]) -------------------
// Time slot of a 「出来事を記録」 entry. Stored as a readable string for the
// external Claude analysis. NOT the same scale as CaffeineTimeBand: its
// 'morning' is 5:00-9:00 here vs 6:00-11:00 there. Changing a boundary later
// means adding a new value, never reinterpreting these.
export type StoryTimeSlot = 'prevNight' | 'morning' | 'forenoon' | 'afternoon' | 'evening' | 'other'

export type StoryRatingKey = 'focus' | 'mood' | 'sleepiness' | 'headache'

export type StoryRating = 1 | 2 | 3 | 4 | 5

// Only answered keys are present (unanswered != any value).
export type StoryRatings = Partial<Record<StoryRatingKey, StoryRating>>

export interface StoryStructured {
  timeSlot: StoryTimeSlot
  // Free text for timeSlot 'other' only (e.g. ギタドラ, 通院). Optional.
  otherLabel?: string
  ratings: StoryRatings
  event: string
  insight?: string
  createdAt: string
  updatedAt: string
}

export interface StoryEntry {
  id: string
  // For an entry with `structured`, a derived value rebuilt from it on every
  // save/import (lib/storyEntry formatStoryText) and never edited by hand.
  // Kept so the JSON reads on its own and as the rollback path to string[].
  text: string
  structured?: StoryStructured
}

// --- 不調日モード・振り返り (2026-12-29) -----------------------------------
// Rough-band values are fixed strings read by the external weekly analysis;
// labels live in lib/roughDay.ts. Changing a band later means adding a value.
export type RoughBedBand = '-23' | '0' | '1' | '2+' | 'unknown'
export type RoughWakeBand = '-7' | '8' | '9-10' | '11+' | 'unknown'
export type RoughTag = 'headache' | 'sleepiness' | 'fatigue' | 'low_mood' | 'anxiety' | 'drank_too_much' | 'poor_sleep'
export type SignTag = RoughTag | 'overslept' | 'want_cancel' | 'avoid_people'

// Present only on days recorded in 不調日モード (absent otherwise, never null).
// 体調 and ひとこと go to the existing morningCondition/highlight.
export interface RoughDay {
  // First save in 不調日モード, ISO 8601 with the device offset (like PVT).
  enteredAt: string
  // First saved after the page date (device calendar, 0:00 boundary). Never changed later.
  enteredLate: boolean
  bedBand: RoughBedBand | null
  wakeBand: RoughWakeBand | null
  // Table order, no duplicates.
  tags: RoughTag[]
  cancelledPlans: true | null
}

export interface DailyPageRecord extends HealthLogFields {
  date: string
  highlight: string
  storyEntries: StoryEntry[]
  roughDay?: RoughDay
  updatedAt: string
}

export interface RecoveryReviewRecord {
  id: string
  periodStart: string
  periodEnd: string
  // UTC ISO 8601, like the other updatedAt fields.
  createdAt: string
  updatedAt: string
  // null = わからない / not entered. Never after periodEnd.
  onsetDate: string | null
  onsetTimeSlot: StoryTimeSlot | null
  signTags: SignTag[]
  signs: string | null
  restActivities: string | null
  recoveryTriggers: string | null
  nextTime: string | null
  externalClues: string | null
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
  // 反応時間テストの促し (2026-12-16). Unset = on.
  pvtPromptEnabled?: boolean
  // 反応テスト1回の回数 (5-30, absent = 10). Read through pvtMaxStimuliOf.
  pvtMaxStimuli?: number
  // Prompts closed on `date` (ignored on any other day). Written whole.
  pvtPromptDismissed?: PvtPromptDismissed
  // Export-only (the SLEEP_QUALITY_ANCHORS_SINCE constant); never stored.
  sleepQualityAnchorsSince?: string
  // Export-only (SLEEP_QUALITY_ANCHORS_HIDDEN_SINCE); never stored.
  sleepQualityAnchorsHiddenSince?: string
  updatedAt: string
}

// --- 反応時間テスト PVT-B (2026-12-16, DB version 13) -----------------------

// 回: wake 5:00-11:59 / midday 12:00-17:59 / evening 18:00-23:59.
export type PvtSlot = 'wake' | 'midday' | 'evening'

export interface PvtPromptDismissed {
  date: string
  slots: PvtSlot[]
  allDay: boolean
}

export type PvtInputType = 'touch' | 'mouse' | 'keyboard'

export interface PvtProtocol {
  name: 'PVT-B'
  durationSec: number
  feedbackMs: number
  waitMinMs: number
  waitMaxMs: number
  falseStartWaitMinMs: number
  falseStartWaitMaxMs: number
  lapseThresholdMs: number
  falseStartThresholdMs: number
  timeoutMs: number
  scoringVersion: number
  // The count it ends at (5-30; 2026-12-16 回数制). Absent on sessions taken
  // before that change (3-minute test); left absent, never filled in.
  maxStimuli?: number
}

// Times are ms since the test started (end of the countdown).
export interface PvtTrial {
  type: 'response' | 'falseStart' | 'timeout'
  stimulusAtMs: number | null
  rtMs: number | null
  respondedAtMs: number | null
  input: PvtInputType | null
}

export interface PvtSummary {
  nStimuli: number
  nValid: number
  falseStarts: number
  lapses355: number
  lapses500: number
  medianRtMs: number | null
  meanRtMs: number | null
  meanSpeed: number | null
  slowest10Speed: number | null
  fastest10RtMs: number | null
  score: number | null
}

export interface PvtDevice {
  inputType: PvtInputType
  coarsePointer: boolean
  platform: string
  userAgent: string
  appVersion: string
  timingSource: 'event' | 'now'
}

export interface PvtSessionRecord {
  id: string
  // Device calendar date (0:00 boundary) the test started.
  date: string
  // ISO 8601 with the device's offset, e.g. 2026-12-16T09:12:03.120+09:00.
  startedAt: string
  endedAt: string
  slot: PvtSlot | null
  timeSlot: StoryTimeSlot
  status: 'completed' | 'aborted'
  abortReason: 'background' | 'user' | 'unknown' | null
  isPractice: boolean
  excluded: boolean
  protocol: PvtProtocol
  device: PvtDevice
  preSleepiness: number | null
  trials: PvtTrial[]
  summary: PvtSummary
  updatedAt: string
}

// --- 理想と現状のスケジュール (2026-11-17) ---------------------------------
// Times are minutes since 5:00 of the schedule day (the day runs 5:00 to the
// next day's 4:59), so an item spanning midnight is still start < end and the
// "no later than next 5:00" cap is simply endMin <= 1440.

export type ScheduleMarker = 'blue' | 'red' | 'yellow'

export interface ScheduleItem {
  id: string
  title: string
  startMin: number
  endMin: number
  memo: string | null
  marker: ScheduleMarker | null
  centerPin: boolean
}

export interface ActualItem extends ScheduleItem {
  // Id of the ideal item this was picked from (for later gap analysis), or
  // null when the title was typed freely. May point at an item that no longer
  // exists after the pattern was edited; that's intentional (v1 doesn't use it).
  idealItemId: string | null
}

export interface SchedulePatternRecord {
  id: string
  name: string
  // 0 = Sunday .. 6 = Saturday. A weekday belongs to at most one pattern.
  weekdays: number[]
  items: ScheduleItem[]
  // Schedule day (5:00 boundary) the pattern was created. Weekday auto-apply
  // never reaches days before this, so a new pattern doesn't rewrite history.
  createdDate: string
  sortOrder: number
  updatedAt: string
}

export interface ScheduleDayRecord {
  // Schedule day key (5:00 boundary), YYYY-MM-DD.
  date: string
  patternId: string | null
  patternName: string | null
  // null = not frozen yet: the ideal is resolved live from the patterns.
  // Frozen (non-null) when the day is manually switched, or when a pattern
  // change is committed while this day is already in the past.
  idealSnapshot: ScheduleItem[] | null
  actual: ActualItem[]
  updatedAt: string
}

// 読書メモ (2026-12-14, DB version 12). One book per row. Saved field by
// field (add once, then update), so progress and finishedDate are always
// written together. finishedDate is present only while progress is 100 (an
// imported 100% row may lack it: 「読了日不明」).
export interface ReadingNoteRecord {
  id: string
  title: string
  author?: string
  genre?: string
  // 10..100 in steps of 10. New books start at 10 (no 0% / 未着手 state).
  progress: number
  // Local calendar date (YYYY-MM-DD, 0:00 boundary) the book reached 100%.
  finishedDate?: string
  summary?: string
  highlights?: string
  note?: string
  createdAt: string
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
