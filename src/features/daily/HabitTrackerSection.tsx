import { useLiveQuery } from 'dexie-react-hooks'
import { getHabits } from '@/db/habits'
import { getHabitResultsForDate, setHabitResult } from '@/db/habitResults'
import { getAppSettings } from '@/db/appSettings'
import { HABIT_LIMIT_DEFAULT } from '@/lib/constants'
import { HABITS_EMPTY_NOTE, HABITS_RECEIVING_NOTE } from '@/lib/habitNotes'
import { useAutoCreatePaused } from '@/db/syncGate'
import type { HabitRecord, HabitResultStatus } from '@/db/types'

interface HabitTrackerSectionProps {
  date: string
}

// 攻め/守り/未定を並列表示する。「未定」も他2つと同格のボタンにせず、選択中
// (アクセントカラー塗り)の見た目だけ弱く(枠のみ)して「達成の一種」ではなく
// 「取り消し」であることを示す。
const OPTIONS: { key: HabitResultStatus | 'unset'; label: string }[] = [
  { key: 'ATTACK', label: '攻め' },
  { key: 'DEFENSE', label: '守り' },
  { key: 'unset', label: '未定' },
]

function optionClassName(key: HabitResultStatus | 'unset', selected: boolean): string {
  if (!selected) return 'border-neutral-300 text-neutral-500 dark:border-neutral-700'
  if (key === 'ATTACK') return 'border-emerald-500 bg-emerald-500 text-white'
  if (key === 'DEFENSE') return 'border-amber-500 bg-amber-500 text-white'
  return 'border-neutral-400 text-neutral-600 dark:border-neutral-500 dark:text-neutral-300'
}

function HabitRow({
  habit,
  status,
  date,
}: {
  habit: HabitRecord
  status: HabitResultStatus | undefined
  date: string
}) {
  const hasCriteria = habit.attackCriteria.trim() !== '' || habit.defenseCriteria.trim() !== ''
  const current: HabitResultStatus | 'unset' = status ?? 'unset'

  function handleTap(tapped: HabitResultStatus | 'unset') {
    // Re-tapping the already-selected button clears it back to 未定, the same
    // "tap again to unselect" behavior as ScoreInput/YesNoInput elsewhere.
    void setHabitResult(date, habit.habitId, current === tapped ? 'unset' : tapped)
  }

  return (
    <div className="space-y-1">
      <p className="text-sm text-neutral-700 dark:text-neutral-300">{habit.name || '(未設定)'}</p>
      {hasCriteria && (
        <div className="space-y-0.5 text-xs text-neutral-500">
          {habit.attackCriteria.trim() !== '' && <p>攻め: {habit.attackCriteria}</p>}
          {habit.defenseCriteria.trim() !== '' && <p>守り: {habit.defenseCriteria}</p>}
        </div>
      )}
      <div className="flex gap-2">
        {OPTIONS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            onClick={() => handleTap(key)}
            aria-pressed={current === key}
            className={`rounded border px-3 py-1 text-sm ${optionClassName(key, current === key)}`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

// 折りたたみ・デフォルト閉状態はDailyPage側（ストーリー日記/体調ログと同じパ
// ターン）で扱う。ここでは開いた状態の中身のみを描画する。「記録済」判定
// (highlightの有無のみ)には一切関与しない。
export function HabitTrackerSection({ date }: HabitTrackerSectionProps) {
  const habits = useLiveQuery(() => getHabits(), [])
  const habitResults = useLiveQuery(() => getHabitResultsForDate(date), [date])
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const habitLimit = appSettings?.habitTrackerLimit ?? HABIT_LIMIT_DEFAULT
  const paused = useAutoCreatePaused()

  if (habits === undefined || habitResults === undefined) return null

  const activeHabits = habits.filter((h) => h.active && h.sortOrder < habitLimit)
  const statusByHabitId = new Map(habitResults.map((r) => [r.habitId, r.status]))

  if (activeHabits.length === 0) {
    return <p className="text-sm text-neutral-500">{paused ? HABITS_RECEIVING_NOTE : HABITS_EMPTY_NOTE}</p>
  }

  return (
    <div className="space-y-4">
      {activeHabits.map((habit) => (
        <HabitRow key={habit.habitId} habit={habit} status={statusByHabitId.get(habit.habitId)} date={date} />
      ))}
    </div>
  )
}
