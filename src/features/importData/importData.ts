import { HABIT_LIMIT_MAX, IMPROVEMENT_METRICS_LIMIT_MAX } from '@/lib/constants'
import { customFlagsForStorage, normalizeCustomFlagLabels } from '@/lib/customFlags'
import { applyCaffeineRules, HEALTH_SCALE_FIELDS, isCaffeineTimeBand, type HealthScaleKey } from '@/lib/healthLog'
import { EXPORT_TABLE_NAMES } from '@/db/export'
import { addDays } from '@/lib/date'
import { normalizeStoryEntries, type StoryNormalizeStats } from '@/lib/storyEntry'
import { normalizeProgress, optionalText, PROGRESS_DONE } from '@/lib/readingNotes'
import { clampSleepMinutes, isValidTime, validAwakenings, validSleepMinutes } from '@/lib/sleepDiary'
import { isPvtSlot, PVT_PROTOCOL, pvtMaxStimuliOf, summarizeTrials } from '@/lib/pvt'
import { isStoryTimeSlot } from '@/lib/storyEntry'
import { checkRoughDay } from '@/lib/roughDay'
import { answersFrom, hasAnyAnswer } from '@/lib/recoveryReview'
import { spansOverlap } from '@/lib/roughPeriods'
import {
  computeFreezes,
  dedupeWeekdays,
  EARLIEST_FREEZE_DATE,
  isRealDate,
  normalizeWeekdays,
  sanitizeActualItem,
  sanitizeScheduleItem,
  scheduleDateOf,
} from '@/lib/schedule'
import type { ExportData, ExportTableName } from '@/db/export'
import type {
  AppSettingsRecord,
  CustomFlagLabel,
  DailyPageRecord,
  GoalItem,
  HabitRecord,
  HabitResultRecord,
  ImprovementMetric,
  MonthlyPageRecord,
  PvtDevice,
  PvtInputType,
  PvtProtocol,
  PvtSessionRecord,
  PvtSummary,
  PvtTrial,
  ReadingNoteRecord,
  RecoveryReviewRecord,
  ScheduleDayRecord,
  ScheduleItem,
  SchedulePatternRecord,
} from '@/db/types'

// A backup file larger than this is refused before we ever hand it to
// JSON.parse: multi-MB parses block the main thread and can crash the tab on
// weaker phones. Real backups are tens of KB to low single-digit MB.
export const MAX_IMPORT_FILE_BYTES = 30 * 1024 * 1024

export type ImportFileErrorKind = 'too-large' | 'parse' | 'shape' | 'version-newer' | 'validation'

// The only data shape the app ever exported before the versioned envelope
// existed (export.ts shipped at Dexie version 5). A file with no
// schemaVersion is therefore treated as v5 and run through the same shape
// migration as any other older backup.
export const LEGACY_SCHEMA_VERSION = 5

export class ImportFileError extends Error {
  kind: ImportFileErrorKind
  constructor(kind: ImportFileErrorKind, message: string) {
    super(message)
    this.name = 'ImportFileError'
    this.kind = kind
  }
}

export interface ParsedImport {
  data: ExportData
  sourceSchemaVersion: number
  exportedAt: string | null
  counts: Record<ExportTableName, number>
  /** Non-fatal repairs made during validation (e.g. records skipped). */
  warnings: string[]
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/
const TIME_RE = /^\d{2}:\d{2}$/

// --- low-level coercion helpers -------------------------------------------------

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function fail(message: string): never {
  throw new ImportFileError('validation', message)
}

function reqObject(v: unknown, loc: string): Record<string, unknown> {
  if (!isPlainObject(v)) fail(`${loc} がオブジェクトではありません`)
  return v as Record<string, unknown>
}

function reqNonEmptyString(v: unknown, loc: string): string {
  if (typeof v !== 'string' || v.trim() === '') fail(`${loc} が空か文字列ではありません`)
  return v
}

function optString(v: unknown, loc: string, fallback = ''): string {
  if (v == null) return fallback
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  fail(`${loc} が文字列ではありません`)
}

function optStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.filter((x): x is string => typeof x === 'string')
}

function optBool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback
}

// Button-style health-log fields (scores, alcohol/caffeine amounts). Valid
// values come from the shared field definitions; out-of-range or non-numeric
// values drop the field rather than aborting the whole import (the record is
// still usable).
function optOption(v: unknown, options: readonly number[]): number | undefined {
  if (v == null) return undefined
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined
  const r = Math.round(v)
  return options.includes(r) ? r : undefined
}

function optScaleFields(o: Record<string, unknown>): Partial<Record<HealthScaleKey, number>> {
  const out: Partial<Record<HealthScaleKey, number>> = {}
  for (const field of HEALTH_SCALE_FIELDS) out[field.key] = optOption(o[field.key], field.options)
  return out
}

// activityStartMinutes: clamped into 0..SLEEP_MINUTES_MAX (not dropped like
// the 4 sleep diary minutes; spec 2026-12-16「日次ページの見直し」).
function optMinutes(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined
  return clampSleepMinutes(v)
}

function optTime(v: unknown): string | undefined {
  return typeof v === 'string' && TIME_RE.test(v) ? v : undefined
}

// 真に任意な文字列フィールド用。optStringと違い、欠落時は空文字ではなく
// undefinedを返す(「一度も表示していない」等の未設定状態と、空文字を区別する
// フィールドで使う)。
function optStringOrUndefined(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

function optDate(v: unknown): string | undefined {
  return typeof v === 'string' && DATE_RE.test(v) ? v : undefined
}

function clampLimit(v: unknown, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback
  return Math.min(max, Math.max(1, Math.round(v)))
}

// --- shape migration (source schemaVersion -> current) ------------------------

// Mirrors the data transforms schema.ts runs in version(3) and version(5), so
// a backup taken from an older DB can still be applied. Operates on loose
// records before per-field validation. In practice the exporter has only ever
// existed at data shape 5, so this is defensive.
function migrateRows(data: RawTables, fromVersion: number): RawTables {
  let daily = data.dailyPages
  const settings = data.appSettings

  if (fromVersion < 3) {
    daily = daily.map((r) => {
      const rec = { ...r }
      const note = typeof rec.storyNote === 'string' ? rec.storyNote.trim() : ''
      rec.storyEntries = note === '' ? [] : [note]
      delete rec.storyNote
      return rec
    })
  }

  if (fromVersion < 5) {
    daily = daily.map((r) => {
      const rec = { ...r }
      const flags = [rec.breakfastEaten, rec.alcoholConsumed, rec.medicationTaken, undefined, undefined]
      if (flags.some((f) => f !== undefined)) {
        rec.customFlags = flags.map((f) => (typeof f === 'boolean' ? f : undefined))
      }
      delete rec.breakfastEaten
      delete rec.alcoholConsumed
      delete rec.medicationTaken
      return rec
    })
  }

  // < 10 (storyEntries string[] -> { id, text }[]) needs no step here:
  // validateDailyPage normalizes every element by its own shape, which also
  // covers files whose stamp and content disagree.

  return { ...data, dailyPages: daily, appSettings: settings }
}

// --- per-table validation ----------------------------------------------------

function validateHabit(raw: unknown, i: number): HabitRecord {
  const o = reqObject(raw, `habits[${i}]`)
  return {
    habitId: reqNonEmptyString(o.habitId, `habits[${i}].habitId`),
    sortOrder: typeof o.sortOrder === 'number' && Number.isFinite(o.sortOrder) ? Math.round(o.sortOrder) : 0,
    name: optString(o.name, `habits[${i}].name`),
    category: optString(o.category, `habits[${i}].category`),
    attackCriteria: optString(o.attackCriteria, `habits[${i}].attackCriteria`),
    defenseCriteria: optString(o.defenseCriteria, `habits[${i}].defenseCriteria`),
    active: optBool(o.active),
  }
}

function optAchievementLevel(v: unknown): number | undefined {
  if (v == null) return undefined
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined
  const r = Math.round(v)
  return r < 1 || r > 10 ? undefined : r
}

function validateGoalItem(raw: unknown, loc: string): GoalItem {
  const o = reqObject(raw, loc)
  const detailText = o.detailText == null ? undefined : optString(o.detailText, `${loc}.detailText`)
  const achievementLevel = optAchievementLevel(o.achievementLevel)
  return {
    id: reqNonEmptyString(o.id, `${loc}.id`),
    text: optString(o.text, `${loc}.text`),
    ...(detailText ? { detailText } : {}),
    ...(achievementLevel !== undefined ? { achievementLevel } : {}),
  }
}

function validateMetric(raw: unknown, loc: string): ImprovementMetric {
  const o = reqObject(raw, loc)
  return {
    id: reqNonEmptyString(o.id, `${loc}.id`),
    label: optString(o.label, `${loc}.label`),
    value: optString(o.value, `${loc}.value`),
  }
}

function validateMonthlyPage(raw: unknown, i: number): MonthlyPageRecord {
  const o = reqObject(raw, `monthlyPages[${i}]`)
  const monthId = reqNonEmptyString(o.monthId, `monthlyPages[${i}].monthId`)
  if (!MONTH_RE.test(monthId)) fail(`monthlyPages[${i}].monthId の形式が不正です (${monthId})`)
  const goals = Array.isArray(o.goals) ? o.goals.map((g, j) => validateGoalItem(g, `monthlyPages[${i}].goals[${j}]`)) : []
  const goalIds = new Set(goals.map((g) => g.id))
  const topGoalIds = optStringArray(o.topGoalIds).filter((id) => goalIds.has(id))
  const improvementMetrics = Array.isArray(o.improvementMetrics)
    ? o.improvementMetrics.map((m, j) => validateMetric(m, `monthlyPages[${i}].improvementMetrics[${j}]`))
    : []
  return {
    monthId,
    goals,
    topGoalIds,
    improvementMetrics,
    updatedAt: optString(o.updatedAt, `monthlyPages[${i}].updatedAt`, new Date().toISOString()),
  }
}

// storyEntries is checked per element, not by the file's schemaVersion: a
// pre-v10 app can still write the v10 shape into a backup it stamps 9 (see
// lib/storyEntry normalizeStoryEntries).
// 睡眠日誌 (2026-12-16): an out-of-range or non-integer value drops just that
// field (not clamped: a clamp would change its meaning) and is counted.
function sleepDiaryFields(
  o: Record<string, unknown>,
  stats: { sleepDropped: number },
): Pick<DailyPageRecord, 'inBedTime' | 'sleepLatencyMin' | 'awakeningsCount' | 'wasoMin'> {
  const take = <T>(key: string, valid: (v: unknown) => T | undefined): T | undefined => {
    const v = o[key]
    if (v == null) return undefined
    const ok = valid(v)
    if (ok === undefined) stats.sleepDropped++
    return ok
  }
  return {
    inBedTime: take('inBedTime', (v) => (isValidTime(v) ? v : undefined)),
    sleepLatencyMin: take('sleepLatencyMin', validSleepMinutes),
    awakeningsCount: take('awakeningsCount', validAwakenings),
    wasoMin: take('wasoMin', validSleepMinutes),
  }
}

function validateDailyPage(
  raw: unknown,
  i: number,
  story: StoryNormalizeStats,
  sleep: { sleepDropped: number },
  rough: { repaired: number },
): DailyPageRecord {
  const o = reqObject(raw, `dailyPages[${i}]`)
  const date = reqNonEmptyString(o.date, `dailyPages[${i}].date`)
  if (!DATE_RE.test(date)) fail(`dailyPages[${i}].date の形式が不正です (${date})`)
  const normalized = normalizeStoryEntries(o.storyEntries)
  story.dropped += normalized.stats.dropped
  story.demoted += normalized.stats.demoted
  story.reIssuedIds += normalized.stats.reIssuedIds
  const roughDay = checkRoughDay(o.roughDay)
  if (roughDay.repaired) rough.repaired++
  const page: DailyPageRecord = applyCaffeineRules({
    date,
    highlight: optString(o.highlight, `dailyPages[${i}].highlight`),
    storyEntries: normalized.entries,
    ...optScaleFields(o),
    caffeineLastTimeBand: isCaffeineTimeBand(o.caffeineLastTimeBand) ? o.caffeineLastTimeBand : undefined,
    // Any stored shape (undefined/null holes, the object form; see
    // lib/customFlags) becomes the null-filled array, or is omitted if empty.
    customFlags: customFlagsForStorage(o.customFlags),
    bedTime: optTime(o.bedTime),
    wakeTime: optTime(o.wakeTime),
    activityStartMinutes: optMinutes(o.activityStartMinutes),
    ...sleepDiaryFields(o, sleep),
    updatedAt: optString(o.updatedAt, `dailyPages[${i}].updatedAt`, new Date().toISOString()),
  })
  // Absent when not a 不調日モード day (never null; spec 2026-12-29).
  if (roughDay.value) page.roughDay = roughDay.value
  return page
}

// habitResults.id is a synthetic `${date}_${habitId}` key the app always
// rebuilds from those fields. Trusting a mismatched id in the file would
// create a row the app can't find and then a duplicate on the next write, so
// we rebuild it here and ignore whatever id the file carried.
function validateHabitResult(
  raw: unknown,
  i: number,
): { ok: true; record: HabitResultRecord } | { ok: false; reason: 'status' } {
  const o = reqObject(raw, `habitResults[${i}]`)
  const date = reqNonEmptyString(o.date, `habitResults[${i}].date`)
  if (!DATE_RE.test(date)) fail(`habitResults[${i}].date の形式が不正です (${date})`)
  const habitId = reqNonEmptyString(o.habitId, `habitResults[${i}].habitId`)
  if (o.status !== 'ATTACK' && o.status !== 'DEFENSE') return { ok: false, reason: 'status' }
  const memo = o.memo == null ? undefined : optString(o.memo, `habitResults[${i}].memo`)
  return {
    ok: true,
    record: { id: `${date}_${habitId}`, date, habitId, status: o.status, ...(memo ? { memo } : {}) },
  }
}

function validateCustomFlagLabels(v: unknown): CustomFlagLabel[] {
  const src = Array.isArray(v) ? v : []
  const coerced = src.map((x): CustomFlagLabel => {
    const o = isPlainObject(x) ? x : {}
    return { label: typeof o.label === 'string' ? o.label : '', visible: optBool(o.visible) }
  })
  return normalizeCustomFlagLabels(coerced)
}

// appSettings is a single row keyed 'app'. Only that row is taken; extra ids
// are dropped, and two 'app' rows are a real inconsistency worth aborting on.
function validateAppSettings(raw: unknown[]): AppSettingsRecord[] {
  const appRows = raw.filter((r) => isPlainObject(r) && r.id === 'app')
  if (appRows.length === 0) return []
  if (appRows.length > 1) fail("appSettings に id='app' の行が複数あります")
  const o = appRows[0] as Record<string, unknown>
  return [
    {
      id: 'app',
      habitTrackerLimit: clampLimit(o.habitTrackerLimit, HABIT_LIMIT_MAX, 5),
      improvementMetricsLimit: clampLimit(o.improvementMetricsLimit, IMPROVEMENT_METRICS_LIMIT_MAX, 3),
      customFlagLabels: validateCustomFlagLabels(o.customFlagLabels),
      sleepBedTimeThreshold: optTime(o.sleepBedTimeThreshold) ?? '00:00',
      sleepWakeTimeThreshold: optTime(o.sleepWakeTimeThreshold) ?? '07:00',
      // lastExportPromptWeekKey は2026-09-09追加時からこの検証に含まれておら
      // ず、インポートのたびに無条件で失われる既存バグだった(2026-09-15レ
      // ビューで発見・修正)。lastDailyMessageId/Date も同じ理由で追加する。
      lastExportPromptWeekKey: optStringOrUndefined(o.lastExportPromptWeekKey),
      lastDailyMessageId: optStringOrUndefined(o.lastDailyMessageId),
      lastDailyMessageDate: optDate(o.lastDailyMessageDate),
      // 反応テストの促し (2026-12-16). The day's dismissals (pvtPromptDismissed)
      // are not imported, and sleepQualityAnchorsSince / sleepQualityAnchorsHiddenSince are export-only.
      ...(typeof o.pvtPromptEnabled === 'boolean' ? { pvtPromptEnabled: o.pvtPromptEnabled } : {}),
      ...(typeof o.pvtMaxStimuli === 'number' && Number.isFinite(o.pvtMaxStimuli)
        ? { pvtMaxStimuli: pvtMaxStimuliOf(o.pvtMaxStimuli) }
        : {}),
      updatedAt: optString(o.updatedAt, 'appSettings.updatedAt', new Date().toISOString()),
    },
  ]
}

// --- schedule tables (2026-11-17) ------------------------------------------------

function sanitizeItems<T extends ScheduleItem>(
  v: unknown,
  sanitize: (raw: unknown) => T | null,
): { items: T[]; dropped: number } {
  const src = Array.isArray(v) ? v : []
  const items: T[] = []
  const seen = new Set<string>()
  let dropped = 0
  for (const raw of src) {
    const item = sanitize(raw)
    if (item === null || seen.has(item.id)) {
      dropped++
      continue
    }
    seen.add(item.id)
    items.push(item)
  }
  return { items, dropped }
}

function optNullableString(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null
}

function validateSchedulePattern(
  raw: unknown,
  i: number,
  today: string,
  counter: { dropped: number },
): SchedulePatternRecord {
  const o = reqObject(raw, `schedulePatterns[${i}]`)
  const { items, dropped } = sanitizeItems(o.items, sanitizeScheduleItem)
  counter.dropped += dropped
  // Missing / future createdDate -> treat as created on import day (it then
  // only auto-applies from today on). Absurdly old dates are clamped so a
  // later freeze can't walk tens of thousands of days.
  let createdDate = isRealDate(o.createdDate) && o.createdDate <= today ? o.createdDate : today
  if (createdDate < EARLIEST_FREEZE_DATE) createdDate = EARLIEST_FREEZE_DATE
  return {
    id: reqNonEmptyString(o.id, `schedulePatterns[${i}].id`),
    name: optString(o.name, `schedulePatterns[${i}].name`),
    weekdays: normalizeWeekdays(o.weekdays),
    items,
    createdDate,
    sortOrder: typeof o.sortOrder === 'number' && Number.isFinite(o.sortOrder) ? Math.round(o.sortOrder) : i,
    updatedAt: optString(o.updatedAt, `schedulePatterns[${i}].updatedAt`, new Date().toISOString()),
  }
}

function validateScheduleDay(raw: unknown, i: number, counter: { dropped: number }): ScheduleDayRecord {
  const o = reqObject(raw, `scheduleDays[${i}]`)
  if (!isRealDate(o.date)) fail(`scheduleDays[${i}].date の形式が不正です (${String(o.date)})`)
  let idealSnapshot: ScheduleItem[] | null = null
  if (Array.isArray(o.idealSnapshot)) {
    const r = sanitizeItems(o.idealSnapshot, sanitizeScheduleItem)
    counter.dropped += r.dropped
    idealSnapshot = r.items
  }
  const actual = sanitizeItems(o.actual, sanitizeActualItem)
  counter.dropped += actual.dropped
  return {
    date: o.date as string,
    patternId: optNullableString(o.patternId),
    patternName: optNullableString(o.patternName),
    idealSnapshot,
    actual: actual.items,
    updatedAt: optString(o.updatedAt, `scheduleDays[${i}].updatedAt`, new Date().toISOString()),
  }
}

/**
 * Validates both schedule tables, then freezes every day in the file that was
 * already in the past when the file was exported but still had no snapshot,
 * using the file's own patterns. That way the past ideal recorded on the
 * source device is what gets imported, even if this device's patterns differ
 * or the patterns aren't selected for import.
 */
function validateSchedule(
  migrated: RawTables,
  exportedAt: unknown,
  now: Date,
  warnings: string[],
): Pick<ExportData, 'schedulePatterns' | 'scheduleDays'> {
  const today = scheduleDateOf(now)
  const counter = { dropped: 0 }
  const rawPatterns = migrated.schedulePatterns.map((r, i) => validateSchedulePattern(r, i, today, counter))
  const { patterns, removed } = dedupeWeekdays([...rawPatterns].sort((a, b) => a.sortOrder - b.sortOrder))
  const days = migrated.scheduleDays.map((r, i) => validateScheduleDay(r, i, counter))

  if (counter.dropped > 0) {
    warnings.push(`スケジュールの予定 ${counter.dropped} 件を、内容が不正なためスキップしました。`)
  }
  if (removed > 0) {
    warnings.push('スケジュールのパターンで曜日が重なっていたため、先に並んでいるパターンを優先しました。')
  }

  const exported = typeof exportedAt === 'string' ? new Date(exportedAt) : null
  const exportDay = exported && !Number.isNaN(exported.getTime()) ? scheduleDateOf(exported) : today
  const frozen = computeFreezes(days, patterns, addDays(exportDay, -1), new Date().toISOString(), {
    onlyExisting: true,
  })
  const frozenByDate = new Map(frozen.map((d) => [d.date, d]))
  return { schedulePatterns: patterns, scheduleDays: days.map((d) => frozenByDate.get(d.date) ?? d) }
}

// --- reading notes (2026-12-14) ------------------------------------------------

/**
 * Bad rows are skipped with a warning rather than failing the whole import
 * (the other tables are still usable). Progress is snapped to 10..100;
 * finishedDate is kept only at 100%, and a 100% row without one is imported
 * as 「読了日不明」 (counted as finished, left out of the yearly charts).
 */
function validateReadingNotes(rows: Record<string, unknown>[], warnings: string[]): ReadingNoteRecord[] {
  const out: ReadingNoteRecord[] = []
  const seen = new Set<string>()
  let skipped = 0
  let duplicated = 0
  let undated = 0
  const now = new Date().toISOString()
  const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : undefined)
  for (const o of rows) {
    if (!isPlainObject(o) || typeof o.id !== 'string' || o.id.trim() === '' || typeof o.title !== 'string' || o.title.trim() === '') {
      skipped++
      continue
    }
    if (seen.has(o.id)) {
      duplicated++
      continue
    }
    seen.add(o.id)
    const progress = normalizeProgress(o.progress)
    const finishedDate = progress >= PROGRESS_DONE ? optDate(o.finishedDate) : undefined
    if (progress >= PROGRESS_DONE && finishedDate === undefined) undated++
    const rec: ReadingNoteRecord = {
      id: o.id,
      title: o.title.trim(),
      author: optionalText(optStringOrUndefined(o.author)),
      genre: optionalText(optStringOrUndefined(o.genre)),
      progress,
      finishedDate,
      summary: text(o.summary),
      highlights: text(o.highlights),
      note: text(o.note),
      createdAt: optStringOrUndefined(o.createdAt) ?? now,
      updatedAt: optStringOrUndefined(o.updatedAt) ?? now,
    }
    for (const k of Object.keys(rec) as (keyof ReadingNoteRecord)[]) if (rec[k] === undefined) delete rec[k]
    out.push(rec)
  }
  if (skipped > 0) warnings.push(`読書メモ ${skipped} 件を、タイトルかIDが不正なためスキップしました。`)
  if (duplicated > 0) warnings.push(`読書メモ ${duplicated} 件を、IDが重複していたためスキップしました。`)
  if (undated > 0) warnings.push(`読書メモ ${undated} 件は読了日がないため、「読了日不明」として取り込みます（年・月の集計には入りません）。`)
  return out
}

// --- 振り返り (2026-12-29) ------------------------------------------------

// Bad rows are skipped; a later row whose period overlaps an earlier one in
// the file is skipped too (spec: 期間が重なる振り返りは作らせない). Overlaps
// with this device's reviews are checked when applying (applyImport).
function validateRecoveryReviews(rows: Record<string, unknown>[], warnings: string[]): RecoveryReviewRecord[] {
  const out: RecoveryReviewRecord[] = []
  const seen = new Set<string>()
  let skipped = 0
  let duplicated = 0
  let overlapped = 0
  let onsetDropped = 0
  const now = new Date().toISOString()
  for (const o of rows) {
    const start = isPlainObject(o) ? optDate(o.periodStart) : undefined
    const end = isPlainObject(o) ? optDate(o.periodEnd) : undefined
    if (!isPlainObject(o) || typeof o.id !== 'string' || o.id.trim() === '' || !start || !end || start > end) {
      skipped++
      continue
    }
    if (seen.has(o.id)) {
      duplicated++
      continue
    }
    if (out.some((r) => spansOverlap({ start, end }, { start: r.periodStart, end: r.periodEnd }))) {
      overlapped++
      continue
    }
    const checked = answersFrom(o, end)
    if (!hasAnyAnswer(checked.answers)) {
      skipped++
      continue
    }
    if (checked.onsetDropped) onsetDropped++
    seen.add(o.id)
    out.push({
      id: o.id,
      periodStart: start,
      periodEnd: end,
      createdAt: optStringOrUndefined(o.createdAt) ?? now,
      updatedAt: optStringOrUndefined(o.updatedAt) ?? now,
      ...checked.answers,
    })
  }
  if (skipped > 0) warnings.push(`振り返り ${skipped} 件を、期間かIDが不正か中身が空のためスキップしました。`)
  if (duplicated > 0) warnings.push(`振り返り ${duplicated} 件を、IDが重複していたためスキップしました。`)
  if (overlapped > 0) warnings.push(`振り返り ${overlapped} 件を、ファイル内のほかの振り返りと期間が重なるためスキップしました。`)
  if (onsetDropped > 0) warnings.push(`振り返り ${onsetDropped} 件の「始まり」の日付が期間の最終日より後だったため、空にして取り込みます。`)
  return out
}

// --- 反応時間テスト (2026-12-16) ---------------------------------------------

const PVT_TRIAL_TYPES = ['response', 'falseStart', 'timeout'] as const
const PVT_INPUTS: readonly PvtInputType[] = ['touch', 'mouse', 'keyboard']

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function validTrial(v: unknown): PvtTrial | null {
  if (!isPlainObject(v)) return null
  if (!(PVT_TRIAL_TYPES as readonly unknown[]).includes(v.type)) return null
  const trial: PvtTrial = {
    type: v.type as PvtTrial['type'],
    stimulusAtMs: numOrNull(v.stimulusAtMs),
    rtMs: numOrNull(v.rtMs),
    respondedAtMs: numOrNull(v.respondedAtMs),
    input: PVT_INPUTS.includes(v.input as PvtInputType) ? (v.input as PvtInputType) : null,
  }
  // A valid response/timeout must carry its reaction time (the scoring uses it).
  if ((trial.type === 'response' || trial.type === 'timeout') && trial.rtMs === null) return null
  return trial
}

// maxStimuli is kept only when the file has it: sessions from before the
// count-based test (2026-12-16) stay without it rather than claiming 10.
function validProtocol(v: unknown): PvtProtocol {
  const { maxStimuli: _default, ...base } = PVT_PROTOCOL
  void _default
  if (!isPlainObject(v)) return base
  const out = { ...base } as Record<string, unknown>
  for (const k of [...Object.keys(base), 'maxStimuli'] as (keyof PvtProtocol)[]) {
    if (k === 'name') continue
    if (typeof v[k] === 'number' && Number.isFinite(v[k])) out[k] = v[k]
  }
  return out as unknown as PvtProtocol
}

function validDevice(v: unknown): PvtDevice {
  const o = isPlainObject(v) ? v : {}
  return {
    inputType: PVT_INPUTS.includes(o.inputType as PvtInputType) ? (o.inputType as PvtInputType) : 'touch',
    coarsePointer: optBool(o.coarsePointer, true),
    platform: typeof o.platform === 'string' ? o.platform : '',
    userAgent: typeof o.userAgent === 'string' ? o.userAgent : '',
    appVersion: typeof o.appVersion === 'string' ? o.appVersion : '',
    timingSource: o.timingSource === 'now' ? 'now' : 'event',
  }
}

const PVT_SUMMARY_KEYS: readonly (keyof PvtSummary)[] = [
  'nStimuli',
  'nValid',
  'falseStarts',
  'lapses355',
  'lapses500',
  'medianRtMs',
  'meanRtMs',
  'meanSpeed',
  'slowest10Speed',
  'fastest10RtMs',
  'score',
]

/**
 * Bad sessions (id, date or startedAt missing/invalid) and duplicate ids are
 * skipped with a warning. Malformed trials are dropped and the summary is then
 * recomputed from the rest; otherwise the file's summary is kept as written
 * (it may come from another scoringVersion).
 */
function validatePvtSessions(rows: Record<string, unknown>[], warnings: string[]): PvtSessionRecord[] {
  const out: PvtSessionRecord[] = []
  const seen = new Set<string>()
  let skipped = 0
  let duplicated = 0
  let droppedTrials = 0
  const now = new Date().toISOString()
  for (const o of rows) {
    if (
      !isPlainObject(o) ||
      typeof o.id !== 'string' ||
      o.id.trim() === '' ||
      optDate(o.date) === undefined ||
      typeof o.startedAt !== 'string' ||
      Number.isNaN(Date.parse(o.startedAt))
    ) {
      skipped++
      continue
    }
    if (seen.has(o.id)) {
      duplicated++
      continue
    }
    seen.add(o.id)
    const rawTrials = Array.isArray(o.trials) ? o.trials : []
    const trials = rawTrials.map(validTrial).filter((t): t is PvtTrial => t !== null)
    droppedTrials += rawTrials.length - trials.length
    const protocol = validProtocol(o.protocol)
    const fileSummary = isPlainObject(o.summary) ? o.summary : null
    const summaryOk =
      fileSummary !== null &&
      trials.length === rawTrials.length &&
      PVT_SUMMARY_KEYS.every((k) => fileSummary[k] === null || (typeof fileSummary[k] === 'number' && Number.isFinite(fileSummary[k])))
    const summary = summaryOk
      ? (Object.fromEntries(PVT_SUMMARY_KEYS.map((k) => [k, fileSummary[k]])) as unknown as PvtSummary)
      : summarizeTrials(trials, protocol)
    const sleepiness = o.preSleepiness
    out.push({
      id: o.id,
      date: o.date as string,
      startedAt: o.startedAt,
      endedAt: typeof o.endedAt === 'string' ? o.endedAt : o.startedAt,
      slot: isPvtSlot(o.slot) ? o.slot : null,
      timeSlot: isStoryTimeSlot(o.timeSlot) ? o.timeSlot : 'other',
      status: o.status === 'completed' ? 'completed' : 'aborted',
      abortReason:
        o.abortReason === 'background' || o.abortReason === 'user' || o.abortReason === 'unknown' ? o.abortReason : null,
      isPractice: optBool(o.isPractice),
      excluded: optBool(o.excluded),
      protocol,
      device: validDevice(o.device),
      preSleepiness:
        typeof sleepiness === 'number' && Number.isInteger(sleepiness) && sleepiness >= 1 && sleepiness <= 5 ? sleepiness : null,
      trials,
      summary,
      updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : now,
    })
  }
  if (skipped > 0) warnings.push(`反応テストの記録 ${skipped} 件を、ID・日付・開始時刻が不正なためスキップしました。`)
  if (duplicated > 0) warnings.push(`反応テストの記録 ${duplicated} 件を、IDが重複していたためスキップしました。`)
  if (droppedTrials > 0) warnings.push(`反応テストの試行 ${droppedTrials} 件を、内容が不正なためスキップしました（その回の結果は計算し直します）。`)
  return out
}

// --- envelope parsing --------------------------------------------------------

type RawTables = Record<ExportTableName, Record<string, unknown>[]>

function rawTableArray(data: Record<string, unknown>, name: ExportTableName): Record<string, unknown>[] {
  const v = data[name]
  if (v === undefined) return []
  if (!Array.isArray(v)) throw new ImportFileError('shape', `${name} が配列ではありません`)
  return v as Record<string, unknown>[]
}

/**
 * Parse + migrate + validate a backup file's text into a ready-to-write
 * ExportData. Pure (no Dexie) so it is fully unit-testable; the caller passes
 * the running app's schema version.
 */
export function parseImportText(
  text: string,
  fileSize: number,
  currentSchemaVersion: number,
  now: Date = new Date(),
): ParsedImport {
  if (fileSize > MAX_IMPORT_FILE_BYTES) {
    throw new ImportFileError('too-large', 'ファイルが大きすぎます（上限30MB）。')
  }

  let root: unknown
  try {
    root = JSON.parse(text)
  } catch {
    throw new ImportFileError('parse', 'JSONとして読み取れませんでした。ファイルが壊れている可能性があります。')
  }

  if (!isPlainObject(root)) {
    throw new ImportFileError('shape', 'バックアップファイルの形式ではありません。')
  }

  const rawVersion = root.schemaVersion
  let sourceVersion: number
  let data: Record<string, unknown>

  if (typeof rawVersion === 'number' && Number.isInteger(rawVersion)) {
    sourceVersion = rawVersion
    if (!isPlainObject(root.data)) {
      throw new ImportFileError('shape', 'バックアップファイルにデータが含まれていません。')
    }
    data = root.data
  } else {
    // Legacy pre-envelope export: the file itself is the table container.
    if (!EXPORT_TABLE_NAMES.some((n) => n in root)) {
      throw new ImportFileError('shape', 'バックアップファイルの形式ではありません。')
    }
    sourceVersion = LEGACY_SCHEMA_VERSION
    data = root
  }

  if (sourceVersion > currentSchemaVersion) {
    throw new ImportFileError(
      'version-newer',
      'このバックアップは新しいバージョンのアプリで作成されています。アプリを更新してから取り込んでください。',
    )
  }

  // Tables missing from the file (e.g. the schedule tables in a v8 backup)
  // come back as [], i.e. "nothing to import" for that table.
  const rawTables = Object.fromEntries(EXPORT_TABLE_NAMES.map((n) => [n, rawTableArray(data, n)])) as RawTables

  const migrated = migrateRows(rawTables, sourceVersion)
  const warnings: string[] = []
  if (sourceVersion < currentSchemaVersion) {
    warnings.push(`古い形式（v${sourceVersion}）のバックアップです。現在の形式に変換して取り込みます。`)
  }

  const habitResults: HabitResultRecord[] = []
  let skippedStatus = 0
  migrated.habitResults.forEach((r, i) => {
    const res = validateHabitResult(r, i)
    if (res.ok) habitResults.push(res.record)
    else skippedStatus++
  })
  if (skippedStatus > 0) {
    warnings.push(`習慣の記録 ${skippedStatus} 件を、状態の値が不正なためスキップしました。`)
  }

  const story: StoryNormalizeStats = { dropped: 0, demoted: 0, reIssuedIds: 0 }
  const sleep = { sleepDropped: 0 }
  const rough = { repaired: 0 }
  const dailyPages = migrated.dailyPages.map((r, i) => validateDailyPage(r, i, story, sleep, rough))
  if (rough.repaired > 0) {
    warnings.push(`不調日モードの記録 ${rough.repaired} 日分に不正な値があったため、その値を空にして取り込みます。`)
  }
  if (sleep.sleepDropped > 0) {
    warnings.push(`睡眠日誌の値 ${sleep.sleepDropped} 件を、範囲外か形式が不正なため取り込みませんでした。`)
  }
  if (story.dropped > 0) {
    warnings.push(`ストーリー日記の追記 ${story.dropped} 件を、内容が不正なためスキップしました。`)
  }
  if (story.demoted > 0) {
    warnings.push(`ストーリー日記の追記 ${story.demoted} 件を、付加情報（時間帯・状態）が不正なため通常の追記として取り込みました。`)
  }
  if (story.reIssuedIds > 0) {
    warnings.push(`ストーリー日記の追記 ${story.reIssuedIds} 件のIDが欠けているか重複していたため、振り直しました。`)
  }

  const result: ExportData = {
    habits: migrated.habits.map(validateHabit),
    monthlyPages: migrated.monthlyPages.map(validateMonthlyPage),
    dailyPages,
    habitResults,
    appSettings: validateAppSettings(migrated.appSettings),
    ...validateSchedule(migrated, root.exportedAt, now, warnings),
    readingNotes: validateReadingNotes(migrated.readingNotes, warnings),
    pvtSessions: validatePvtSessions(migrated.pvtSessions, warnings),
    recoveryReviews: validateRecoveryReviews(migrated.recoveryReviews, warnings),
  }

  const counts = Object.fromEntries(
    EXPORT_TABLE_NAMES.map((name) => [name, result[name].length]),
  ) as Record<ExportTableName, number>

  return {
    data: result,
    sourceSchemaVersion: sourceVersion,
    exportedAt: typeof root.exportedAt === 'string' ? root.exportedAt : null,
    counts,
    warnings,
  }
}

// --- selection / range helpers (pure) --------------------------------------

// Keyed by every exported table, so a new table can't be forgotten here.
export type ImportSelection = Record<ExportTableName, boolean>

// Tables keyed by a plain calendar date and therefore filterable by the range
// picker. The rest are all-or-nothing per checkbox. Single source of truth
// (the import view reads this too).
export const DATE_FILTERABLE_TABLES = [
  'dailyPages',
  'habitResults',
  'scheduleDays',
  'pvtSessions',
  'recoveryReviews',
] as const satisfies readonly ExportTableName[]

export function isDateFilterable(name: ExportTableName): boolean {
  return (DATE_FILTERABLE_TABLES as readonly ExportTableName[]).includes(name)
}

export interface ImportDateRange {
  start: string
  end: string
}

export function fullSelection(): ImportSelection {
  return Object.fromEntries(EXPORT_TABLE_NAMES.map((n) => [n, true])) as ImportSelection
}

function dateKeysOf(data: ExportData): string[] {
  return [
    ...data.dailyPages.map((p) => p.date),
    ...data.habitResults.map((r) => r.date),
    ...data.scheduleDays.map((d) => d.date),
    ...data.pvtSessions.map((s) => s.date),
    ...data.recoveryReviews.flatMap((r) => [r.periodStart, r.periodEnd]),
  ]
}

/** Min/max date present across the date-keyed tables, for clamping the picker. */
export function availableDateBounds(data: ExportData): ImportDateRange | null {
  let min: string | null = null
  let max: string | null = null
  for (const d of dateKeysOf(data)) {
    if (min === null || d < min) min = d
    if (max === null || d > max) max = d
  }
  return min !== null && max !== null ? { start: min, end: max } : null
}

/** Dates that carry any data, for the calendar's "has data" dots. */
export function datesWithData(data: ExportData): Set<string> {
  return new Set(dateKeysOf(data))
}

function inRange(date: string, range: ImportDateRange | null): boolean {
  if (!range) return true
  return date >= range.start && date <= range.end
}

/** Rows that will actually be written, per selected table (range applied). */
export function selectedRows(
  data: ExportData,
  selection: ImportSelection,
  range: ImportDateRange | null,
): ExportData {
  return {
    habits: selection.habits ? data.habits : [],
    monthlyPages: selection.monthlyPages ? data.monthlyPages : [],
    dailyPages: selection.dailyPages ? data.dailyPages.filter((p) => inRange(p.date, range)) : [],
    habitResults: selection.habitResults ? data.habitResults.filter((r) => inRange(r.date, range)) : [],
    appSettings: selection.appSettings ? data.appSettings : [],
    schedulePatterns: selection.schedulePatterns ? data.schedulePatterns : [],
    scheduleDays: selection.scheduleDays ? data.scheduleDays.filter((d) => inRange(d.date, range)) : [],
    // Not date-keyed: all or nothing, regardless of the range.
    readingNotes: selection.readingNotes ? data.readingNotes : [],
    pvtSessions: selection.pvtSessions ? data.pvtSessions.filter((s) => inRange(s.date, range)) : [],
    // A period: taken when it overlaps the range at all (spec 2026-12-29).
    recoveryReviews: selection.recoveryReviews
      ? data.recoveryReviews.filter((r) => !range || spansOverlap({ start: r.periodStart, end: r.periodEnd }, range))
      : [],
  }
}

export function dependencyWarnings(data: ExportData, selection: ImportSelection): string[] {
  const out: string[] = []
  if (selection.habitResults && !selection.habits && data.habits.length > 0) {
    out.push(
      '習慣の記録を取り込みますが「習慣」を取り込まないため、ローカルに無い習慣に紐づく記録は月次トラッカーに表示されません。',
    )
  }
  if (selection.dailyPages && !selection.appSettings && data.dailyPages.some((p) => p.customFlags)) {
    out.push(
      'あり/なしの記録を取り込みますが「アプリ設定」を取り込まないため、ラベル未設定のスロットは画面に表示されません。',
    )
  }
  if (
    selection.scheduleDays &&
    !selection.schedulePatterns &&
    data.scheduleDays.some((d) => d.idealSnapshot === null)
  ) {
    out.push(
      'スケジュールの記録を取り込みますが「スケジュールのパターン」を取り込まないため、理想が未確定の日（今日以降）はこの端末のパターンで表示されます。',
    )
  }
  return out
}
