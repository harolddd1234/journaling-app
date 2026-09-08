import { useState } from 'react'
import { daysInMonth } from '@/lib/date'
import type { HabitRecord, HabitResultRecord, HabitResultStatus } from '@/db/types'

const NAME_MAX_LENGTH = 4

function truncateName(name: string): string {
  return name.length > NAME_MAX_LENGTH ? `${name.slice(0, NAME_MAX_LENGTH)}…` : name
}

interface HabitTrackerGridProps {
  monthId: string
  habits: HabitRecord[]
  habitResults: HabitResultRecord[]
  habitLimit: number
  onOpenSettings: () => void
  onOpenWeeklyReview: () => void
  onOpenDailyDate: (date: string) => void
}

const STATUS_LABEL: Record<HabitResultStatus | 'none', string> = {
  none: '未記録',
  ATTACK: '攻め達成',
  DEFENSE: '守り達成',
}

// Display-only: input moved to the daily page (2026-09-08). Rows=date(1..31),
// columns=habit, same layout as before the habit-tracker UI overhaul (a
// per-habit week-calendar heatmap was tried and reverted per user feedback:
// less readable than this table). The date cell is now a tap target that
// opens that day's daily page, replacing the old direct-tap cycle input.
export function HabitTrackerGrid({
  monthId,
  habits,
  habitResults,
  habitLimit,
  onOpenSettings,
  onOpenWeeklyReview,
  onOpenDailyDate,
}: HabitTrackerGridProps) {
  const [open, setOpen] = useState(true)
  const activeHabits = habits.filter((h) => h.active && h.sortOrder < habitLimit)
  const dates = daysInMonth(monthId)

  const resultMap = new Map(habitResults.map((r) => [`${r.date}_${r.habitId}`, r.status]))

  const header = (
    <div className="flex items-center justify-between">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1 text-sm font-medium text-neutral-500"
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span>習慣トラッカー</span>
      </button>
      <div className="flex items-center gap-3">
        <button type="button" onClick={onOpenWeeklyReview} className="text-xs text-neutral-400 underline">
          週次レビュー
        </button>
        {/* 鉛筆=編集の慣習に寄せ、⚙(アプリ全体設定)との混同を避ける。タップ領域は
            絵文字グリフ自体の見た目より広く確保する(-m-2 p-2)。 */}
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="習慣設定"
          className="-m-2 p-2 text-sm text-neutral-400"
        >
          ✏️
        </button>
      </div>
    </div>
  )

  if (activeHabits.length === 0) {
    return (
      <div className="space-y-1">
        {header}
        {open && (
          <p className="text-sm text-neutral-500">
            習慣が設定されていません。設定画面から習慣を登録してください。
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-1">
      {header}
      {open && (
        <>
          <p className="text-xs text-neutral-500">■攻め達成　▨守り達成　空欄=未記録</p>
          <p className="text-xs text-neutral-400">日付をタップするとその日のデイリーページを開きます</p>
          <div className="overflow-x-auto">
            <table className="border-collapse text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 bg-white dark:bg-neutral-950 px-2 py-1 text-left font-normal text-neutral-500">
                    日付
                  </th>
                  {activeHabits.map((habit) => (
                    <th
                      key={habit.habitId}
                      title={habit.name || '(未設定)'}
                      className="max-w-[64px] truncate px-2 py-1 text-left font-normal text-neutral-500"
                    >
                      {truncateName(habit.name) || '(未設定)'}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dates.map((date) => (
                  <tr key={date}>
                    <td className="sticky left-0 bg-white px-2 py-1 dark:bg-neutral-950">
                      <button
                        type="button"
                        onClick={() => onOpenDailyDate(date)}
                        aria-label={`${date}のデイリーページを開く`}
                        className="text-neutral-500 underline"
                      >
                        {Number(date.slice(-2))}
                      </button>
                    </td>
                    {activeHabits.map((habit) => {
                      const status = resultMap.get(`${date}_${habit.habitId}`) ?? 'none'
                      return (
                        <td key={habit.habitId} className="px-2 py-1">
                          <span
                            role="img"
                            aria-label={`${date} ${habit.name || '(未設定)'} ${STATUS_LABEL[status]}`}
                            style={
                              status === 'DEFENSE'
                                ? {
                                    backgroundImage:
                                      'repeating-linear-gradient(45deg, #f59e0b 0, #f59e0b 3px, transparent 3px, transparent 6px)',
                                  }
                                : undefined
                            }
                            className={`block h-9 w-9 shrink-0 rounded border border-neutral-300 dark:border-neutral-700 ${
                              status === 'ATTACK' ? 'bg-emerald-500' : 'bg-transparent'
                            }`}
                          />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {activeHabits.length > 5 && (
            <p className="text-xs text-neutral-400">→ 横スクロールで全て確認できます</p>
          )}
        </>
      )}
    </div>
  )
}
