import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getHabits } from '@/db/habits'
import { getHabitResultsForMonth } from '@/db/habitResults'
import { ensureDailyMessageForToday, getAppSettings } from '@/db/appSettings'
import { getMonthlyPage } from '@/db/monthlyPages'
import { useAutoCreatePaused } from '@/db/syncGate'
import { addMonths, todayStr } from '@/lib/date'
import { HABIT_LIMIT_DEFAULT, IMPROVEMENT_METRICS_LIMIT_DEFAULT } from '@/lib/constants'
import { DAILY_MESSAGES } from '@/lib/dailyMessages'
import { WeeklyDots } from '@/components/WeeklyDots'
import { MarqueeText } from '@/components/MarqueeText'
import { DailyMessageModal } from '@/components/DailyMessageModal'
import { HabitTrackerGrid } from './HabitTrackerGrid'
import { GoalsList } from './GoalsList'
import { ImprovementMetrics } from './ImprovementMetrics'
import { HealthLogSummary } from './HealthLogSummary'
import { RecordCalendar } from './RecordCalendar'
import type { RoughPeriodsState } from '@/hooks/useRoughPeriods'

const ICON_BUTTON = 'flex h-11 w-11 items-center justify-center text-neutral-400'

interface MonthlyPageProps {
  monthId: string
  /** 不調期間・振り返り and each day's content, read once in App (月次ページの記録の印). */
  roughState: RoughPeriodsState | undefined
  onChangeMonth: (monthId: string) => void
  onOpenSettings: () => void
  onOpenAppSettings: () => void
  onOpenSchedule: () => void
  onOpenReading: () => void
  onOpenPvt: () => void
  onOpenReviews: () => void
  onOpenDaily: () => void
  onOpenDailyDate: (date: string) => void
  onOpenGoalDetail: (goalId: string) => void
}

export function MonthlyPage({
  monthId,
  roughState,
  onChangeMonth,
  onOpenSettings,
  onOpenAppSettings,
  onOpenSchedule,
  onOpenReading,
  onOpenPvt,
  onOpenReviews,
  onOpenDaily,
  onOpenDailyDate,
  onOpenGoalDetail,
}: MonthlyPageProps) {
  // 月次ページを開くたび(=マウントのたび)に今日ぶんが確定済みかを確認する。
  // 内部でlastDailyMessageDateが今日と一致すれば何もしないため、日付が変わ
  // っていない限り無駄な書き込みは発生しない。基準日は常に実際の今日(システ
  // ム日付)固定で、表示中のmonthIdには依存しない(2026-09-15ユーザー確認)。
  // ログイン直後の最初の同期が終わるまでは止め、終わったら選ぶ(段階③)。
  const autoCreatePaused = useAutoCreatePaused()
  useEffect(() => {
    if (autoCreatePaused) return
    void ensureDailyMessageForToday()
  }, [autoCreatePaused])

  const monthlyPage = useLiveQuery(() => getMonthlyPage(monthId), [monthId])
  const habits = useLiveQuery(() => getHabits(), [])
  const habitResults = useLiveQuery(() => getHabitResultsForMonth(monthId), [monthId])
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const habitLimit = appSettings?.habitTrackerLimit ?? HABIT_LIMIT_DEFAULT
  const metricsLimit = appSettings?.improvementMetricsLimit ?? IMPROVEMENT_METRICS_LIMIT_DEFAULT
  const dailyMessage =
    appSettings?.lastDailyMessageDate === todayStr()
      ? DAILY_MESSAGES.find((m) => m.id === appSettings.lastDailyMessageId)
      : undefined
  const [messageModalOpen, setMessageModalOpen] = useState(false)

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
        {/* 直近7日の印 (2026-12-29): each one opens its day. The icons moved
            to their own row below, 44px each with no overlap (they used to
            reach into each other with -m-2 p-2, UI/UX review). */}
        <WeeklyDots state={roughState} onOpenDate={onOpenDailyDate} />
        <div className="flex justify-end">
          {/* 反応時間テスト (2026-12-16) */}
          <button type="button" onClick={onOpenPvt} aria-label="反応テスト" className={ICON_BUTTON}>
            ⚡
          </button>
          {/* 読書メモ (2026-12-14) */}
          <button type="button" onClick={onOpenReading} aria-label="読書メモ" className={ICON_BUTTON}>
            📚
          </button>
          {/* 理想と現状のスケジュール (2026-11-17) */}
          <button type="button" onClick={onOpenSchedule} aria-label="スケジュール" className={ICON_BUTTON}>
            🕐
          </button>
          {/* 振り返りの一覧 (2026-12-29). No count badge (spec: 催促しない). */}
          <button type="button" onClick={onOpenReviews} aria-label="振り返り" className={ICON_BUTTON}>
            🌱
          </button>
          <button type="button" onClick={onOpenAppSettings} aria-label="設定" className={ICON_BUTTON}>
            ⚙
          </button>
        </div>

        {dailyMessage !== undefined && (
          // 名言本文は非interactiveのまま維持し(2026-09-15確定の誤操作防止
          // 方針を踏襲)、斜体で引用風にして無機質な目標ミニ表示・強めの目標
          // 見出しのどちらとも視覚的に競合しないトーンにする。発言者のみ
          // タップ可能にし解説モーダルを開く(2026-09-16追加。発言者部分に
          // 限りUI/UXレビューで非interactive方針の部分撤回を確認済み)。
          <div className="space-y-0.5">
            <MarqueeText
              text={dailyMessage.text}
              className="cursor-default text-xs italic text-neutral-500 dark:text-neutral-400"
            />
            <div className="text-right">
              <button
                type="button"
                onClick={() => setMessageModalOpen(true)}
                // タップ領域を広げるため、見た目のpaddingの分だけ負のマージン
                // で相殺し(SoftReminderBannerの×ボタンと同じ手法)、周囲との
                // 見た目の間隔・「今日を記録する」ボタンとの距離は変えずに
                // タップ可能面積だけを拡張する(UI/UXレビュー反映)。
                className="-m-2 p-2 text-xs text-neutral-500 dark:text-neutral-400"
              >
                {dailyMessage.author} ›
              </button>
            </div>
          </div>
        )}
        {dailyMessage === undefined && autoCreatePaused && (
          // 一時停止中(ログイン直後の受け取り中)は今日のひとことが後から入る
          // ため、同じ高さを空けておき［今日を記録する］が動かないようにする
          // (段階④、UI/UXレビュー)。普段(停止していないとき)は出さない。
          <div aria-hidden="true" className="invisible space-y-0.5">
            <p className="text-xs italic">　</p>
            <div className="text-right">
              <span className="-m-2 inline-block p-2 text-xs">　</span>
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onOpenDaily}
        className="w-full rounded bg-neutral-900 py-2 text-white dark:bg-white dark:text-neutral-900"
      >
        今日を記録する
      </button>

      <DailyMessageModal
        message={dailyMessage}
        open={messageModalOpen}
        onClose={() => setMessageModalOpen(false)}
      />

      {/* ［今日を記録する］のすぐ下 (2026-12-29、実機確認のあとユーザーの指示). */}
      <RecordCalendar monthId={monthId} state={roughState} onOpenDate={onOpenDailyDate} />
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
