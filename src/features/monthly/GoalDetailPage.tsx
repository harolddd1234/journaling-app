import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getMonthlyPage, updateGoalDetail } from '@/db/monthlyPages'
import { ScoreInput } from '@/components/ScoreInput'

const ACHIEVEMENT_LEVELS = Array.from({ length: 10 }, (_, i) => i + 1)

interface GoalDetailPageProps {
  monthId: string
  goalId: string
  onBack: () => void
}

export function GoalDetailPage({ monthId, goalId, onBack }: GoalDetailPageProps) {
  const monthlyPage = useLiveQuery(() => getMonthlyPage(monthId), [monthId])
  const goal = monthlyPage?.goals.find((g) => g.id === goalId)

  // Seeded once from the loaded goal (same pattern as HabitSettingsForm's
  // HabitSlot), not kept in sync afterward: this page is the only writer of
  // detailText, so there's nothing external to react to while editing.
  const [detailText, setDetailText] = useState<string | null>(null)
  const text = detailText ?? goal?.detailText ?? ''

  if (monthlyPage === undefined) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }

  if (!goal) {
    return (
      <div className="space-y-6 p-4">
        <header className="flex items-center justify-between">
          <h1 className="text-lg font-medium">目標詳細</h1>
          <button type="button" onClick={onBack} className="underline">
            戻る
          </button>
        </header>
        <p className="text-sm text-neutral-500">この目標は見つかりませんでした（削除された可能性があります）。</p>
      </div>
    )
  }

  return (
    <div className="space-y-6 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">目標詳細</h1>
        <button type="button" onClick={onBack} className="underline">
          戻る
        </button>
      </header>

      <p className="text-base font-medium">{goal.text}</p>

      <ScoreInput
        label="達成度"
        value={goal.achievementLevel}
        onChange={(v) => void updateGoalDetail(monthId, goalId, { achievementLevel: v })}
        options={ACHIEVEMENT_LEVELS}
      />

      <div className="space-y-1">
        <label htmlFor="goalDetailText" className="text-sm font-medium text-neutral-500">
          メモ
        </label>
        <textarea
          id="goalDetailText"
          value={text}
          onChange={(e) => {
            setDetailText(e.target.value)
            void updateGoalDetail(monthId, goalId, { detailText: e.target.value })
          }}
          rows={6}
          placeholder="この目標についてのメモ"
          className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
        />
      </div>
    </div>
  )
}
