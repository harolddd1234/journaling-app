import type { HealthLogFields } from '@/db/types'
import { parseTimeToMinutes } from './sleep'

// 睡眠日誌（詳細）(2026-12-16, spec ◎体調ログ・◎DailyPage). The 4 new fields.

export const SLEEP_DIARY_KEYS = ['inBedTime', 'sleepLatencyMin', 'awakeningsCount', 'wasoMin'] as const

export const SLEEP_MINUTES_MAX = 600
export const SLEEP_LATENCY_OPTIONS = [5, 10, 15, 30, 45, 60, 90, 120] as const
// 2026-12-16「日次ページの見直し」: 10 and 45 added; 布団を出るまで
// (activityStartMinutes) uses the same buttons.
export const WASO_OPTIONS = [0, 5, 10, 15, 30, 45, 60, 90, 120] as const
export const ACTIVITY_START_OPTIONS = WASO_OPTIONS
export const AWAKENINGS_OPTIONS = [0, 1, 2, 3, 4, 5] as const
export const AWAKENINGS_LABELS = ['0', '1', '2', '3', '4', '5+'] as const

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function isValidTime(v: unknown): v is string {
  return typeof v === 'string' && TIME_RE.test(v)
}

export function clampSleepMinutes(n: number): number {
  return Math.min(SLEEP_MINUTES_MAX, Math.max(0, Math.round(n)))
}

/** Import: an integer 0..600, else undefined (dropped, not clamped). */
export function validSleepMinutes(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= SLEEP_MINUTES_MAX ? v : undefined
}

export function validAwakenings(v: unknown): number | undefined {
  return typeof v === 'number' && (AWAKENINGS_OPTIONS as readonly number[]).includes(v) ? v : undefined
}

export function hasSleepDiary(f: HealthLogFields): boolean {
  return SLEEP_DIARY_KEYS.some((k) => f[k] !== undefined)
}

/**
 * Minutes from inBedTime to wakeTime with the date rule shared with the
 * external analysis: for page date d, inBedTime at 12:00 or later is the day
 * before d, earlier is d itself; wakeTime is always d.
 */
export function inBedToWakeMinutes(inBedTime: string, wakeTime: string): number {
  const bed = parseTimeToMinutes(inBedTime)
  const bedAbs = bed >= 12 * 60 ? bed - 1440 : bed
  return parseTimeToMinutes(wakeTime) - bedAbs
}

const MAX_WINDOW_MIN = 20 * 60

/** Gray notes under the diary; empty unless a diary field is present. */
export function sleepDiaryWarnings(f: HealthLogFields): string[] {
  if (!hasSleepDiary(f)) return []
  const out: string[] = []
  if (f.inBedTime === undefined || f.wakeTime === undefined) return out
  const window = inBedToWakeMinutes(f.inBedTime, f.wakeTime)
  if (window <= 0 || window > MAX_WINDOW_MIN) {
    out.push('床に入った時刻と起床時刻の順番が合っていないかもしれません（保存はされています）')
    return out
  }
  if (f.sleepLatencyMin !== undefined || f.wasoMin !== undefined) {
    const awake = (f.sleepLatencyMin ?? 0) + (f.wasoMin ?? 0)
    if (awake >= window) {
      out.push('寝つくまで＋起きていた合計が、床に入ってから起床までの時間以上になっています（保存はされています）')
    }
  }
  return out
}

// 睡眠の質の物差し (2026-12-16). The value range and the field are unchanged.
export const SLEEP_QUALITY_WORDS: Record<number, string> = {
  1: 'とても悪い',
  2: '悪い',
  3: 'ふつう',
  4: '良い',
  5: 'とても良い',
}

export const SLEEP_QUALITY_NOTE = '朝の気分ではなく、夜の眠りそのもの（深さ・途切れなさ・満足感）を評価'
