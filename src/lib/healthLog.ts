import type { CaffeineTimeBand, CustomFlagLabel, DailyPageRecord, HealthLog, HealthLogFields } from '@/db/types'
import { normalizeCustomFlags } from './customFlags'

// Every health-log field. Save, the "is this page empty" check and the daily
// page's initial state all iterate this list instead of naming fields one by
// one: saveDailyPage overwrites the whole record, so a field forgotten in a
// hand-written mapping would be silently wiped on every save.
export const HEALTH_LOG_KEYS = [
  'moodScore',
  'sleepQuality',
  'morningCondition',
  'motivation',
  'focusScore',
  'alcoholAmount',
  'caffeineAmount',
  'caffeineLastTimeBand',
  'customFlags',
  'bedTime',
  'wakeTime',
  'activityStartMinutes',
  // 睡眠日誌（詳細）(2026-12-16). Not prefilled from yesterday.
  'inBedTime',
  'sleepLatencyMin',
  'awakeningsCount',
  'wasoMin',
] as const satisfies readonly (keyof HealthLogFields)[]

export type HealthLogKey = (typeof HEALTH_LOG_KEYS)[number]

// Fails to compile when HealthLogFields gains a field missing from HEALTH_LOG_KEYS.
export const HEALTH_LOG_KEYS_EXHAUSTIVE: [Exclude<keyof HealthLogFields, HealthLogKey>] extends [never] ? true : never = true

export type HealthScaleKey =
  | 'sleepQuality'
  | 'morningCondition'
  | 'motivation'
  | 'moodScore'
  | 'focusScore'
  | 'alcoholAmount'
  | 'caffeineAmount'

export interface HealthScaleField {
  kind: 'scale'
  key: HealthScaleKey
  label: string
  // The only valid stored values (contiguous integers). Import validation and
  // the monthly summary's min/max are derived from this, never restated.
  options: readonly number[]
  // No longer entered (2026-12-16): left out of the daily input and the
  // monthly summary, but kept here so import validation keeps stored values.
  inputRetired?: true
  // Button text per option, e.g. "3+" for a top-out value. Index-aligned with options.
  labels?: readonly string[]
  hint?: string
}

export interface HealthTimeBandField {
  kind: 'timeBand'
  key: 'caffeineLastTimeBand'
  label: string
  summaryLabel: string
  hint: string
}

export type HealthButtonField = HealthScaleField | HealthTimeBandField

const SCORE_1_TO_5 = [1, 2, 3, 4, 5]

// Button-style health-log fields in display order, shared by the daily input
// (HealthLogSection), the monthly summary and import validation. Labels and
// order follow the daily input side.
export const HEALTH_BUTTON_FIELDS: readonly HealthButtonField[] = [
  // 睡眠の質's scale words live in its 「i」 note (HealthLogSection), not a hint.
  { kind: 'scale', key: 'sleepQuality', label: '睡眠の質', options: SCORE_1_TO_5 },
  { kind: 'scale', key: 'morningCondition', label: '起床時の体調', options: SCORE_1_TO_5 },
  { kind: 'scale', key: 'motivation', label: 'やる気・意欲', options: SCORE_1_TO_5 },
  { kind: 'scale', key: 'moodScore', label: '1日の満足度', options: SCORE_1_TO_5 },
  // 集中力: entered per event in the story diary since 2026-12-16.
  { kind: 'scale', key: 'focusScore', label: '集中力', options: SCORE_1_TO_5, inputRetired: true },
  { kind: 'scale', key: 'alcoholAmount', label: '飲酒量', options: [0, 1, 2, 3], labels: ['0', '1', '2', '3+'] },
  // 1杯 = カフェイン約100mg(コーヒー浸出液 約60mg/100ml 換算で約170ml)。
  {
    kind: 'scale',
    key: 'caffeineAmount',
    label: 'カフェイン',
    options: [0, 1, 2, 3, 4],
    labels: ['0', '1', '2', '3', '4+'],
    hint: '1杯≒コーヒー170ml/100mg',
  },
  { kind: 'timeBand', key: 'caffeineLastTimeBand', label: '最後の1杯', summaryLabel: '↳最後の1杯', hint: '〜11/〜15/〜18/18〜時' },
]

// Every scale field, retired ones included: import validation uses this.
export const HEALTH_SCALE_FIELDS: readonly HealthScaleField[] = HEALTH_BUTTON_FIELDS.filter(
  (f): f is HealthScaleField => f.kind === 'scale',
)

// What the daily input and the monthly summary show (retired fields left out).
export const HEALTH_INPUT_FIELDS: readonly HealthButtonField[] = HEALTH_BUTTON_FIELDS.filter(
  (f) => !(f.kind === 'scale' && f.inputRetired),
)

// Boundaries include the start and exclude the end; 0-5時台 counts as 夜.
export const CAFFEINE_TIME_BANDS: readonly { value: CaffeineTimeBand; label: string; ariaLabel: string }[] = [
  { value: 'morning', label: '朝', ariaLabel: '朝（6〜11時）' },
  { value: 'noon', label: '昼', ariaLabel: '昼（11〜15時）' },
  { value: 'evening', label: '夕', ariaLabel: '夕（15〜18時）' },
  { value: 'night', label: '夜', ariaLabel: '夜（18時〜翌6時）' },
]

export function isCaffeineTimeBand(v: unknown): v is CaffeineTimeBand {
  return CAFFEINE_TIME_BANDS.some((b) => b.value === v)
}

export function caffeineTimeBandLabel(v: CaffeineTimeBand): string {
  return CAFFEINE_TIME_BANDS.find((b) => b.value === v)?.label ?? ''
}

// "0 cups" and "a last cup at some time" contradict each other, so choosing 0
// clears the time band. Applied on input (so the screen and the DB never
// disagree), on save and on import. A band with no cup count is allowed
// ("drank some, count unknown").
export function applyCaffeineRules<T extends Pick<HealthLogFields, 'caffeineAmount' | 'caffeineLastTimeBand'>>(
  log: T,
): T {
  return log.caffeineAmount === 0 && log.caffeineLastTimeBand !== undefined
    ? { ...log, caffeineLastTimeBand: undefined }
    : log
}

// Where each field sits on the daily page (spec 更新履歴 2026-12-25): counted
// in the closed 体調ログ header ('summary'), inside the sleep diary (never
// counted: no "not entered" marks there, spec 2026-12-16), or no longer
// entered. Fails to compile when HEALTH_LOG_KEYS gains a field left out here.
export const HEALTH_LOG_KEY_GROUPS = {
  moodScore: 'summary',
  sleepQuality: 'summary',
  morningCondition: 'summary',
  motivation: 'summary',
  focusScore: 'retired',
  alcoholAmount: 'summary',
  caffeineAmount: 'summary',
  caffeineLastTimeBand: 'summary',
  customFlags: 'summary',
  bedTime: 'summary',
  wakeTime: 'summary',
  activityStartMinutes: 'sleepDiary',
  inBedTime: 'sleepDiary',
  sleepLatencyMin: 'sleepDiary',
  awakeningsCount: 'sleepDiary',
  wasoMin: 'sleepDiary',
} as const satisfies Record<HealthLogKey, 'summary' | 'sleepDiary' | 'retired'>

/** A custom yes/no slot shown on the daily page: switched on and named. */
export function isShownCustomFlag(flag: CustomFlagLabel): boolean {
  return flag.visible && flag.label.trim() !== ''
}

/** One input row; `id` matches the row's `data-field` on the daily page. */
export interface InputItem {
  id: string
  entered: boolean
}

/**
 * The 体調ログ inputs counted in its closed header, in screen order (sleep
 * diary excluded). `unsaved`: carried-over bed/wake times not saved yet; they
 * count as not entered until saved (user decision 2026-12-25).
 */
export function healthLogSummaryItems(
  log: HealthLog,
  flagLabels: readonly CustomFlagLabel[],
  unsaved: ReadonlySet<string>,
): InputItem[] {
  const items: InputItem[] = []
  const add = (id: string, v: unknown) => items.push({ id, entered: v !== undefined && !unsaved.has(id) })
  add('bedTime', log.bedTime)
  add('wakeTime', log.wakeTime)
  for (const f of HEALTH_INPUT_FIELDS) {
    // Not asked on a 0-cup day (same rule as the input).
    if (f.key === 'caffeineLastTimeBand' && log.caffeineAmount === 0) continue
    add(f.key, log[f.key])
  }
  flagLabels.forEach((flag, i) => {
    if (isShownCustomFlag(flag)) items.push({ id: `customFlags.${i}`, entered: (log.customFlags[i] ?? null) !== null })
  })
  return items
}

export function pickHealthLogFields(data: HealthLogFields): HealthLogFields {
  return Object.fromEntries(HEALTH_LOG_KEYS.map((k) => [k, data[k]])) as HealthLogFields
}

// `=== undefined`, never truthiness: 0 cups / 0 drinks are real entries.
export function isHealthLogEmpty(data: HealthLogFields): boolean {
  return HEALTH_LOG_KEYS.every((k) =>
    k === 'customFlags' ? normalizeCustomFlags(data.customFlags).every((f) => f === null) : data[k] === undefined,
  )
}

// Initial editing state for a day. Clock times inherit yesterday's value
// directly (prefilled and savable as-is). Every other field deliberately does
// NOT: button fields are only ever set by the user tapping (yesterday's value
// is shown as a dashed hint instead, see ScoreInput), and activityStartMinutes
// is a freshly-measured duration each day.
export function initialHealthLog(today: DailyPageRecord | undefined, prev: DailyPageRecord | undefined): HealthLog {
  const fields = Object.fromEntries(HEALTH_LOG_KEYS.map((k) => [k, today?.[k]])) as Omit<HealthLog, 'customFlags'>
  return {
    ...fields,
    customFlags: normalizeCustomFlags(today?.customFlags),
    bedTime: today?.bedTime ?? prev?.bedTime,
    wakeTime: today?.wakeTime ?? prev?.wakeTime,
  }
}
