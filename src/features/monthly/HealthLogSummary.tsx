import { Fragment, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getRecentDailyPages } from '@/db/dailyPages'
import { getAppSettings } from '@/db/appSettings'
import { addDays, todayStr } from '@/lib/date'
import type { DailyPageRecord } from '@/db/types'

const DAYS = 7
const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土']
const SCORE_MIN = 1
const SCORE_MAX = 5

type ScoreKey = 'moodScore' | 'sleepQuality' | 'morningCondition' | 'motivation'
type BoolKey = 'breakfastEaten' | 'alcoholConsumed' | 'medicationTaken'
type SleepMode = 'duration' | 'range'

const SCORE_ROWS: { label: string; key: ScoreKey }[] = [
  { label: '気分', key: 'moodScore' },
  { label: '睡眠の質', key: 'sleepQuality' },
  { label: '起床時体調', key: 'morningCondition' },
  { label: 'やる気', key: 'motivation' },
]

const BOOL_ROWS: { label: string; key: BoolKey; distinguishUnset?: boolean }[] = [
  { label: '朝食', key: 'breakfastEaten' },
  { label: '飲酒', key: 'alcoholConsumed' },
  // 服薬は飲み忘れ防止が目的のため、「なし」と「未記録」を区別表示する(他2項目は既存表示を維持)
  { label: '服薬', key: 'medicationTaken', distinguishUnset: true },
]

// 睡眠時間モード: 0-10時間を100%としてバー幅を表現
const DURATION_MAX_MINUTES = 10 * 60
// 時刻帯モード: 20:00始まり14時間(20:00〜10:00)の固定枠にクランプ
const RANGE_WINDOW_START_MINUTES = 20 * 60
const RANGE_WINDOW_MINUTES = 14 * 60

// 1-5点を20%-100%の高さに線形マッピング(font依存のブロック文字だと3-5点の差が
// 判別しづらいため、実際の高さを持つCSSバーで表現する)
function scoreHeightPct(value: number): number {
  return ((value - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)) * 80 + 20
}

function weekdayLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return WEEKDAY_LABELS[new Date(y, m - 1, d).getDay()]
}

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

function sleepDurationMinutes(bedMinutes: number, wakeMinutes: number): number {
  return wakeMinutes <= bedMinutes ? wakeMinutes + 1440 - bedMinutes : wakeMinutes - bedMinutes
}

function formatHours(minutes: number): string {
  return `${(minutes / 60).toFixed(1)}h`
}

interface SleepBar {
  left: number
  width: number
  valueLabel: string
  // バーが表示範囲を超えて頭打ちになっている(ラベルの実数値と見た目が乖離する)か
  clamped: boolean
}

function sleepBar(page: DailyPageRecord | undefined, mode: SleepMode): SleepBar | undefined {
  const bedTime = page?.bedTime
  const wakeTime = page?.wakeTime
  if (!bedTime || !wakeTime) return undefined

  const bedMinutes = parseTimeToMinutes(bedTime)
  const wakeMinutes = parseTimeToMinutes(wakeTime)
  // 就寝・起床が同時刻の入力は「24時間睡眠」ではなく未入力と同じ扱いにする
  if (bedMinutes === wakeMinutes) return undefined

  const durationMinutes = sleepDurationMinutes(bedMinutes, wakeMinutes)

  if (mode === 'duration') {
    const rawWidth = (durationMinutes / DURATION_MAX_MINUTES) * 100
    return { left: 0, width: Math.min(100, rawWidth), valueLabel: formatHours(durationMinutes), clamped: rawWidth > 100 }
  }

  const relativeStart = (((bedMinutes - RANGE_WINDOW_START_MINUTES) % 1440) + 1440) % 1440
  const left = Math.min(100, (relativeStart / RANGE_WINDOW_MINUTES) * 100)
  const rawWidth = (durationMinutes / RANGE_WINDOW_MINUTES) * 100
  const width = Math.min(100 - left, rawWidth)
  return { left, width, valueLabel: `${bedTime}-${wakeTime}`, clamped: left < 100 && rawWidth > 100 - left }
}

export function HealthLogSummary() {
  const recentPages = useLiveQuery(() => getRecentDailyPages(DAYS), [])
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const [sleepMode, setSleepMode] = useState<SleepMode>('duration')

  if (recentPages === undefined) return null

  const medicationEnabled = appSettings?.medicationTrackingEnabled ?? true
  const boolRows = medicationEnabled ? BOOL_ROWS : BOOL_ROWS.filter((row) => row.key !== 'medicationTaken')

  const today = todayStr()
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(today, -(DAYS - 1 - i)))
  const pagesByDate = new Map<string, DailyPageRecord>(recentPages.map((p) => [p.date, p]))

  return (
    <div className="space-y-3 rounded border border-neutral-200 p-3 dark:border-neutral-800">
      <div className="space-y-1">
        <h2 className="text-xs font-medium text-neutral-500">体調ログ(直近7日)</h2>

        <div className="grid grid-cols-[4.5rem_repeat(7,1fr)] items-center gap-x-1 gap-y-1 text-center text-sm">
          <span />
          {dates.map((date) => (
            <span key={date} className="text-xs text-neutral-400">
              {weekdayLabel(date)}
            </span>
          ))}

          {SCORE_ROWS.map((row) => (
            <Fragment key={row.key}>
              <span className="text-left text-xs text-neutral-500">{row.label}</span>
              {dates.map((date) => {
                const value = pagesByDate.get(date)?.[row.key]
                return (
                  <span key={date} className="flex h-4 items-end justify-center">
                    {value === undefined ? (
                      <span className="text-neutral-300 dark:text-neutral-700">・</span>
                    ) : (
                      <span
                        className="w-2.5 rounded-sm bg-neutral-500 dark:bg-neutral-400"
                        style={{ height: `${scoreHeightPct(value)}%` }}
                      />
                    )}
                  </span>
                )
              })}
            </Fragment>
          ))}

          {boolRows.map((row) => (
            <Fragment key={row.key}>
              <span className="text-left text-xs text-neutral-500">{row.label}</span>
              {dates.map((date) => {
                const value = pagesByDate.get(date)?.[row.key]
                return (
                  <span key={date} className="leading-none">
                    {value ? '█' : row.distinguishUnset && value === false ? '□' : ''}
                  </span>
                )
              })}
            </Fragment>
          ))}
        </div>
      </div>

      <div className="space-y-1 border-t border-neutral-200 pt-2 dark:border-neutral-800">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium text-neutral-500">
            {sleepMode === 'duration' ? '睡眠時間' : '就寝・起床時刻'}
          </h3>
          <div className="flex gap-1">
            <button
              type="button"
              aria-label="睡眠時間で表示"
              aria-pressed={sleepMode === 'duration'}
              onClick={() => setSleepMode('duration')}
              className={`rounded px-1.5 py-0.5 text-xs ${
                sleepMode === 'duration'
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                  : 'text-neutral-400'
              }`}
            >
              ⏱
            </button>
            <button
              type="button"
              aria-label="就寝・起床時刻で表示"
              aria-pressed={sleepMode === 'range'}
              onClick={() => setSleepMode('range')}
              className={`rounded px-1.5 py-0.5 text-xs ${
                sleepMode === 'range'
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                  : 'text-neutral-400'
              }`}
            >
              🕐
            </button>
          </div>
        </div>

        {dates.map((date) => {
          const bar = sleepBar(pagesByDate.get(date), sleepMode)
          return (
            <div key={date} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-x-1 text-xs">
              <span className="text-neutral-400">{weekdayLabel(date)}</span>
              <span className="relative h-3 rounded bg-neutral-100 dark:bg-neutral-800">
                {bar && (
                  <span
                    className="absolute inset-y-0 rounded bg-neutral-500 dark:bg-neutral-400"
                    style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                  />
                )}
                {bar?.clamped && (
                  <span
                    className="absolute inset-y-0 right-0 flex items-center text-[10px] leading-none text-white dark:text-neutral-900"
                    title="表示範囲を超えています"
                  >
                    ▸
                  </span>
                )}
              </span>
              <span className="shrink-0 text-right whitespace-nowrap text-neutral-500">
                {bar?.valueLabel ?? ''}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
