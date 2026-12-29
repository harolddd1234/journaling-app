import {
  HABIT_LIMIT_DEFAULT,
  IMPROVEMENT_METRICS_LIMIT_DEFAULT,
  SLEEP_BEDTIME_THRESHOLD_DEFAULT,
  SLEEP_WAKETIME_THRESHOLD_DEFAULT,
} from '@/lib/constants'

// Read-time defaults (クラウド同期 段階③, spec 更新履歴 2026-12-02「段階③の決定」).
// Saves write only the fields they change (upsert), so a row created that way
// holds just those fields, e.g. a day with only a health-log entry has no
// `highlight`. These fill the missing fields with defaults on every read that
// goes through Table.get/bulkGet/toArray/first (installed as Dexie 'reading'
// hooks in schema.ts). They only ADD missing fields, never rewrite present
// ones, so applying them twice is harmless. Collection.filter() sees the raw
// value, so filters must still tolerate missing fields.
//
// upsert/update/modify read rows internally without these hooks, so a filled
// default is never written back to the DB (and never synced).

type Row = Record<string, unknown>

function fill<T>(row: T, defaults: () => Row): T {
  if (row === undefined || row === null || typeof row !== 'object') return row
  const r = row as Row
  const d = defaults()
  let missing = false
  for (const k in d) {
    if (r[k] === undefined) {
      missing = true
      break
    }
  }
  if (!missing) return row
  const out: Row = { ...r }
  for (const k in d) if (out[k] === undefined) out[k] = d[k]
  return out as T
}

export function fillDailyPage<T>(row: T): T {
  return fill(row, () => ({ highlight: '', storyEntries: [], updatedAt: '' }))
}

export function fillMonthlyPage<T>(row: T): T {
  return fill(row, () => ({ goals: [], topGoalIds: [], improvementMetrics: [], updatedAt: '' }))
}

export function fillScheduleDay<T>(row: T): T {
  return fill(row, () => ({ patternId: null, patternName: null, idealSnapshot: null, actual: [], updatedAt: '' }))
}

// customFlagLabels is left to getAppSettings' normalizeCustomFlagLabels (it
// also repairs short arrays), so it is not defaulted here.
export function fillAppSettings<T>(row: T): T {
  return fill(row, () => ({
    habitTrackerLimit: HABIT_LIMIT_DEFAULT,
    improvementMetricsLimit: IMPROVEMENT_METRICS_LIMIT_DEFAULT,
    sleepBedTimeThreshold: SLEEP_BEDTIME_THRESHOLD_DEFAULT,
    sleepWakeTimeThreshold: SLEEP_WAKETIME_THRESHOLD_DEFAULT,
    updatedAt: '',
  }))
}

// 読書メモ: rows are created whole (add), so this only guards odd rows (e.g.
// a partial row arriving from another device).
export function fillReadingNote<T>(row: T): T {
  return fill(row, () => ({ title: '', progress: 10, createdAt: '', updatedAt: '' }))
}

// 反応時間テスト: rows are created whole (add); later writes touch only
// isPractice/excluded. This guards odd rows (e.g. a partial row from elsewhere).
export function fillPvtSession<T>(row: T): T {
  return fill(row, () => ({
    status: 'aborted',
    abortReason: null,
    isPractice: false,
    excluded: false,
    slot: null,
    preSleepiness: null,
    trials: [],
    updatedAt: '',
  }))
}

// 振り返り: written whole (put) or field by field when edited; this guards
// odd rows (e.g. a partial row arriving from another device).
export function fillRecoveryReview<T>(row: T): T {
  return fill(row, () => ({
    createdAt: '',
    updatedAt: '',
    onsetDate: null,
    onsetTimeSlot: null,
    signTags: [],
    signs: null,
    restActivities: null,
    recoveryTriggers: null,
    nextTime: null,
    externalClues: null,
  }))
}
