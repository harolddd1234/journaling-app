import { useState } from 'react'
import { setTopGoals, updateGoals } from '@/db/monthlyPages'
import { MAX_TOP_GOALS } from '@/lib/constants'
import type { GoalItem, MonthlyPageRecord } from '@/db/types'

interface GoalsListProps {
  monthId: string
  monthlyPage: MonthlyPageRecord
  onOpenGoalDetail: (goalId: string) => void
}

export function GoalsList({ monthId, monthlyPage, onOpenGoalDetail }: GoalsListProps) {
  const [newGoalText, setNewGoalText] = useState('')
  const { goals, topGoalIds } = monthlyPage

  function addGoal() {
    const text = newGoalText.trim()
    if (text === '') return
    const goal: GoalItem = { id: crypto.randomUUID(), text }
    void updateGoals(monthId, [...goals, goal])
    setNewGoalText('')
  }

  function removeGoal(id: string) {
    void updateGoals(
      monthId,
      goals.filter((g) => g.id !== id),
    )
  }

  function toggleTop(id: string) {
    const isTop = topGoalIds.includes(id)
    if (isTop) {
      void setTopGoals(
        monthId,
        topGoalIds.filter((x) => x !== id),
      )
    } else if (topGoalIds.length < MAX_TOP_GOALS) {
      void setTopGoals(monthId, [...topGoalIds, id])
    }
  }

  // Starred (top) goals sort to the front for display only; the underlying
  // `goals` array order (and thus updateGoals's stored order) is untouched.
  // Array#sort is stable, so relative order within each group is preserved.
  const sortedGoals = [...goals].sort((a, b) => {
    const aTop = topGoalIds.includes(a.id) ? 0 : 1
    const bTop = topGoalIds.includes(b.id) ? 0 : 1
    return aTop - bTop
  })

  return (
    <div className="space-y-2">
      <h2 className="text-sm font-medium text-neutral-500">今月の目標（上位{MAX_TOP_GOALS}つを強調）</h2>
      <ul className="space-y-1">
        {sortedGoals.map((goal) => {
          const isTop = topGoalIds.includes(goal.id)
          return (
            <li key={goal.id} className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={isTop}
                onClick={() => toggleTop(goal.id)}
                disabled={!isTop && topGoalIds.length >= MAX_TOP_GOALS}
                className={`text-lg ${isTop ? 'text-amber-500' : 'text-neutral-300 dark:text-neutral-700'}`}
              >
                ★
              </button>
              <span className={isTop ? 'font-medium' : ''}>{goal.text}</span>
              {/* Detail-page navigation is a dedicated icon, not the text itself,
                  so it doesn't compete with the ★/削除 tap targets on the same row. */}
              <button
                type="button"
                onClick={() => onOpenGoalDetail(goal.id)}
                aria-label={`${goal.text || '目標'}の詳細を開く`}
                className="text-neutral-400 hover:text-neutral-600"
              >
                ›
              </button>
              <button
                type="button"
                onClick={() => removeGoal(goal.id)}
                className="ml-auto text-xs text-neutral-400 hover:text-neutral-600"
              >
                削除
              </button>
            </li>
          )
        })}
      </ul>
      <div className="flex gap-2">
        <input
          type="text"
          value={newGoalText}
          onChange={(e) => setNewGoalText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addGoal()
          }}
          placeholder="新しい目標を追加"
          className="flex-1 rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
        />
        <button
          type="button"
          onClick={addGoal}
          className="rounded bg-neutral-900 px-3 py-1 text-sm text-white dark:bg-white dark:text-neutral-900"
        >
          追加
        </button>
      </div>
    </div>
  )
}
