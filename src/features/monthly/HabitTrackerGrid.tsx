import { useState } from 'react'
import { daysInMonth } from '@/lib/date'
import type { HabitRecord, HabitResultRecord } from '@/db/types'
import { TriToggleCell } from './TriToggleCell'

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
}

export function HabitTrackerGrid({
  monthId,
  habits,
  habitResults,
  habitLimit,
  onOpenSettings,
  onOpenWeeklyReview,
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
        <button type="button" onClick={onOpenSettings} className="text-xs text-neutral-400 underline">
          習慣設定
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
                    <td className="sticky left-0 bg-white dark:bg-neutral-950 px-2 py-1 text-neutral-500">
                      {Number(date.slice(-2))}
                    </td>
                    {activeHabits.map((habit) => (
                      <td key={habit.habitId} className="px-2 py-1">
                        <TriToggleCell
                          date={date}
                          habitId={habit.habitId}
                          status={resultMap.get(`${date}_${habit.habitId}`) ?? 'none'}
                        />
                      </td>
                    ))}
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
