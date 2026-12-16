import { Fragment, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getRecentDailyPages } from '@/db/dailyPages'
import { getAppSettings } from '@/db/appSettings'
import { addDays, todayStr } from '@/lib/date'
import { normalizeCustomFlagLabels } from '@/lib/customFlags'
import { formatHours, formatHoursDelta, parseTimeToMinutes, sleepDurationMinutes } from '@/lib/sleep'
import { caffeineTimeBandLabel, HEALTH_INPUT_FIELDS, type HealthScaleKey } from '@/lib/healthLog'
import type { DailyPageRecord } from '@/db/types'

const DAYS = 7
const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土']

type SleepMode = 'duration' | 'range'
type ScoreMode = 'bar' | 'line'

// 行の順序・呼称は日次入力側と共通の HEALTH_INPUT_FIELDS から作る(入力を終えた集中力は出さない)。min/max は
// 各行のスケールを明示するもので、呼び出し漏れによる暗黙のデフォルト値依存
// （NaN化のリスク）を避けるため scoreHeightPct/scorePoints へ都度渡す
// （シニアエンジニアレビュー反映）。選択肢から導出し二重定義しない。
// 「3+」「4+」はそれぞれ3・4として扱う。
type SummaryRow =
  | { kind: 'scale'; label: string; key: HealthScaleKey; min: number; max: number }
  | { kind: 'timeBand'; label: string }

const SUMMARY_ROWS: SummaryRow[] = HEALTH_INPUT_FIELDS.map((field) =>
  field.kind === 'scale'
    ? {
        kind: 'scale',
        label: field.label,
        key: field.key,
        min: Math.min(...field.options),
        max: Math.max(...field.options),
      }
    : { kind: 'timeBand', label: field.summaryLabel },
)

// 最後の1杯の行: 0杯の日は空欄（「‐」=未記録と区別する）。
function timeBandCell(page: DailyPageRecord | undefined): string {
  if (page?.caffeineAmount === 0) return ''
  return page?.caffeineLastTimeBand ? caffeineTimeBandLabel(page.caffeineLastTimeBand) : '‐'
}

// 睡眠時間モード: 0-10時間を100%としてバー幅を表現
const DURATION_MAX_MINUTES = 10 * 60
// 時刻帯モード: 20:00始まり14時間(20:00〜10:00)の固定枠にクランプ
const RANGE_WINDOW_START_MINUTES = 20 * 60
const RANGE_WINDOW_MINUTES = 14 * 60
// 睡眠時間モードの色分け: 閾値との差(分)がこの範囲を超えると寝すぎ/大幅不足になる
const DURATION_COLOR_BAND_MINUTES = 2 * 60

// min-max点を20%-100%の高さに線形マッピング(font依存のブロック文字だと差が
// 判別しづらいため、実際の高さを持つCSSバーで表現する)
function scoreHeightPct(value: number, min: number, max: number): number {
  return ((value - min) / (max - min)) * 80 + 20
}

function weekdayLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return WEEKDAY_LABELS[new Date(y, m - 1, d).getDay()]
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

// 時刻帯モードの14時間表示枠(20:00〜翌10:00)における相対位置(%)。枠外の時刻は
// null を返し、縦線・シェーディングを描画しない(無言で誤った位置を示さないため)。
// 「閾値の設定自体」が枠外かどうかの判定にのみ使う。
function windowPositionPct(minutes: number): number | null {
  const relative = (((minutes - RANGE_WINDOW_START_MINUTES) % 1440) + 1440) % 1440
  return relative <= RANGE_WINDOW_MINUTES ? (relative / RANGE_WINDOW_MINUTES) * 100 : null
}

// 実測の就寝/起床時刻用。バー本体のclamped表示と同じ考え方で、枠を超えた分は
// nullで消さずに100%へクランプする。寝坊で起床が10:00を超えた場合など、実測が
// 枠外に出ても「閾値超過の遅れ」自体は途切れず見えるようにするため。
function windowPositionClampedPct(minutes: number): number {
  const relative = (((minutes - RANGE_WINDOW_START_MINUTES) % 1440) + 1440) % 1440
  return Math.min(100, (relative / RANGE_WINDOW_MINUTES) * 100)
}

function durationColorClass(page: DailyPageRecord | undefined, thresholdMinutes: number | null): string {
  const diff = durationDiffMinutes(page, thresholdMinutes)
  if (diff === null) return 'bg-neutral-500 dark:bg-neutral-400'
  if (diff > DURATION_COLOR_BAND_MINUTES) return 'bg-sky-500 dark:bg-sky-400'
  if (diff >= 0) return 'bg-emerald-500 dark:bg-emerald-400'
  if (diff >= -DURATION_COLOR_BAND_MINUTES) return 'bg-amber-500 dark:bg-amber-400'
  return 'bg-red-500 dark:bg-red-400'
}

function durationDiffMinutes(page: DailyPageRecord | undefined, thresholdMinutes: number | null): number | null {
  if (thresholdMinutes === null) return null
  const bedTime = page?.bedTime
  const wakeTime = page?.wakeTime
  if (!bedTime || !wakeTime) return null
  const bedMinutes = parseTimeToMinutes(bedTime)
  const wakeMinutes = parseTimeToMinutes(wakeTime)
  if (bedMinutes === wakeMinutes) return null
  return sleepDurationMinutes(bedMinutes, wakeMinutes) - thresholdMinutes
}

interface ScorePoint {
  x: number
  y: number
}

// x座標は各曜日列の「中央」に合わせる(列の左端〜右端いっぱいに7点を割り付ける
// と、SVGがcol-span-7で列7個ぶんの幅を占めているのに対し点の間隔が列の中心
// 間隔と一致せず、バー表示・曜日ヘッダーとズレて見えていたため)。0-100の範囲は
// 変更せず、はみ出し対策はSVG側のviewBoxを広げる形で行う(LINE_CHART_X_INSET参照)。
function scorePoints(values: (number | undefined)[], min: number, max: number): (ScorePoint | null)[] {
  const n = values.length
  return values.map((v, i) => {
    if (v === undefined) return null
    const x = ((i + 0.5) / n) * 100
    const y = 100 - ((v - min) / (max - min)) * 100
    return { x, y }
  })
}

// 折れ線グラフのマーカー(円, r=2.5)が週の最終日(x≈92.86%)で列の右端を越えて
// カードの枠外にはみ出す不具合の対策。viewBoxを左右にこの分だけ広げることで、
// 点の位置(0-100, 各曜日列の中央)自体は変えずに両端へ余白を確保する。
// overflow-visibleはスコア1点/5点時の上下はみ出し防止のために必要なため維持し、
// overflow-x-hiddenでのクリップは採用しない(overflow-x/overflow-yの一方だけを
// visible以外にすると、CSS Overflow仕様上もう一方のvisibleがautoとして計算され
// 上下のはみ出し防止が効かなくなる場合があるため)。
const LINE_CHART_X_INSET = 4
const LINE_CHART_VIEW_BOX = `${-LINE_CHART_X_INSET} 0 ${100 + LINE_CHART_X_INSET * 2} 100`

// 未記録日はnullで分断されるため、連続する区間だけを1本の折れ線にする
// (存在しない推移を線でつないで捏造しないため)
function segmentsFromPoints(points: (ScorePoint | null)[]): ScorePoint[][] {
  const segments: ScorePoint[][] = []
  let current: ScorePoint[] = []
  for (const p of points) {
    if (p === null) {
      if (current.length > 0) segments.push(current)
      current = []
    } else {
      current.push(p)
    }
  }
  if (current.length > 0) segments.push(current)
  return segments
}

export function HealthLogSummary() {
  const recentPages = useLiveQuery(() => getRecentDailyPages(DAYS), [])
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const [sleepMode, setSleepMode] = useState<SleepMode>('duration')
  const [scoreMode, setScoreMode] = useState<ScoreMode>('bar')

  if (recentPages === undefined) return null

  const customFlagLabels = normalizeCustomFlagLabels(appSettings?.customFlagLabels)
  const visibleFlagRows = customFlagLabels
    .map((flag, index) => ({ flag, index }))
    .filter(({ flag }) => flag.visible && flag.label.trim() !== '')

  const bedThresholdMinutes = parseTimeToMinutes(appSettings?.sleepBedTimeThreshold ?? '00:00')
  const wakeThresholdMinutes = parseTimeToMinutes(appSettings?.sleepWakeTimeThreshold ?? '07:00')
  const thresholdDurationMinutes =
    bedThresholdMinutes === wakeThresholdMinutes ? null : sleepDurationMinutes(bedThresholdMinutes, wakeThresholdMinutes)
  const bedThresholdLeft = windowPositionPct(bedThresholdMinutes)
  const wakeThresholdLeft = windowPositionPct(wakeThresholdMinutes)

  // 睡眠セクション見出しの直下に出す目標値（2段目・淡色）。閾値が無効
  // （入眠目標＝起床目標）なとき、および appSettings 未ロード中（既定値での
  // チラつき回避）は出さない。
  const sleepHint =
    appSettings === undefined || thresholdDurationMinutes === null
      ? null
      : sleepMode === 'duration'
        ? `目標 ${formatHours(thresholdDurationMinutes)}`
        : `目標 ${appSettings.sleepBedTimeThreshold}-${appSettings.sleepWakeTimeThreshold}`

  const today = todayStr()
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(today, -(DAYS - 1 - i)))
  const pagesByDate = new Map<string, DailyPageRecord>(recentPages.map((p) => [p.date, p]))

  return (
    <div className="space-y-3 rounded border border-neutral-200 p-3 dark:border-neutral-800">
      <div className="space-y-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-medium text-neutral-500">
              {sleepMode === 'duration' ? '睡眠時間' : '就寝・起床時刻'}
            </h3>
            {sleepHint !== null && <p className="text-[10px] leading-tight text-neutral-400">{sleepHint}</p>}
          </div>
          <div className="flex shrink-0 gap-1">
            <ModeButton active={sleepMode === 'duration'} label="睡眠時間で表示" onClick={() => setSleepMode('duration')}>
              ⏱
            </ModeButton>
            <ModeButton active={sleepMode === 'range'} label="就寝・起床時刻で表示" onClick={() => setSleepMode('range')}>
              🕐
            </ModeButton>
          </div>
        </div>

        {dates.map((date) => {
          const page = pagesByDate.get(date)
          const bar = sleepBar(page, sleepMode)
          const diffMinutes = sleepMode === 'duration' ? durationDiffMinutes(page, thresholdDurationMinutes) : null

          let bedDelay: { left: number; width: number } | null = null
          let wakeDelay: { left: number; width: number } | null = null
          if (sleepMode === 'range' && page?.bedTime && page?.wakeTime) {
            if (bedThresholdLeft !== null) {
              const actualLeft = windowPositionClampedPct(parseTimeToMinutes(page.bedTime))
              if (actualLeft > bedThresholdLeft) {
                bedDelay = { left: bedThresholdLeft, width: actualLeft - bedThresholdLeft }
              }
            }
            if (wakeThresholdLeft !== null) {
              const actualLeft = windowPositionClampedPct(parseTimeToMinutes(page.wakeTime))
              if (actualLeft > wakeThresholdLeft) {
                wakeDelay = { left: wakeThresholdLeft, width: actualLeft - wakeThresholdLeft }
              }
            }
          }

          return (
            // 3列目(時刻/時間ラベル)を固定幅にしているのは、autoのままだと
            // 各日の行が独立したgridインスタンスのため、ラベルが空(未記録)の
            // 行だけ2列目(バー用トラック)の実幅がずれ、閾値の縦線位置が
            // 記録済みの行と揃わなくなる不具合があったため。
            <div key={date} className="grid grid-cols-[4.5rem_1fr_5.5rem] items-center gap-x-1 text-xs">
              <span className="text-neutral-400">{weekdayLabel(date)}</span>
              <span className="relative h-4 rounded bg-neutral-100 dark:bg-neutral-800">
                {bar && (
                  <span
                    className={`absolute inset-y-0 rounded ${sleepMode === 'duration' ? durationColorClass(page, thresholdDurationMinutes) : 'bg-neutral-500 dark:bg-neutral-400'}`}
                    style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                  />
                )}
                {/* 遅延オーバーレイと閾値線はバーより後に描画し、バーの上に
                    重ねて可視化する(先に描くとバーの不透明な塗りに隠れて見えなくなる)。
                    入眠遅れ(赤)と起床遅れ(琥珀)は別の色にして区別できるようにする。 */}
                {bedDelay && (
                  <span
                    className="absolute inset-y-0 bg-red-500/40"
                    style={{ left: `${bedDelay.left}%`, width: `${bedDelay.width}%` }}
                  />
                )}
                {wakeDelay && (
                  <span
                    className="absolute inset-y-0 bg-amber-500/40"
                    style={{ left: `${wakeDelay.left}%`, width: `${wakeDelay.width}%` }}
                  />
                )}
                {sleepMode === 'range' && bedThresholdLeft !== null && (
                  <span className="absolute -inset-y-0.5 w-px bg-neutral-500 dark:bg-neutral-300" style={{ left: `${bedThresholdLeft}%` }} />
                )}
                {sleepMode === 'range' && wakeThresholdLeft !== null && (
                  <span className="absolute -inset-y-0.5 w-px bg-neutral-500 dark:bg-neutral-300" style={{ left: `${wakeThresholdLeft}%` }} />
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
                {diffMinutes !== null && ` (${formatHoursDelta(diffMinutes)})`}
              </span>
            </div>
          )
        })}
      </div>

      <div className="space-y-1 border-t border-neutral-200 pt-2 dark:border-neutral-800">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium text-neutral-500">体調ログ</h2>
          <div className="flex gap-1">
            <ModeButton active={scoreMode === 'bar'} label="バー表示" onClick={() => setScoreMode('bar')}>
              📊
            </ModeButton>
            <ModeButton active={scoreMode === 'line'} label="折れ線表示" onClick={() => setScoreMode('line')}>
              📈
            </ModeButton>
          </div>
        </div>

        <div className="grid grid-cols-[5.5rem_repeat(7,1fr)] items-center gap-x-1 gap-y-1 text-center text-sm">
          <span />
          {dates.map((date) => (
            <span key={date} className="text-xs text-neutral-400">
              {weekdayLabel(date)}
            </span>
          ))}

          {SUMMARY_ROWS.map((row) =>
            row.kind === 'timeBand' ? (
              <Fragment key="timeBand">
                <span className="pl-1 text-left text-[10px] leading-tight whitespace-nowrap text-neutral-400">
                  {row.label}
                </span>
                {dates.map((date) => (
                  <span key={date} className="text-xs leading-none">
                    {timeBandCell(pagesByDate.get(date))}
                  </span>
                ))}
              </Fragment>
            ) : (
              <Fragment key={row.key}>
                <span className="text-left text-[10px] leading-tight whitespace-nowrap text-neutral-500">
                  {row.label}
                </span>
                {scoreMode === 'bar' ? (
                  dates.map((date) => {
                    const value = pagesByDate.get(date)?.[row.key]
                    return (
                      <span key={date} className="flex h-10 min-w-0 items-end justify-center">
                        {value === undefined ? (
                          <span className="text-neutral-300 dark:text-neutral-700">・</span>
                        ) : (
                          <span
                            className="w-full max-w-8 rounded-sm bg-neutral-500 dark:bg-neutral-400"
                            style={{ height: `${scoreHeightPct(value, row.min, row.max)}%` }}
                          />
                        )}
                      </span>
                    )
                  })
                ) : (
                  <div className="col-span-7 h-10">
                    <svg viewBox={LINE_CHART_VIEW_BOX} preserveAspectRatio="none" className="h-full w-full overflow-visible">
                      {segmentsFromPoints(
                        scorePoints(
                          dates.map((d) => pagesByDate.get(d)?.[row.key]),
                          row.min,
                          row.max,
                        ),
                      ).map((seg, si) => (
                        <polyline
                          key={si}
                          points={seg.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="none"
                          vectorEffect="non-scaling-stroke"
                          strokeWidth={2}
                          className="stroke-neutral-500 dark:stroke-neutral-400"
                        />
                      ))}
                      {scorePoints(
                        dates.map((d) => pagesByDate.get(d)?.[row.key]),
                        row.min,
                        row.max,
                      ).map((p, i) =>
                        p ? (
                          <circle
                            key={i}
                            cx={p.x}
                            cy={p.y}
                            r={2.5}
                            vectorEffect="non-scaling-stroke"
                            className="fill-neutral-500 dark:fill-neutral-400"
                          />
                        ) : null,
                      )}
                    </svg>
                  </div>
                )}
              </Fragment>
            ),
          )}

          {visibleFlagRows.map(({ flag, index }) => (
            <Fragment key={index}>
              <span className="text-left text-[10px] leading-tight text-neutral-500">{flag.label}</span>
              {dates.map((date) => {
                const value = pagesByDate.get(date)?.customFlags?.[index]
                const symbol = value === true ? '〇' : value === false ? '×' : '‐'
                return (
                  <span key={date} className="leading-none">
                    {symbol}
                  </span>
                )
              })}
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  )
}

function ModeButton({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`rounded px-1.5 py-0.5 text-xs ${
        active ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900' : 'text-neutral-400'
      }`}
    >
      {children}
    </button>
  )
}
