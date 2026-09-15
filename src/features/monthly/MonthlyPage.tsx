import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getHabits } from '@/db/habits'
import { getHabitResultsForMonth } from '@/db/habitResults'
import { ensureDailyMessageForToday, getAppSettings } from '@/db/appSettings'
import { ensureMonthlyPage, getMonthlyPage } from '@/db/monthlyPages'
import { addMonths, todayStr } from '@/lib/date'
import { HABIT_LIMIT_DEFAULT, IMPROVEMENT_METRICS_LIMIT_DEFAULT } from '@/lib/constants'
import { DAILY_MESSAGES } from '@/lib/dailyMessages'
import { WeeklyDots } from '@/components/WeeklyDots'
import { HabitTrackerGrid } from './HabitTrackerGrid'
import { GoalsList } from './GoalsList'
import { ImprovementMetrics } from './ImprovementMetrics'
import { HealthLogSummary } from './HealthLogSummary'

interface MonthlyPageProps {
  monthId: string
  onChangeMonth: (monthId: string) => void
  onOpenSettings: () => void
  onOpenAppSettings: () => void
  onOpenDaily: () => void
  onOpenDailyDate: (date: string) => void
  onOpenGoalDetail: (goalId: string) => void
}

export function MonthlyPage({
  monthId,
  onChangeMonth,
  onOpenSettings,
  onOpenAppSettings,
  onOpenDaily,
  onOpenDailyDate,
  onOpenGoalDetail,
}: MonthlyPageProps) {
  useEffect(() => {
    void ensureMonthlyPage(monthId)
  }, [monthId])

  // 月次ページを開くたび(=マウントのたび)に今日ぶんが確定済みかを確認する。
  // 内部でlastDailyMessageDateが今日と一致すれば何もしないため、日付が変わ
  // っていない限り無駄な書き込みは発生しない。基準日は常に実際の今日(システ
  // ム日付)固定で、表示中のmonthIdには依存しない(2026-09-15ユーザー確認)。
  useEffect(() => {
    void ensureDailyMessageForToday()
  }, [])

  const monthlyPage = useLiveQuery(() => getMonthlyPage(monthId), [monthId])
  const habits = useLiveQuery(() => getHabits(), [])
  const habitResults = useLiveQuery(() => getHabitResultsForMonth(monthId), [monthId])
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const habitLimit = appSettings?.habitTrackerLimit ?? HABIT_LIMIT_DEFAULT
  const metricsLimit = appSettings?.improvementMetricsLimit ?? IMPROVEMENT_METRICS_LIMIT_DEFAULT
  const dailyMessage =
    appSettings?.lastDailyMessageDate === todayStr()
      ? DAILY_MESSAGES.find((m) => m.id === appSettings.lastDailyMessageId)?.text
      : undefined

  if (!monthlyPage || !habits || !habitResults) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }

  return (
    <div className="space-y-6 p-4">
      <header className="flex items-center justify-between">
        <button type="button" onClick={() => onChangeMonth(addMonths(monthId, -1))} aria-label="前の月">
          ←
        </button>
        <h1 className="text-lg font-medium">{monthId}</h1>
        <button type="button" onClick={() => onChangeMonth(addMonths(monthId, 1))} aria-label="次の月">
          →
        </button>
      </header>

      {/* ドット行と「今日のひとこと」をspace-y-1でひとまとまりにし、外側の
          space-y-6(大セクション同士の間隔)とは別の、より密着した間隔にする
          (UI/UXレビュー: 対等な大セクションに見えてしまうのを避けるため)。 */}
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <WeeklyDots />
          <button type="button" onClick={onOpenAppSettings} aria-label="設定" className="text-neutral-400">
            ⚙
          </button>
        </div>

        {dailyMessage !== undefined && (
          // ボタンではなく素のテキスト(cursor-default指定)として実装し、直下
          // の「今日を記録する」ボタンとの誤操作を招かないようにする。斜体で
          // 引用風にし、無機質な目標ミニ表示・強めの目標見出しのどちらとも
          // 視覚的に競合しないトーンにする(UI/UXレビュー反映、2026-09-15ユー
          // ザー確認)。
          <p className="cursor-default text-sm italic text-neutral-500 dark:text-neutral-400">{dailyMessage}</p>
        )}
      </div>

      <button
        type="button"
        onClick={onOpenDaily}
        className="w-full rounded bg-neutral-900 py-2 text-white dark:bg-white dark:text-neutral-900"
      >
        今日を記録する
      </button>

      <GoalsList monthId={monthId} monthlyPage={monthlyPage} onOpenGoalDetail={onOpenGoalDetail} />
      <ImprovementMetrics monthId={monthId} monthlyPage={monthlyPage} metricsLimit={metricsLimit} />
      <HealthLogSummary />
      {/* 表示専用化(2026-09-08)に伴い、月目標・改善項目・体調ログサマリーが
          埋もれないようページ末尾に配置する。デフォルト展開は維持。 */}
      <HabitTrackerGrid
        monthId={monthId}
        habits={habits}
        habitResults={habitResults}
        habitLimit={habitLimit}
        onOpenSettings={onOpenSettings}
        onOpenDailyDate={onOpenDailyDate}
      />
    </div>
  )
}
