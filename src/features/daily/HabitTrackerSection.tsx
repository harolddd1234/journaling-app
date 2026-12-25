import { setHabitResult } from '@/db/habitResults'
import { HABITS_EMPTY_NOTE, HABITS_RECEIVING_NOTE } from '@/lib/habitNotes'
import { habitDataField } from '@/lib/sectionSummary'
import { useAutoCreatePaused } from '@/db/syncGate'
import type { HabitRecord, HabitResultStatus } from '@/db/types'
import type { DailyHabits } from './useDailyHabits'

interface HabitTrackerSectionProps {
  date: string
  data: DailyHabits | undefined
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

// 折りたたみ・デフォルト閉状態とデータの読み込み (useDailyHabits) はDailyPage
// 側で扱う。ここでは開いた状態の中身のみを描画する。「記録済」判定
// (highlightの有無のみ)には一切関与しない。
export function HabitTrackerSection({ date, data }: HabitTrackerSectionProps) {
  const paused = useAutoCreatePaused()

  if (data === undefined) return null

  if (data.habits.length === 0) {
    return <p className="text-sm text-neutral-500">{paused ? HABITS_RECEIVING_NOTE : HABITS_EMPTY_NOTE}</p>
  }

  return (
    <div className="space-y-4">
      {data.habits.map((habit) => (
        <div key={habit.habitId} data-field={habitDataField(habit.habitId)}>
          <HabitRow habit={habit} status={data.statusByHabitId.get(habit.habitId)} date={date} />
        </div>
      ))}
    </div>
  )
}
